//! The List caught up with a new snapshot per changed task (native perf plan, step 4), instead of
//! worked out whole (`rebuild.rs`, which stays the reference: `tests/it/list_catch_up.rs` runs
//! random change runs through both and compares every row, group, count and fact).
//!
//! When only the tasks moved and the query is the same (the place, its filters, search, Display,
//! the clock, the people, edit rights), each task a change can touch is read twice, as the last
//! build saw it and as it is now: whether the place lists it (`Rules::state`), where it sorts
//! (`Rules::cmp`), its group. A row that left is taken out of the rows and its group with a binary
//! search, one that came is put in with another, the group order is kept unless a group came,
//! went or its first row moved, and only the touched rows' facts are read again.
//!
//! What it never does: Upcoming, a saved view's counts, and a server search's extra rows are
//! worked out whole (`catch_up` answers false).

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_core::derived::TasksData;
use moduo_tasks_core::display::{compare_tasks, CompletedMode, TasksDisplay};
use moduo_tasks_core::filters::{FilterCondition, TaskFilterContext};
use moduo_tasks_core::grouping::{group_key_for, group_tasks, TaskGroup};
use moduo_tasks_core::inbox::{split_snoozed, InboxSnooze};
use moduo_tasks_core::index::is_live;
use moduo_tasks_core::order::TaskOrder;
use moduo_tasks_core::GroupBy;
use moduo_tasks_store::store::Snapshot;

use super::facts_env::FactsEnv;
use super::ListState;
use crate::facts::RowFacts;
use crate::layout::Item;
use crate::ui::Ctx;
use crate::words::Clock;

/// Everything besides the snapshot the List's rows are worked out from: a catch-up runs only
/// while all of it is the same.
#[derive(Clone, PartialEq)]
pub(crate) struct QueryKey {
    place: String,
    selection: String,
    filters: Vec<FilterCondition>,
    query: String,
    server: (String, usize),
    display: Option<TasksDisplay>,
    group_by: Option<GroupBy>,
    done_shown: bool,
    snoozed: Vec<(String, InboxSnooze)>,
    can_edit: bool,
    people: HashMap<String, String>,
    /// The clock, to the instants a row reads (`Ctx::clock_epoch`): a quiet minute keeps it.
    clock: u64,
}

/// What the last build read, kept so the next snapshot can be caught up from it.
pub(crate) struct Built {
    snap: Arc<Snapshot>,
    data: Arc<TasksData>,
    keep: Option<String>,
    key: QueryKey,
    /// The place's tasks before filters, after them, and those Display's Completed hides.
    scope_n: usize,
    filtered_n: usize,
    notdone_n: usize,
}

/// Where a task stands in the place.
#[derive(Clone, Copy, PartialEq, Eq, Default, Debug)]
struct State {
    /// One of the place's tasks (before filters and search).
    scope: bool,
    /// Filters and search keep it.
    passes: bool,
    /// Display's Completed keeps it (not done, or done but kept).
    hides: bool,
}

impl State {
    fn shown(self, done_shown: bool) -> bool {
        self.scope && self.passes && (done_shown || self.hides)
    }
}

/// The List's rules for one task, against one snapshot (the old one or the new one).
struct Rules<'a> {
    s: &'a Snapshot,
    keep: Option<&'a str>,
    l: &'a ListState,
    inbox: Option<&'a str>,
    me: Option<&'a str>,
    today: String,
    fctx: &'a TaskFilterContext,
    mode: CompletedMode,
    week_ago: i64,
    /// My tasks without a Display sorts by `my_tasks_key`; a Display's order sorts by it.
    order: Option<&'a TasksDisplay>,
    mine_order: bool,
}

impl<'a> Rules<'a> {
    /// The task as the place reads it: a live task, or an archived project's in that project.
    fn row(&self, id: &str) -> Option<&'a Arc<Task>> {
        if let Some(t) = self.s.tasks.get(id) {
            return is_live(t).then_some(t);
        }
        if is_project(&self.l.place) {
            return self.s.archived_tasks.get(id).filter(|t| is_live(t));
        }
        None
    }

    fn top(&self, t: &Task) -> bool {
        t.parent_id
            .as_deref()
            .is_none_or(|p| !self.s.tasks.get(p).is_some_and(|x| is_live(x)))
    }

    fn in_place(&self, t: &Task) -> bool {
        use moduo_contracts::vocab::TaskStatusCategory;
        let archived = self.s.archived_tasks.contains(&t.id) && !self.s.tasks.contains(&t.id);
        match self.l.place.as_str() {
            "all" => !archived && Some(t.bucket_id.as_str()) != self.inbox,
            "mine" => {
                !archived
                    && self.me.is_some()
                    && t.assignee_id.as_deref() == self.me
                    && t.status != TaskStatus::Archived
                    && t.category() != TaskStatusCategory::Backlog
            }
            "today" | "upcoming" | "wontdo" | "archived" | "trash" | "templates" | "new-view" => {
                false
            }
            "inbox" => !archived && self.inbox.is_some_and(|i| t.bucket_id == i),
            project => t.bucket_id == project,
        }
    }

    fn state(&self, id: &str) -> (Option<&'a Arc<Task>>, State) {
        let Some(t) = self.row(id) else {
            return (None, State::default());
        };
        let l = self.l;
        let scope = self.top(t)
            && self.in_place(t)
            && (l.place != "inbox"
                || l.snoozed.is_empty()
                || !split_snoozed(
                    std::slice::from_ref(&t.id),
                    &l.snoozed,
                    &self.today,
                    &Default::default(),
                )
                .snoozed
                .contains(&t.id))
            && (t.status != TaskStatus::Archived || self.keep == Some(t.id.as_str()));
        let passes = (l.filters.is_empty() && l.query.trim().is_empty())
            || !moduo_tasks_core::search::visible_tasks(
                std::slice::from_ref(t),
                &l.filters,
                &l.query,
                None,
                self.fctx,
            )
            .is_empty();
        (
            Some(t),
            State {
                scope,
                passes,
                hides: self.hides(t),
            },
        )
    }

    /// Display → Completed keeps it (`rebuild`'s `hides`).
    fn hides(&self, t: &Task) -> bool {
        t.status != TaskStatus::Done
            || self.mode == CompletedMode::All
            || self.keep == Some(t.id.as_str())
            || self
                .s
                .indexes
                .live_children_of(&t.id)
                .any(|c| moduo_tasks_core::is_open_task(c))
            || (self.mode == CompletedMode::Week
                && t.completed_at
                    .as_deref()
                    .or(Some(t.updated_at.as_str()))
                    .and_then(|s| s.parse::<jiff::Timestamp>().ok())
                    .is_some_and(|at| at.as_second() >= self.week_ago))
    }

    /// The rows' order: Display's (or My tasks'), then the place's own (position, then the
    /// table's order; an archived project's tasks after the live ones).
    fn cmp(&self, a: &Task, b: &Task) -> Ordering {
        let primary = match self.order {
            Some(d) if d.order != TaskOrder::Manual => compare_tasks(d.order, d.order_dir, a, b),
            _ if self.mine_order => {
                let waits = |id: &str| self.s.indexes.is_waiting(id);
                super::people::my_tasks_key(a, &waits).cmp(&super::people::my_tasks_key(b, &waits))
            }
            _ => Ordering::Equal,
        };
        primary.then_with(|| self.base(a).cmp(&self.base(b)))
    }

    fn base<'t>(&self, t: &'t Task) -> (bool, &'t str, u64) {
        match self.s.tasks.seq(&t.id) {
            Some(seq) => (false, t.position.as_str(), seq),
            None => (
                true,
                t.position.as_str(),
                self.s.archived_tasks.seq(&t.id).unwrap_or(u64::MAX),
            ),
        }
    }

    /// An open task and its open live subtasks outside the place (`rebuild`'s count).
    fn contrib(&self, id: &str, state: State) -> usize {
        if !state.scope {
            return 0;
        }
        let Some(t) = self.row(id) else { return 0 };
        usize::from(moduo_tasks_core::is_open_task(t))
            + self
                .s
                .indexes
                .live_children_of(id)
                .filter(|c| !self.state(&c.id).1.scope)
                .filter(|c| moduo_tasks_core::is_open_task(c))
                .count()
    }
}

fn is_project(place: &str) -> bool {
    !matches!(
        place,
        "all"
            | "mine"
            | "today"
            | "upcoming"
            | "wontdo"
            | "archived"
            | "trash"
            | "templates"
            | "new-view"
            | "inbox"
    )
}

/// Takes `t` out of `rows` (ordered by `r`), where its key says or else the long way; answers
/// where it was.
fn take_out(rows: &mut Vec<Arc<Task>>, t: &Task, r: &Rules) -> Option<usize> {
    let at = rows.partition_point(|x| r.cmp(x, t) == Ordering::Less);
    if rows.get(at).is_some_and(|x| x.id == t.id) {
        rows.remove(at);
        return Some(at);
    }
    let i = rows.iter().position(|x| x.id == t.id)?;
    rows.remove(i);
    Some(i)
}

/// Puts `t` into `rows` where `r` sorts it; answers where.
fn put_in(rows: &mut Vec<Arc<Task>>, t: &Arc<Task>, r: &Rules) -> usize {
    let at = rows.partition_point(|x| r.cmp(x, t) == Ordering::Less);
    rows.insert(at, t.clone());
    at
}

/// The groups' keys in the order their first rows come (`group_tasks`'s first appearance).
fn first_order(groups: &[TaskGroup], r: &Rules) -> Vec<String> {
    let mut firsts: Vec<(&Arc<Task>, &str)> = groups
        .iter()
        .filter_map(|g| g.tasks.first().map(|t| (t, g.key.as_str())))
        .collect();
    firsts.sort_by(|a, b| r.cmp(a.0, b.0));
    firsts.into_iter().map(|(_, k)| k.to_string()).collect()
}

impl ListState {
    /// The query the rows are worked out for, as it stands.
    pub(super) fn query_key(&self, ctx: &Ctx) -> QueryKey {
        QueryKey {
            place: self.place.clone(),
            selection: (*ctx.selection).clone(),
            filters: (*self.filters).clone(),
            query: self.query.clone(),
            server: (self.server_matches.0.clone(), self.server_matches.1.len()),
            display: self.displays.get(&self.place).cloned(),
            group_by: self.group_by,
            done_shown: self.done_shown,
            snoozed: self.snoozed.clone(),
            can_edit: *ctx.can_edit,
            people: (*ctx.people).clone(),
            clock: *ctx.clock_epoch,
        }
    }

    /// What a whole rebuild leaves for the next catch-up; None where catch-up never runs.
    pub(super) fn built_now(
        &self,
        ctx: &Ctx,
        snap: &Arc<Snapshot>,
        data: &Arc<TasksData>,
        keep: Option<String>,
        scope_n: usize,
        filtered_n: usize,
    ) -> Option<Built> {
        let server = self.server_matches.0 == self.query && !self.server_matches.1.is_empty();
        if self.place == "upcoming" || self.view_name.is_some() || server {
            return None;
        }
        Some(Built {
            snap: snap.clone(),
            data: data.clone(),
            keep,
            key: self.query_key(ctx),
            scope_n,
            filtered_n,
            notdone_n: self.hidden_done,
        })
    }

    fn rules<'a>(
        &'a self,
        s: &'a Snapshot,
        data: &'a TasksData,
        keep: Option<&'a str>,
        fctx: &'a TaskFilterContext,
        clock: &Clock,
        me: Option<&'a str>,
    ) -> Rules<'a> {
        let order = self.displays.get(&self.place);
        Rules {
            s,
            keep,
            l: self,
            inbox: data.inbox.as_ref().as_ref().map(|b| b.id.as_str()),
            me,
            today: clock.now.date().to_string(),
            fctx,
            mode: order.map(|d| d.completed).unwrap_or(CompletedMode::Hidden),
            week_ago: clock.now.timestamp().as_second() - 7 * 86_400,
            order,
            mine_order: self.place == "mine" && order.is_none(),
        }
    }

    /// Catches the rows up with `ctx`'s snapshot per changed task; false when it can't (the
    /// query changed, something besides the tasks moved, the snapshot doesn't follow the last
    /// build's): the caller rebuilds whole.
    pub(super) fn catch_up(&mut self, ctx: &Ctx) -> bool {
        let Some(built) = self.built.take() else {
            return false;
        };
        let s = (*ctx.snapshot).clone();
        let fits = built.key == self.query_key(ctx);
        let step = fits
            .then(|| crate::step::step(&built.snap, &s))
            .flatten()
            .filter(|st| st.tasks_only);
        let Some(step) = step else {
            return false;
        };
        self.catch_ups += 1;
        self.follow_facts(ctx);
        let keep = (*ctx.cursor).clone();
        if step.tasks.is_empty() && keep == built.keep {
            self.built = Some(Built {
                snap: s,
                data: (*ctx.data).clone(),
                ..built
            });
            return true;
        }
        let data = (*ctx.data).clone();
        let clock = (*ctx.clock).clone();
        let fctx = TaskFilterContext::new(clock.now.clone());
        let me = ctx.user().map(str::to_string);
        let (old_s, changed) = (built.snap.clone(), step.tasks);
        let mut rows = std::mem::take(&mut self.rows);
        let mut groups = std::mem::take(&mut self.groups);
        let (mut scope_n, mut filtered_n, mut notdone_n) = (
            built.scope_n as isize,
            built.filtered_n as isize,
            built.notdone_n as isize,
        );
        let mut open_total = self.open_total as isize;
        let mut shown_now: HashMap<String, bool> = HashMap::new();
        // Whether the items change shape (rows come, go or move, a count or a fold changes); if
        // not, only the changed rows' facts are swapped in place.
        let mut shape = false;
        let by = self.effective_group_by();
        let regroup;
        let mut listing: HashSet<String> = HashSet::new();
        let mut parents: HashSet<String> = HashSet::new();
        {
            let old = self.rules(
                &old_s,
                &built.data,
                built.keep.as_deref(),
                &fctx,
                &clock,
                me.as_deref(),
            );
            let new = self.rules(&s, &data, keep.as_deref(), &fctx, &clock, me.as_deref());
            let parent_of = |r: &Rules, id: &str| {
                r.s.tasks
                    .get(id)
                    .or_else(|| r.s.archived_tasks.get(id))
                    .and_then(|t| t.parent_id.clone())
                    .filter(|p| !p.is_empty())
            };
            // Every task whose place in the list a change can move: the changed ones, their
            // parents (a parent's Completed rule reads its children), their children (a child
            // lists at the top once its parent goes), and the kept rows of both cursors.
            let mut touched: HashSet<String> = changed.clone();
            for c in &changed {
                for r in [&old, &new] {
                    if let Some(p) = parent_of(r, c) {
                        touched.insert(p.clone());
                        parents.insert(p);
                    }
                    touched.extend(r.s.indexes.children_of(c).map(|k| k.id.clone()));
                }
                let live = |r: &Rules| r.s.tasks.get(c).is_some_and(|t| is_live(t));
                if live(&old) != live(&new) {
                    // An archived project's task under it lists at the top once it goes.
                    for r in [&old, &new] {
                        touched.extend(
                            r.s.archived_tasks
                                .iter()
                                .filter(|t| t.parent_id.as_deref() == Some(c.as_str()))
                                .map(|t| t.id.clone()),
                        );
                    }
                }
            }
            touched.extend(built.keep.iter().cloned());
            touched.extend(keep.iter().cloned());
            // The count after the title (open tasks and their open subtasks outside the place):
            // read again for every touched task and its parents, before and after.
            let mine = self.place == "mine";
            let mut counted: HashSet<String> = HashSet::new();
            if !mine {
                for t in &touched {
                    counted.insert(t.clone());
                    for r in [&old, &new] {
                        if let Some(p) = parent_of(r, t) {
                            counted.insert(p);
                        }
                    }
                }
                for id in &counted {
                    let before = old.contrib(id, old.state(id).1) as isize;
                    let after = new.contrib(id, new.state(id).1) as isize;
                    open_total += after - before;
                }
            }
            let mut came: Vec<(Arc<Task>, String)> = Vec::new();
            let mut changed_group = false;
            // Where each changed row sat in its group and sits now: the items keep their shape
            // when every row stays put (a title edit), and only its facts are swapped.
            let mut placed: HashMap<String, (Spot, Spot)> = HashMap::new();
            let order_before = first_order(&groups, &old);
            for id in &touched {
                let (o_row, o) = old.state(id);
                let (n_row, n) = new.state(id);
                let same_row = match (o_row, n_row) {
                    (Some(a), Some(b)) => Arc::ptr_eq(a, b),
                    (None, None) => true,
                    _ => false,
                };
                if o == n && same_row {
                    continue;
                }
                let n_ = |b: bool| isize::from(b);
                scope_n += n_(n.scope) - n_(o.scope);
                filtered_n += n_(n.scope && n.passes) - n_(o.scope && o.passes);
                notdone_n +=
                    n_(n.scope && n.passes && !n.hides) - n_(o.scope && o.passes && !o.hides);
                let (was, is) = (o.shown(self.done_shown), n.shown(self.done_shown));
                if was != is {
                    listing.insert(id.clone());
                }
                if let (Some(a), Some(b)) = (o_row, n_row) {
                    // A header counts open rows, and a group's Backlog rows sit apart.
                    let backlog = |t: &Task| t.category() == TaskStatusCategory::Backlog;
                    if a.category().is_open() != b.category().is_open() || backlog(a) != backlog(b)
                    {
                        shape = true;
                    }
                }
                if (n.scope && n.passes && !n.hides) != (o.scope && o.passes && !o.hides) {
                    // The "N completed" line counts again.
                    shape = true;
                }
                if let (true, Some(t)) = (was, o_row) {
                    take_out(&mut rows, t, &old);
                    let key = group_key_for(t, by, &clock.now, &self.statuses);
                    let key = if single(by, &groups) {
                        "all".to_string()
                    } else {
                        key
                    };
                    if let Some(g) = groups.iter_mut().find(|g| g.key == key) {
                        let at = take_out(&mut g.tasks, t, &old);
                        placed.entry(id.clone()).or_default().0 = at.map(|i| (key.clone(), i));
                        if g.tasks.is_empty() && !single(by, &[]) {
                            changed_group = true;
                        }
                    } else {
                        changed_group = true;
                    }
                }
                if let (true, Some(t)) = (is, n_row) {
                    let key = group_key_for(t, by, &clock.now, &self.statuses);
                    came.push((t.clone(), key));
                }
            }
            for (t, key) in &came {
                put_in(&mut rows, t, &new);
                let key = if single(by, &groups) {
                    "all"
                } else {
                    key.as_str()
                };
                match groups.iter_mut().find(|g| g.key == key) {
                    Some(g) => {
                        let at = put_in(&mut g.tasks, t, &new);
                        placed.entry(t.id.clone()).or_default().1 = Some((key.to_string(), at));
                    }
                    None => changed_group = true,
                }
            }
            // One moved row per group at most, back where it was: the shape holds.
            let mut per_group: HashMap<&str, usize> = HashMap::new();
            for (from, to) in placed.values() {
                if from.as_ref().map(|f| &f.0) != to.as_ref().map(|t| &t.0)
                    || from.as_ref().map(|f| f.1) != to.as_ref().map(|t| t.1)
                {
                    shape = true;
                }
                for g in [from, to].into_iter().flatten() {
                    *per_group.entry(g.0.as_str()).or_default() += 1;
                }
            }
            if per_group.values().any(|n| *n > 2) {
                shape = true;
            }
            regroup = changed_group
                || (!single(by, &groups) && first_order(&groups, &new) != order_before);
            // Whether each touched task (and each changed one's dependents) is listed now: the
            // subtasks and facts below read it.
            let mut ask: HashSet<String> = touched;
            for c in &changed {
                ask.extend(s.indexes.dependents_of(c, &s.tasks).map(|t| t.id.clone()));
            }
            for id in ask {
                let listed = new.state(&id).1.shown(self.done_shown);
                shown_now.insert(id, listed);
            }
            if mine {
                open_total = me.as_deref().map_or(0, |me| {
                    s.indexes
                        .assigned_to(me)
                        .filter(|t| is_live(t))
                        .filter(|t| moduo_tasks_core::is_open_task(t))
                        .count()
                }) as isize;
            }
        }
        if regroup {
            let gctx = self.group_cx(&data, &s, &clock);
            groups = group_tasks(&rows, by, &gctx);
        }
        self.rows = rows;
        self.groups = groups;
        let (scope_n, filtered_n, notdone_n) = (
            scope_n.max(0) as usize,
            filtered_n.max(0) as usize,
            notdone_n.max(0) as usize,
        );
        self.open_total = open_total.max(0) as usize;
        self.hidden_by_filters = scope_n - filtered_n.min(scope_n);
        self.hidden_done = notdone_n;
        let shape = shape || !listing.is_empty() || regroup;
        self.catch_up_rows(
            ctx,
            &s,
            &data,
            &clock,
            (&changed, &parents, &shown_now),
            shape,
        );
        self.built = Some(Built {
            snap: s,
            data,
            keep,
            key: built.key,
            scope_n,
            filtered_n,
            notdone_n,
        });
        true
    }

    /// The subtasks under the listed rows and the kept facts, caught up: a parent whose listing or
    /// children changed reads its children again, and a row reads its facts again when its task,
    /// a child (progress) or a blocker (blocked) changed, or it came or went. `shown_now` says
    /// whether each touched task is listed now (any other is no top-level row).
    #[allow(clippy::type_complexity)]
    fn catch_up_rows(
        &mut self,
        ctx: &Ctx,
        s: &Arc<Snapshot>,
        data: &Arc<TasksData>,
        clock: &Clock,
        (changed, parents, shown_now): (&HashSet<String>, &HashSet<String>, &HashMap<String, bool>),
        mut shape: bool,
    ) {
        let shown = |id: &str| shown_now.get(id).copied().unwrap_or(false);
        // Every touched task (it came, went or changed), and the dependents of the changed.
        let mut refresh: HashSet<String> = shown_now.keys().cloned().collect();
        // Children of every parent whose listing or children may have changed.
        let mut heads: HashSet<&String> = parents.iter().collect();
        heads.extend(changed.iter());
        heads.extend(shown_now.keys());
        for p in heads {
            let before = self.children.remove(p).unwrap_or_default();
            let after: Vec<String> = if shown(p) {
                s.indexes
                    .live_children_of(p)
                    .map(|t| t.id.clone())
                    .collect()
            } else {
                Vec::new()
            };
            if before != after {
                shape = true;
            }
            refresh.extend(before);
            refresh.extend(after.iter().cloned());
            if !after.is_empty() {
                self.children.insert(p.clone(), after);
            }
        }
        let env = FactsEnv::new(self, ctx, s, data, clock);
        let mut swapped: Vec<(Rc<RowFacts>, Rc<RowFacts>)> = Vec::new();
        for id in &refresh {
            let row = s
                .tasks
                .get(id)
                .or_else(|| s.archived_tasks.get(id))
                .cloned();
            let kept_now = row.as_ref().is_some_and(|t| {
                shown(id)
                    || t.parent_id
                        .as_deref()
                        .and_then(|p| self.children.get(p))
                        .is_some_and(|kids| kids.iter().any(|k| k == id))
            });
            let prev = self.kept.remove(id);
            let was = prev.as_ref().map(|k| k.facts.clone());
            if let (true, Some(t)) = (kept_now, row) {
                let k = self.facts_for(prev, &t, &env);
                match was {
                    Some(w) if !Rc::ptr_eq(&w, &k.facts) => swapped.push((w, k.facts.clone())),
                    Some(_) => {}
                    None => shape = true,
                }
                self.kept.insert(id.clone(), k);
            } else if was.is_some() {
                shape = true;
            }
        }
        drop(env);
        if shape || self.reveal_for(ctx.cursor.as_deref()) != self.reveal {
            self.relayout(ctx);
        } else {
            self.swap_facts(&swapped);
        }
        if self
            .editing
            .as_ref()
            .is_some_and(|(id, _)| !self.kept.contains_key(id))
        {
            self.editing = None;
        }
        self.columns = self.columns_for(&self.rows, data, ctx);
        self.date_chars = self.date_chars_of();
    }
}

impl ListState {
    /// The items as they are with each changed row's facts swapped in (the shape held).
    fn swap_facts(&mut self, swapped: &[(Rc<RowFacts>, Rc<RowFacts>)]) {
        if swapped.is_empty() {
            return;
        }
        let by_old: HashMap<*const RowFacts, &Rc<RowFacts>> =
            swapped.iter().map(|(o, n)| (Rc::as_ptr(o), n)).collect();
        let items: Vec<Item> = self
            .items
            .iter()
            .map(|i| match i {
                Item::Task {
                    facts,
                    depth,
                    parent,
                } => match by_old.get(&Rc::as_ptr(facts)) {
                    Some(n) => Item::Task {
                        facts: (*n).clone(),
                        depth: *depth,
                        parent: *parent,
                    },
                    None => i.clone(),
                },
                _ => i.clone(),
            })
            .collect();
        self.items = Rc::new(items);
    }
}

/// Where a row sits: its group and its index there.
type Spot = Option<(String, usize)>;

/// One group holds every row (no grouping, or Section without sections).
fn single(by: GroupBy, groups: &[TaskGroup]) -> bool {
    by == GroupBy::None
        || (groups.len() == 1 && groups[0].key == "all" && groups[0].label.is_empty())
}
