//! The List host (`task-list-view.tsx`, NT-13; places NT-14): the place's top-level tasks as a flat,
//! read-only, virtualised list; only the rows near the view are built (`VirtualStack`). The place
//! picks the rows (`plan-body.tsx` :111-197): the Inbox, a project (archived too), My tasks, All.
//!
//! The traps this file exists for:
//!   - **GPUI redraws a whole entity on `notify`.** The list is the one entity; rows are plain
//!     elements built from facts. Facts are kept per task with the task and the inputs they were
//!     read from, so a new snapshot rebuilds the facts of the tasks that changed and no others.
//!   - **The first screen paints first** (`docs/decisions/data.md`, TS-R1): facts are cheap and
//!     worked out once per change, never per frame; drawing builds only the visible rows.
//!   - **Columns come from every row the view can show**, so scrolling never pops a column in.

use std::cell::Cell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_tasks_core::derived::{TasksData, TasksSelectors, TasksTables};
use moduo_tasks_core::place::my_tasks_scope;
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, Context, Window};
use moduo_ui::primitives::VirtualStack;
use moduo_ui::theme;

use crate::columns::{
    row_columns, RowColumns, RowColumnsContext, RowPreset, DEFAULT_ROW_PROPERTIES,
};
use crate::facts::{row_facts, FactsInput, RowFacts};
use crate::row::task_row;
use crate::words::Clock;

struct Kept {
    task: Task,
    input: FactsInput,
    facts: Rc<RowFacts>,
}

pub struct TaskList {
    snapshot: Arc<Snapshot>,
    place: String,
    clock: Clock,
    selectors: TasksSelectors,
    kept: HashMap<String, Kept>,
    rows: Rc<Vec<Rc<RowFacts>>>,
    columns: RowColumns,
    facts_built: usize,
    rows_built: Rc<Cell<usize>>,
}

impl TaskList {
    pub fn new(snapshot: Arc<Snapshot>, clock: Clock) -> Self {
        let mut list = Self {
            snapshot,
            place: "all".into(),
            clock,
            selectors: TasksSelectors::default(),
            kept: HashMap::new(),
            rows: Rc::default(),
            columns: RowColumns::default(),
            facts_built: 0,
            rows_built: Rc::default(),
        };
        list.rebuild();
        list
    }

    /// A new snapshot from the store.
    pub fn set_snapshot(&mut self, snapshot: Arc<Snapshot>, cx: &mut Context<Self>) {
        if Arc::ptr_eq(&snapshot, &self.snapshot) {
            return;
        }
        self.snapshot = snapshot;
        self.rebuild();
        cx.notify();
    }

    /// Another place: its rows.
    pub fn set_place(&mut self, place: &str, cx: &mut Context<Self>) {
        if place == self.place {
            return;
        }
        self.place = place.into();
        self.rebuild();
        cx.notify();
    }

    pub fn place(&self) -> &str {
        &self.place
    }

    /// A new day or a new clock setting: every date reads again.
    pub fn set_clock(&mut self, clock: Clock, cx: &mut Context<Self>) {
        if clock == self.clock {
            return;
        }
        self.clock = clock;
        self.kept.clear();
        self.rebuild();
        cx.notify();
    }

    /// Rows built in the last frame.
    pub fn rows_built(&self) -> usize {
        self.rows_built.get()
    }

    /// Facts worked out since the list was made.
    pub fn facts_built(&self) -> usize {
        self.facts_built
    }

    pub fn facts_of(&self, task_id: &str) -> Option<Rc<RowFacts>> {
        self.kept.get(task_id).map(|k| k.facts.clone())
    }

    pub fn len(&self) -> usize {
        self.rows.len()
    }

    pub fn is_empty(&self) -> bool {
        self.rows.is_empty()
    }

    fn data(&self) -> Arc<TasksData> {
        data_of(&self.selectors, &self.snapshot)
    }

    fn rebuild(&mut self) {
        let data = self.data();
        let s = self.snapshot.clone();
        let projects: HashMap<&str, &str> = data
            .all_buckets
            .iter()
            .map(|b| (b.id.as_str(), b.name.as_str()))
            .collect();
        let sections: HashMap<&str, &str> = s
            .sections
            .iter()
            .map(|x| (x.id.as_str(), x.name.as_str()))
            .collect();
        let shown = rows_of(&data, &self.place, user_of(&s));
        let mut kept = HashMap::with_capacity(shown.len());
        let mut rows = Vec::with_capacity(shown.len());
        for task in &shown {
            let section = task
                .section_id
                .clone()
                .flatten()
                .and_then(|id| sections.get(id.as_str()).map(|n| n.to_string()));
            let input = FactsInput {
                task_key: None,
                project: projects
                    .get(task.bucket_id.as_str())
                    .map(|p| crate::words::project_label(p, section.as_deref())),
                status_name: task
                    .status_id
                    .as_ref()
                    .and_then(|id| data.status_by_id.get(id))
                    .map(|st| st.name.clone()),
                progress: data
                    .subtask_progress_by_task
                    .get(&task.id)
                    .map(|p| (p.done, p.total)),
                comments: s.comment_counts.get(&task.id).copied().unwrap_or(0),
                attachments: s.attachment_counts.get(&task.id).copied().unwrap_or(0),
            };
            let facts = match self.kept.remove(&task.id) {
                Some(k) if k.task == *task && k.input == input => k.facts,
                _ => {
                    self.facts_built += 1;
                    Rc::new(row_facts(task, &input, &self.clock))
                }
            };
            rows.push(facts.clone());
            kept.insert(
                task.id.clone(),
                Kept {
                    task: task.clone(),
                    input,
                    facts,
                },
            );
        }
        self.kept = kept;
        self.rows = Rc::new(rows);
        let queued: HashSet<String> = (*data.queued_task_ids).clone();
        let claims = data.queue_claims.clone();
        let ctx = RowColumnsContext {
            properties: DEFAULT_ROW_PROPERTIES
                .iter()
                .map(|p| p.to_string())
                .collect(),
            rows: RowPreset::Standard,
            detailed_columns: None,
            show_assignee: s.team_members.len() > 1,
            can_edit: false,
            is_queued: Box::new(move |id| queued.contains(id)),
            is_claimed: Box::new(move |id| claims.get(id).is_some_and(|c| !c.is_empty())),
            task_key: None,
            is_waiting: None,
            has_when: None,
        };
        self.columns = row_columns(&shown, &ctx);
    }
}

/// The top-level tasks a place lists.
fn rows_of(data: &TasksData, place: &str, user: Option<&str>) -> Vec<Task> {
    let top = |t: &&Task| t.parent_id.is_none();
    let inbox = data.inbox.as_ref().as_ref().map(|b| b.id.as_str());
    match place {
        "all" => data.live_tasks.iter().filter(top).cloned().collect(),
        "mine" => {
            let top: Vec<Task> = data.live_tasks.iter().filter(top).cloned().collect();
            my_tasks_scope(&top, user)
        }
        // Focus and Upcoming bring their own content (NT-40, NT-36); the passing places come later.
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
            // A new workspace's Inbox doesn't exist until first opened: nothing yet.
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

/// The top-level tasks a place lists, from a snapshot (the frame's counts and tests read it).
pub fn place_tasks(snapshot: &Snapshot, place: &str) -> Vec<Task> {
    let data = data_of(&TasksSelectors::default(), snapshot);
    rows_of(&data, place, user_of(snapshot))
}

fn user_of(s: &Snapshot) -> Option<&str> {
    Some(s.user_id.as_str()).filter(|u| !u.is_empty())
}

fn data_of(selectors: &TasksSelectors, s: &Snapshot) -> Arc<TasksData> {
    let tables = Arc::new(TasksTables {
        tasks: s.tasks.clone(),
        buckets: s.buckets.clone(),
        archived_tasks: s.archived_tasks.clone(),
        archived_buckets: s.archived_buckets.clone(),
        relations: s.relations.clone(),
        statuses: s.statuses.clone(),
        areas: s.areas.clone(),
        queue: s.queue.clone(),
        kept: Arc::default(),
        reminders: s.reminders.clone(),
        offline: s.offline,
    });
    let user = Some(s.user_id.clone()).filter(|u| !u.is_empty());
    let workspace = Some(s.workspace_id.clone()).filter(|w| !w.is_empty());
    selectors.tasks_data_of(&tables, &user, &workspace)
}

impl Render for TaskList {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let rows = self.rows.clone();
        let keys = self.rows.clone();
        let columns = self.columns;
        let built = self.rows_built.clone();
        built.set(0);
        let row_h = theme::px(cx, Token::RowH);
        div().size_full().child(
            VirtualStack::new("task-list", rows.len(), move |i, _, _, cx| {
                built.set(built.get() + 1);
                task_row(&rows[i], &columns, cx).into_any_element()
            })
            .key(move |i| keys[i].id.clone())
            .estimate(move |_| row_h),
        )
    }
}
