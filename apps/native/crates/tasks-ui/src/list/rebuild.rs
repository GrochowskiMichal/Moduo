//! The List's rebuild: the place's rows, narrowed by filters and search, sorted, their facts kept
//! per task, grouped and laid out. Apart from the host in `list.rs` to keep it under 32 KB.

use std::sync::Arc;

use std::collections::{HashMap, HashSet};

use moduo_contracts::model::Task;
use moduo_tasks_core::grouping::{group_tasks, GroupContext};

use super::facts_env::FactsEnv;
use super::{rows_of, ListState};
use crate::columns::{row_columns, RowColumnsContext, RowPreset, DEFAULT_ROW_PROPERTIES};
use crate::ui::{view_name_of, Ctx};

impl ListState {
    /// The place's rows, narrowed by filters and search, sorted, their facts kept per task,
    /// grouped and laid out.
    pub(crate) fn rebuild(&mut self, ctx: &Ctx) {
        self.follow_facts(ctx);
        let data = (*ctx.data).clone();
        let s = (*ctx.snapshot).clone();
        let clock = (*ctx.clock).clone();
        let cursor = (*ctx.cursor).clone();
        self.view_name = view_name_of(&ctx.selection, &s);
        self.place_has_sections = s.sections.iter().any(|x| x.project_id == self.place);
        let projects: HashMap<&str, &str> = data
            .all_buckets
            .iter()
            .map(|b| (b.id.as_str(), b.name.as_str()))
            .collect();
        let mut shown = rows_of(&data, &s.tasks, &self.place, ctx.user());
        if self.place == "inbox" {
            shown = self.without_snoozed(shown, &clock);
        }
        // Won't do sits in its own place; the cursor's stays in view (`use-plan-scope` `live`).
        shown.retain(|t| {
            t.status != moduo_contracts::vocab::TaskStatus::Archived
                || cursor.as_deref() == Some(t.id.as_str())
        });
        if self.place == "mine" && !self.displays.contains_key("mine") {
            let waits = |id: &str| s.indexes.is_waiting(id);
            super::people::order_my_tasks(&mut shown, &waits);
        }
        let upcoming = self.place == "upcoming";
        if upcoming {
            shown = self.upcoming_rows(&data, ctx);
        }
        // The count after the title: the place's open tasks and their open subtasks.
        // Upcoming counts its own rows (`openCount` of its scope).
        let scope: HashSet<&str> = shown.iter().map(|t| t.id.as_str()).collect();
        let under_scope = scope
            .iter()
            .filter(|_| !upcoming)
            .flat_map(|p| s.indexes.live_children_of(p))
            .filter(|t| !scope.contains(t.id.as_str()));
        self.open_total = shown
            .iter()
            .chain(under_scope)
            .filter(|t| moduo_tasks_core::is_open_task(t))
            .count();
        // My tasks counts every open task assigned to you, subtasks too (`openCount(myTasksScope)`).
        if self.place == "mine" {
            let me = ctx.user();
            self.open_total = me.map_or(0, |me| {
                s.indexes
                    .assigned_to(me)
                    .filter(|t| moduo_tasks_core::index::is_live(t))
                    .filter(|t| moduo_tasks_core::is_open_task(t))
                    .count()
            });
        }
        let scope_n = shown.len();
        // Filters and search narrow the place's rows; a server search adds what the copy lacks.
        if !self.filters.is_empty() || !self.query.trim().is_empty() {
            let before = shown.len();
            let fctx = moduo_tasks_core::filters::TaskFilterContext::new(clock.now.clone());
            let mut kept = moduo_tasks_core::search::visible_tasks(
                &shown,
                &self.filters,
                &self.query,
                None,
                &fctx,
            );
            if self.server_matches.0 == self.query && !self.server_matches.1.is_empty() {
                let have: HashSet<String> = kept.iter().map(|t| t.id.clone()).collect();
                kept.extend(
                    data.live_tasks
                        .iter()
                        .filter(|t| self.server_matches.1.contains(&t.id) && !have.contains(&t.id))
                        .cloned(),
                );
            }
            self.hidden_by_filters = before.saturating_sub(kept.len());
            shown = kept;
        } else {
            self.hidden_by_filters = 0;
        }
        let filtered_n = shown.len();
        // Display → Completed (Hidden by default) keeps done tasks out of the groups, behind the
        // list's one end line; the cursor's, and a parent with open subtasks, stay (MOD-148).
        let mode = self
            .displays
            .get(&self.place)
            .map(|d| d.completed)
            .unwrap_or(moduo_tasks_core::display::CompletedMode::Hidden);
        let open_parent = |id: &str| {
            s.indexes
                .live_children_of(id)
                .any(|c| moduo_tasks_core::is_open_task(c))
        };
        let week_ago = clock.now.timestamp().as_second() - 7 * 86_400;
        let hides = |t: &Task| {
            use moduo_tasks_core::display::CompletedMode;
            t.status != moduo_contracts::vocab::TaskStatus::Done
                || mode == CompletedMode::All
                || cursor.as_deref() == Some(t.id.as_str())
                || open_parent(&t.id)
                || (mode == CompletedMode::Week
                    && t.completed_at
                        .as_deref()
                        .or(Some(t.updated_at.as_str()))
                        .and_then(|s| s.parse::<jiff::Timestamp>().ok())
                        .is_some_and(|at| at.as_second() >= week_ago))
        };
        let before = shown.len();
        if !self.done_shown {
            shown.retain(|t| hides(t));
        }
        self.hidden_done = if self.done_shown {
            shown.iter().filter(|t| !hides(t)).count()
        } else {
            before - shown.len()
        };
        // A saved view counts the tasks it shows (`use-plan-centre.tsx`).
        // React's `scopeTasks` holds subtasks too, so the open subtasks under its rows count.
        if self.view_name.is_some() {
            let ids: HashSet<&str> = shown.iter().map(|t| t.id.as_str()).collect();
            let subtasks = ids
                .iter()
                .flat_map(|p| s.indexes.live_children_of(p))
                .filter(|t| {
                    !ids.contains(t.id.as_str())
                        && t.status != moduo_contracts::vocab::TaskStatus::Archived
                        && hides(t)
                })
                .count();
            self.open_total = shown.len() + subtasks;
        }
        // A chosen sort orders the rows before they group (Manual keeps their position order).
        if let Some(d) = self.displays.get(&self.place) {
            if d.order != moduo_tasks_core::order::TaskOrder::Manual {
                shown = moduo_tasks_core::display::order_tasks(&shown, d.order, d.order_dir);
            }
        }
        self.title = match self.place.as_str() {
            _ if self.view_name.is_some() => self.view_name.clone().unwrap_or_default(),
            "inbox" => "Inbox".into(),
            "mine" => "My tasks".into(),
            "all" => "All".into(),
            "upcoming" => "Upcoming".into(),
            p => projects
                .get(p)
                .map(|n| n.to_string())
                .or_else(|| {
                    data.archived_buckets
                        .iter()
                        .find(|b| b.id == p)
                        .map(|b| b.name.clone())
                })
                .unwrap_or_else(|| "this place".into()),
        };
        // Upcoming nests only among its own rows (React nests within the scope it lists): an
        // undated subtask isn't Upcoming's, and a dated one sits under its listed parent.
        let own_subtasks: Vec<Arc<Task>> = if upcoming {
            let ids: HashSet<String> = shown.iter().map(|t| t.id.clone()).collect();
            let (kids, top): (Vec<Arc<Task>>, Vec<Arc<Task>>) = std::mem::take(&mut shown)
                .into_iter()
                .partition(|t| t.parent_id.as_deref().is_some_and(|p| ids.contains(p)));
            shown = top;
            kids
        } else {
            Vec::new()
        };
        // Subtasks nest under a listed parent (one level, spec §11), in their order.
        let listed: HashSet<&str> = shown.iter().map(|t| t.id.as_str()).collect();
        let pool: Box<dyn Iterator<Item = &Arc<Task>>> = if upcoming {
            Box::new(own_subtasks.iter())
        } else {
            // The children index (position order per parent) for every listed row.
            Box::new(listed.iter().flat_map(|p| s.indexes.live_children_of(p)))
        };
        let mut children: HashMap<String, Vec<String>> = HashMap::new();
        let mut subtasks: Vec<Arc<Task>> = Vec::new();
        for t in pool {
            if let Some(p) = t.parent_id.as_deref().filter(|p| listed.contains(p)) {
                children
                    .entry(p.to_string())
                    .or_default()
                    .push(t.id.clone());
                subtasks.push(t.clone());
            }
        }
        let env = FactsEnv::new(self, ctx, &s, &data, &clock);
        let mut kept = HashMap::with_capacity(shown.len() + subtasks.len());
        for task in shown.iter().chain(subtasks.iter()) {
            let prev = self.kept.remove(&task.id);
            kept.insert(task.id.clone(), self.facts_for(prev, task, &env));
        }
        drop(env);
        self.kept = kept;
        self.children = children;
        self.statuses = s
            .statuses
            .iter()
            .filter(|st| st.project_id.as_deref() == Some(self.place.as_str()))
            .cloned()
            .collect();
        let by = self.effective_group_by();
        let gctx = self.group_cx(&data, &s, &clock);
        self.group_subs.clear();
        self.groups = if upcoming {
            self.upcoming_groups(&shown, &clock)
        } else {
            group_tasks(&shown, by, &gctx)
        };
        if self.place == "all" && by == moduo_tasks_core::GroupBy::Bucket {
            // A project's header names its area and an On hold or Done state (`allGroupSub`).
            for b in data.all_buckets.iter() {
                if let Some(sub) = moduo_tasks_core::place::all_group_sub(b, &data.areas) {
                    self.group_subs.insert(b.id.clone(), sub);
                }
            }
        }
        self.relayout(ctx);
        if self
            .editing
            .as_ref()
            .is_some_and(|(id, _)| !self.kept.contains_key(id))
        {
            self.editing = None;
        }
        self.columns = self.columns_for(&shown, &data, ctx);
        self.date_chars = self.date_chars_of();
        // What a later snapshot catches up from (`catch_up.rs`).
        self.rows = shown;
        self.built = self.built_now(ctx, &s, &data, cursor, scope_n, filtered_n);
    }

    /// How the place groups (`group_tasks`'s context), from the snapshot's tables.
    pub(super) fn group_cx(
        &self,
        data: &moduo_tasks_core::derived::TasksData,
        s: &moduo_tasks_store::store::Snapshot,
        clock: &crate::words::Clock,
    ) -> GroupContext {
        GroupContext {
            bucket_names: data
                .all_buckets
                .iter()
                .chain(data.archived_buckets.iter())
                .map(|b| (b.id.clone(), b.name.clone()))
                .collect(),
            sections: s
                .sections
                .iter()
                .filter(|x| x.project_id == self.place)
                .map(|x| (x.id.clone(), x.name.clone(), x.position))
                .collect(),
            teams: s
                .teams
                .iter()
                .map(|t| (t.id.clone(), t.name.clone()))
                .collect(),
            // All: area by area, as the sidebar (`allProjectOrder`).
            bucket_order: if self.place == "all" {
                let areas: Vec<String> = data.areas.iter().map(|a| a.id.clone()).collect();
                moduo_tasks_core::place::all_project_order(&data.all_buckets, &areas)
            } else {
                data.inbox
                    .as_ref()
                    .as_ref()
                    .map(|b| b.id.clone())
                    .into_iter()
                    .chain(data.all_buckets.iter().map(|b| b.id.clone()))
                    .collect()
            },
            assignees: Vec::new(),
            statuses: self.statuses.clone(),
            now: Some(clock.now.clone()),
        }
    }

    /// The columns the rows show (`row_columns` over the place's top-level rows).
    pub(super) fn columns_for(
        &self,
        rows: &[Arc<Task>],
        data: &moduo_tasks_core::derived::TasksData,
        ctx: &Ctx,
    ) -> crate::columns::RowColumns {
        let queued: HashSet<String> = (*data.queued_task_ids).clone();
        let claims = data.queue_claims.clone();
        let cctx = RowColumnsContext {
            properties: DEFAULT_ROW_PROPERTIES
                .iter()
                .map(|p| p.to_string())
                .collect(),
            rows: RowPreset::Standard,
            detailed_columns: None,
            // Solo workspaces have nobody to tell apart; My tasks is every row mine (D4-4).
            show_assignee: ctx.people.len() > 1 && self.place != "mine",
            can_edit: *ctx.can_edit,
            is_queued: Box::new(move |id| queued.contains(id)),
            is_claimed: Box::new(move |id| claims.get(id).is_some_and(|c| !c.is_empty())),
            task_key: None,
            is_waiting: None,
            has_when: None,
        };
        row_columns(rows, &cctx)
    }

    /// The date column's widest label, in characters.
    pub(super) fn date_chars_of(&self) -> usize {
        self.kept
            .values()
            .filter_map(|k| k.facts.date.as_ref())
            .map(|d| d.label.chars().count())
            .max()
            .unwrap_or(0)
    }

    /// Upcoming's rows (NT-36): your dated work and unassigned work, in Upcoming's order.
    fn upcoming_rows(
        &self,
        data: &moduo_tasks_core::derived::TasksData,
        ctx: &Ctx,
    ) -> Vec<Arc<Task>> {
        use moduo_tasks_core::upcoming::{in_upcoming, order_upcoming, UpcomingCoverage};
        let s = &ctx.snapshot;
        let me = Some(s.user_id.clone()).filter(|u| !u.is_empty());
        let coverage = UpcomingCoverage {
            my_teams: s
                .team_members
                .iter()
                .filter(|m| Some(&m.user_id) == me.as_ref())
                .map(|m| m.team_id.clone())
                .collect(),
            me,
        };
        let now = &ctx.clock.now;
        let mine: Vec<Arc<Task>> = data
            .live_tasks
            .iter()
            .filter(|t| in_upcoming(t, &coverage, now))
            .cloned()
            .collect();
        let order: Vec<&str> = data.all_buckets.iter().map(|b| b.id.as_str()).collect();
        let rank = |id: &str| order.iter().position(|b| *b == id).unwrap_or(usize::MAX);
        order_upcoming(&mine, now, rank)
    }

    /// Upcoming's day buckets, each header with its load line; none when nothing is dated.
    fn upcoming_groups(
        &mut self,
        shown: &[Arc<Task>],
        clock: &crate::words::Clock,
    ) -> Vec<moduo_tasks_core::grouping::TaskGroup> {
        use moduo_tasks_core::upcoming::{upcoming_groups, upcoming_header_line};
        if shown.is_empty() {
            return Vec::new();
        }
        let now = &clock.now;
        let mut subs = HashMap::new();
        let groups = upcoming_groups(shown, now)
            .into_iter()
            .map(|g| {
                // The quiet line after a day's name ("· Fri, Oct 9 · 2"); Earlier and Later show
                // their count instead (`ListGroupHeader` sub / count).
                if let Some(l) = upcoming_header_line(g.key, &g.tasks, now) {
                    subs.insert(g.key.to_string(), l);
                }
                moduo_tasks_core::grouping::TaskGroup {
                    key: g.key.to_string(),
                    label: g.label,
                    tasks: g.tasks,
                }
            })
            .collect();
        self.group_subs = subs;
        groups
    }
}
