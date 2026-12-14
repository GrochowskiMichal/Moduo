//! The Board's pure parts (`board-parts.tsx` :87-206, `task-card.tsx` :157-468): the words a
//! header, a folded column, an empty cell and a lane cell say, a card's facts, and the place's
//! tasks. The drawing only lays these out.

use std::rc::Rc;
use std::sync::Arc;

use std::collections::{HashMap, HashSet};

use moduo_contracts::model::Task;
use moduo_tasks_core::board::{BoardColumn, BoardLane};
use moduo_tasks_core::place::{all_scope, my_tasks_scope};
use moduo_tasks_store::store::Snapshot;

use super::BoardState;
use crate::facts::{row_facts, FactsInput, RowFacts};
use crate::ui::Ctx;

/// Columns virtualize from this many cards.
pub const VIRTUAL_FROM: usize = 40;

/// With lanes, a cell shows this many cards, then "+ n more" (research §3).
pub const LANE_CELL_CARDS: usize = 20;

/// The Inbox's id: mine, else any system bucket.
pub(super) fn inbox_of(s: &Snapshot) -> Option<String> {
    s.buckets
        .iter()
        .find(|b| b.is_system && b.owner_id == s.user_id)
        .or_else(|| s.buckets.iter().find(|b| b.is_system))
        .map(|b| b.id.clone())
}

/// The top-level tasks a place lists (the List's `rows_of`): a subtask whose parent isn't there
/// lists at the top; Focus, Upcoming and the passing places bring their own content.
pub fn place_tasks(ctx: &Ctx, place: &str) -> Vec<Arc<Task>> {
    let data = &ctx.data;
    // The live tasks are the table's undeleted rows (`derived::live_tasks_of`).
    let tasks = &ctx.snapshot.tasks;
    let live = |p: &str| {
        tasks
            .get(p)
            .is_some_and(|t| moduo_tasks_core::index::is_live(t))
    };
    let top = |t: &&Arc<Task>| t.parent_id.as_deref().is_none_or(|p| !live(p));
    let inbox = data.inbox.as_ref().as_ref().map(|b| b.id.as_str());
    match place {
        "all" => {
            let top: Vec<Arc<Task>> = data.live_tasks.iter().filter(top).cloned().collect();
            all_scope(&top, inbox)
        }
        "mine" => {
            let top: Vec<Arc<Task>> = data.live_tasks.iter().filter(top).cloned().collect();
            my_tasks_scope(&top, ctx.user())
        }
        "today" | "upcoming" | "wontdo" | "archived" | "trash" | "templates" | "new-view" => {
            Vec::new()
        }
        "inbox" => match inbox {
            Some(id) => data
                .live_tasks
                .iter()
                .filter(top)
                .filter(|t| t.bucket_id == id)
                .cloned()
                .collect(),
            None => Vec::new(),
        },
        project => data
            .live_tasks
            .iter()
            .chain(data.archived_tasks.iter())
            .filter(top)
            .filter(|t| t.bucket_id == project)
            .cloned()
            .collect(),
    }
}

/// A priority key's bars ("high" 3 … "unset" 0), for a priority column's or lane's mark.
pub fn priority_bars(key: &str) -> u8 {
    match key {
        "urgent" | "high" => 3,
        "medium" => 2,
        "low" => 1,
        _ => 0,
    }
}

/// Two letters for a folded column without a mark (`initials`).
pub fn initials(label: &str) -> String {
    let words: Vec<&str> = label.split_whitespace().collect();
    let s = match words.as_slice() {
        [a, b, ..] => format!(
            "{}{}",
            a.chars().next().unwrap_or(' '),
            b.chars().next().unwrap_or(' ')
        ),
        [a] => a.chars().take(2).collect(),
        [] => String::new(),
    };
    if s.is_empty() {
        "·".into()
    } else {
        s.to_uppercase()
    }
}

/// A folded column's button label: "Backlog, 1 task, unfold".
pub fn folded_label(c: &BoardColumn) -> String {
    let n = c.tasks.len();
    format!(
        "{}, {n} {}, unfold",
        c.label,
        if n == 1 { "task" } else { "tasks" }
    )
}

/// A column's "+" label: "Add a task to To do".
pub fn add_label(c: &BoardColumn) -> String {
    format!("Add a task to {}", c.label)
}

/// A column's ⋯ label: "To do options".
pub fn options_label(c: &BoardColumn) -> String {
    format!("{} options", c.label)
}

/// A column header's ⋯ menu: Fold.
pub fn column_menu(c: &BoardColumn) -> crate::choices::Choices {
    let key = c.key.clone();
    crate::choices::Choices::new(vec![crate::choices::Choice::action("board-fold", "Fold")
        .ui(move |t| t.board.toggle_fold(&key, &mut t.out))])
}

/// "Drop tasks here", or "Empty" where nothing can land (`EmptyState size="inline"`).
pub fn empty_words(c: &BoardColumn, can_edit: bool) -> &'static str {
    if can_edit && c.target.is_some() {
        "Drop tasks here"
    } else {
        "Empty"
    }
}

/// A card's assignee label ("Assignee: Pat Morgan", or "Assignee" when nobody knows the name).
pub fn assignee_label(f: &RowFacts) -> Option<String> {
    let (_, name) = f.assignee.as_ref()?;
    Some(if name.is_empty() {
        "Assignee".into()
    } else {
        format!("Assignee: {name}")
    })
}

/// A lane cell's id (`lane-<lane>-col-<column>`): its drop cell and its "more" key.
pub fn lane_cell_id(lane: &BoardLane, c: &BoardColumn) -> String {
    format!("lane-{}-col-{}", lane.key, c.key)
}

/// What a lane cell's "more" says: "+ n more", "Show fewer", or nothing.
pub fn more_words(rest: usize, open: bool) -> Option<String> {
    if open {
        Some("Show fewer".into())
    } else if rest > 0 {
        Some(format!("+ {rest} more"))
    } else {
        None
    }
}

impl BoardState {
    /// The cards a lane cell draws (20, all when opened, and the cursor's always) and how many
    /// it leaves out.
    pub fn lane_cell<'a>(
        &self,
        lane: &BoardLane,
        c: &'a BoardColumn,
        cursor: Option<&str>,
    ) -> (Vec<&'a Arc<Task>>, usize) {
        let ids: HashSet<&str> = lane.tasks.iter().map(|t| t.id.as_str()).collect();
        let shown: Vec<&Arc<Task>> = c
            .tasks
            .iter()
            .filter(|t| ids.contains(t.id.as_str()))
            .collect();
        let open = self.more_open(&lane_cell_id(lane, c));
        let mut drawn: Vec<&Arc<Task>> = if open || shown.len() <= LANE_CELL_CARDS {
            shown.clone()
        } else {
            shown[..LANE_CELL_CARDS].to_vec()
        };
        if let Some(sel) = shown.iter().find(|t| cursor == Some(t.id.as_str())) {
            if !drawn.iter().any(|t| t.id == sel.id) {
                drawn.push(sel);
            }
        }
        let rest = shown.len() - drawn.len();
        (drawn, rest)
    }

    /// The cards above each lane, down its tallest cell, by lane key (`drift_fix` counts a card
    /// by its place in the column, NV-20).
    pub fn lane_offsets(&self) -> HashMap<String, usize> {
        let by = self.lanes_by();
        let mut above = 0usize;
        let mut out = HashMap::new();
        for lane in self.lanes() {
            out.insert(lane.key.clone(), above);
            if self
                .folds
                .get(&format!("lane:{by}:{}", lane.key))
                .copied()
                .unwrap_or(false)
            {
                continue;
            }
            let ids: HashSet<&str> = lane.tasks.iter().map(|t| t.id.as_str()).collect();
            let tallest = self.columns().iter().filter(|c| !self.folded(c)).map(|c| {
                let n = c
                    .tasks
                    .iter()
                    .filter(|t| ids.contains(t.id.as_str()))
                    .count();
                if self.more_open(&lane_cell_id(lane, c)) {
                    n
                } else {
                    n.min(LANE_CELL_CARDS)
                }
            });
            above += tallest.max().unwrap_or(0);
        }
        out
    }
}

/// A card's task, the inputs its facts were read from, and the facts.
pub(super) type Card = (Arc<Task>, Rc<FactsInput>, Rc<RowFacts>);

/// Every listed card's facts, kept per task while its inputs hold (as the List does). With
/// `only` (a catch-up, `BoardState::rebuild`), a card whose task is the very same row and isn't
/// named there keeps its facts without reading its inputs again.
pub(super) fn build_facts(
    mut kept: HashMap<String, Card>,
    tasks: &[Arc<Task>],
    place: &str,
    ctx: &Ctx,
    only: Option<&HashSet<String>>,
) -> HashMap<String, Card> {
    let s = &ctx.snapshot;
    let data = &ctx.data;
    let mut next = HashMap::with_capacity(tasks.len());
    let inbox_id = data.inbox.as_ref().as_ref().map(|b| b.id.clone());
    let spans = matches!(place, "all" | "mine" | "upcoming" | "today");
    let projects: HashMap<&str, &str> = data
        .all_buckets
        .iter()
        .map(|b| (b.id.as_str(), b.name.as_str()))
        .collect();
    for task in tasks {
        if let Some(refresh) = only {
            if !refresh.contains(&task.id) {
                if let Some(k) = kept.remove(&task.id).filter(|k| Arc::ptr_eq(&k.0, task)) {
                    next.insert(task.id.clone(), k);
                    continue;
                }
            }
        }
        let is_inbox = inbox_id.as_deref() == Some(task.bucket_id.as_str());
        let tags = s.indexes.tag_names(&task.id, &s.tags);
        let input = FactsInput {
            task_key: None,
            project: if !spans {
                None
            } else if is_inbox {
                Some("Inbox".to_string())
            } else {
                projects.get(task.bucket_id.as_str()).map(|p| p.to_string())
            },
            status_name: task
                .status_id
                .as_ref()
                .and_then(|id| data.status_by_id.get(id))
                .map(|st| st.name.clone()),
            progress: s
                .indexes
                .subtask_progress_of(&task.id, &s.tasks)
                .map(|p| (p.done, p.total)),
            comments: s.comment_counts.get(&task.id).copied().unwrap_or(0),
            attachments: s.attachment_counts.get(&task.id).copied().unwrap_or(0),
            blocked: s.indexes.is_blocked(&task.id, &s.tasks),
            agent: None,
            tags,
            waiting: s.indexes.is_waiting(&task.id),
            queued: data.queued_task_ids.contains(&task.id),
            source: None,
            assignee: task
                .assignee_id
                .as_ref()
                .map(|id| (id.clone(), ctx.people.get(id).cloned().unwrap_or_default())),
            inbox: is_inbox,
            when: None,
        };
        let entry = match kept.remove(&task.id) {
            Some((k, i, f)) if (Arc::ptr_eq(&k, task) || k == *task) && *i == input => (k, i, f),
            _ => {
                let f = row_facts(task, &input, &ctx.clock);
                (task.clone(), Rc::new(input), Rc::new(f))
            }
        };
        next.insert(task.id.clone(), entry);
    }
    next
}
