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
//!   - **The cursor has one owner** (NT-15, `PlanState`): the list reports a gesture (a click, ↓ j
//!     ↑ k, Esc) through `on_cursor` and draws the cursor the owner hands back with `set_cursor`;
//!     it never moves its own copy. The container holds focus quietly (no ring) and scrolls the
//!     cursor's row into view.
//!   - **Writes are the owner's** (NT-17): Space/x, e, ⌘⌫ and the row's menu report a `ListIntent`;
//!     the owner runs the command (and its Undo toast). Only the title editor lives here, because
//!     it holds a draft and focus. A menu acts on the row it was opened on, not the cursor's.

use std::cell::Cell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_tasks_core::bulk::BulkChange;
use moduo_tasks_core::derived::{TasksData, TasksSelectors, TasksTables};
use moduo_tasks_core::place::my_tasks_scope;
use moduo_tasks_core::selection::step_cursor;
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::gpui::{
    div, prelude::*, AnyView, App, Context, Entity, FocusHandle, SharedString, Subscription, Window,
};
use moduo_ui::primitives::{ContextMenu, TextField, VirtualStack};
use moduo_ui::theme;

use crate::columns::RowColumns;
use crate::facts::{FactsInput, RowFacts};
use crate::keys::{
    AssignToMe, BulkDelete, Capture, ClearCursor, CollapseRow, CursorNext, CursorPrev, DeleteTask,
    EditTitle, ExpandRow, ExtendNext, ExtendPrev, FocusSearch, Nest, NewTask, OpenDue, OpenFilter,
    OpenProject, OpenSchedule, OpenStatus, SelectAll, ToggleDone, Unnest, KEY_CONTEXT,
};
use crate::layout::Item;
use crate::row::task_row;
use crate::row_menu::{row_menu, task_row_editing, toggle_label, ToggleLabel};
use crate::states;
use crate::words::Clock;
use moduo_contracts::model::ProjectStatus;
use moduo_tasks_core::folds::FoldChoices;
use moduo_tasks_core::grouping::TaskGroup;
use moduo_tasks_core::GroupBy;
use moduo_ui::primitives::GroupHeader;
use moduo_ui::space::sp;

#[path = "list_capture.rs"]
mod capture_impl;
#[path = "list_drag.rs"]
mod drag_impl;
#[path = "list_edits.rs"]
mod edits;
#[path = "list_filters.rs"]
mod filters_impl;
#[path = "list_groups.rs"]
mod groups;
#[path = "list_header.rs"]
mod header;
#[path = "list_rebuild.rs"]
mod rebuild_impl;
#[path = "list_select.rs"]
mod select_impl;

pub use drag_impl::{Drag, OnDrop, Rects};

pub use select_impl::{BulkIntent, OnBulk, OnSelection};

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
    /// What is drawn, in order (`layout`).
    items: Rc<Vec<Item>>,
    groups: Vec<TaskGroup>,
    /// Subtasks under each listed parent, in order.
    children: HashMap<String, Vec<String>>,
    /// The grouping; None: the place's default.
    group_by: Option<GroupBy>,
    folds: FoldChoices,
    expanded: HashSet<String>,
    open_backlogs: HashSet<String>,
    on_fold: Option<OnFold>,
    /// One project's statuses (Status grouping inside it).
    statuses: Vec<ProjectStatus>,
    columns: RowColumns,
    facts_built: usize,
    rows_built: Rc<Cell<usize>>,
    /// What the empty state names (the Inbox, a project).
    title: String,
    focus: Option<FocusHandle>,
    /// The owner's cursor, as last handed in; never moved here.
    cursor: Option<String>,
    scroll_seq: u64,
    on_cursor: Option<OnCursor>,
    accessory: Option<AnyView>,
    on_intent: Option<OnIntent>,
    on_edit: Option<crate::edit::OnEdit>,
    /// A picker opened by key on the cursor's row (⇧S status, b project) and its open request.
    picker: Option<(Picker, String, Rc<Cell<bool>>)>,
    /// Quick add (NT-27): its field and subscriptions, "Add to Focus", the draft and the one before.
    capture: Option<(Entity<TextField>, Vec<Subscription>, String)>,
    capture_queue: bool,
    capture_draft: (String, String),
    /// Text pasted as a list, waiting on "Add N tasks" or "Keep as one" (NT-28).
    capture_paste: Option<String>,
    /// The Display choices made per place (NT-29), and where a change is reported to be kept.
    displays: HashMap<String, moduo_tasks_core::display::TasksDisplay>,
    on_display: Option<OnDisplay>,
    /// Filters and search (NT-30): the conditions, the query, the search field, the filter menu's
    /// open request, how many tasks they hide, where a server search is asked, its matches.
    filters: Vec<moduo_tasks_core::filters::FilterCondition>,
    query: String,
    search_field: Option<(Entity<TextField>, Subscription)>,
    filter_open: Rc<Cell<bool>>,
    hidden_by_filters: usize,
    on_server_search: Option<OnServerSearch>,
    server_matches: (String, HashSet<String>),
    can_edit: bool,
    /// The task whose title is being edited, its field, and the field's subscription.
    editing: Option<(String, Entity<TextField>, Vec<Subscription>)>,
    /// The multi-selection besides the cursor (NT-31), its owner's callbacks and ⇧S's menu.
    selection: moduo_tasks_core::selection::TaskSelection,
    on_selection: Option<OnSelection>,
    on_bulk: Option<OnBulk>,
    bulk_status_open: Rc<Cell<bool>>,
    /// A row drag (NT-32): its owner's callback, the drag, the press before it and the rects
    /// rows record while painted.
    on_drop: Option<OnDrop>,
    drag: Option<Drag>,
    press: Option<(String, moduo_ui::gpui::Point<moduo_ui::gpui::Pixels>)>,
    rects: Rects,
}

/// Which picker a key opened on the cursor's row.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Picker {
    Status,
    Project,
    Schedule,
    Due,
}

/// A write the list asks its owner for (NT-17).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ListIntent {
    /// Complete an open task, reopen a done one.
    ToggleDone(String),
    /// The title edited in place, trimmed and changed.
    Rename {
        id: String,
        title: String,
    },
    Delete(String),
}

/// Where the list reports intents (the owner runs the commands).
pub type OnIntent = Rc<dyn Fn(ListIntent, &mut Window, &mut App)>;

/// A fold the person chose: the group key and whether it is folded (the owner keeps it).
pub type OnFold = Rc<dyn Fn(String, bool, &mut Window, &mut App)>;

/// Where a Display choice is reported, to be kept for its place.
pub type OnDisplay =
    Rc<dyn Fn(String, moduo_tasks_core::display::TasksDisplay, &mut Window, &mut App)>;

/// Where a search is asked of the server.
pub type OnServerSearch = Rc<dyn Fn(String, &mut Window, &mut App)>;

/// A cursor gesture, reported to the owner: the task to select, or none (Esc).
pub type OnCursor = Rc<dyn Fn(Option<String>, &mut Window, &mut App)>;

impl TaskList {
    pub fn new(snapshot: Arc<Snapshot>, clock: Clock) -> Self {
        let mut list = Self {
            snapshot,
            place: "all".into(),
            clock,
            selectors: TasksSelectors::default(),
            kept: HashMap::new(),
            items: Rc::default(),
            groups: Vec::new(),
            children: HashMap::new(),
            group_by: None,
            folds: FoldChoices::new(),
            expanded: HashSet::new(),
            open_backlogs: HashSet::new(),
            on_fold: None,
            statuses: Vec::new(),
            columns: RowColumns::default(),
            facts_built: 0,
            rows_built: Rc::default(),
            title: String::new(),
            focus: None,
            cursor: None,
            scroll_seq: 0,
            on_cursor: None,
            accessory: None,
            on_intent: None,
            on_edit: None,
            picker: None,
            capture: None,
            capture_queue: false,
            capture_draft: (String::new(), String::new()),
            capture_paste: None,
            displays: HashMap::new(),
            on_display: None,
            filters: Vec::new(),
            query: String::new(),
            search_field: None,
            filter_open: Rc::new(Cell::new(false)),
            hidden_by_filters: 0,
            on_server_search: None,
            server_matches: (String::new(), HashSet::new()),
            can_edit: true,
            editing: None,
            selection: Default::default(),
            on_selection: None,
            on_bulk: None,
            bulk_status_open: Rc::new(Cell::new(false)),
            on_drop: None,
            drag: None,
            press: None,
            rects: Rects::default(),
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
        self.prune_selection();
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

    /// Where the list reports cursor gestures (the cursor's owner).
    pub fn on_cursor(&mut self, f: impl Fn(Option<String>, &mut Window, &mut App) + 'static) {
        self.on_cursor = Some(Rc::new(f));
    }

    /// Where the list reports writes.
    pub fn on_intent(&mut self, f: impl Fn(ListIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    /// Where property edits from the row pickers are reported (NT-21).
    pub fn on_edit(&mut self, f: impl Fn(crate::edit::TaskEdit, &mut Window, &mut App) + 'static) {
        self.on_edit = Some(Rc::new(f));
    }

    /// Edit rights here (a read-only build or a viewer): without them no key or menu item writes.
    pub fn set_can_edit(&mut self, can_edit: bool, cx: &mut Context<Self>) {
        if can_edit == self.can_edit {
            return;
        }
        self.can_edit = can_edit;
        if !can_edit {
            self.editing = None;
        }
        cx.notify();
    }

    pub fn can_edit(&self) -> bool {
        self.can_edit
    }

    pub(crate) fn intent(&self, intent: ListIntent, window: &mut Window, cx: &mut App) {
        if !self.can_edit {
            return;
        }
        if let Some(f) = self.on_intent.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
    }

    /// The cursor's task, for a key that writes (only while the list holds focus).
    fn cursor_target(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<String> {
        if !self.owns_key(window, cx) {
            return None;
        }
        if !self.can_edit {
            return None;
        }
        self.cursor.clone().filter(|id| self.kept.contains_key(id))
    }

    fn toggle_done(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(id) = self.cursor_target(window, cx) {
            self.intent(ListIntent::ToggleDone(id), window, cx);
        }
    }

    fn delete(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(id) = self.cursor_target(window, cx) {
            self.intent(ListIntent::Delete(id), window, cx);
        }
    }

    fn edit_key(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(id) = self.cursor_target(window, cx) {
            self.start_edit(id, window, cx);
        }
    }

    /// The task being edited, if any.
    pub fn editing(&self) -> Option<&str> {
        self.editing.as_ref().map(|(id, ..)| id.as_str())
    }

    /// The owner's cursor: drawn selected and scrolled into view.
    pub fn set_cursor(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        if id == self.cursor {
            return;
        }
        self.cursor = id;
        self.scroll_seq += 1;
        // A folded group, a Backlog line or a parent holding the cursor opens for it.
        self.relayout();
        cx.notify();
    }

    pub fn cursor(&self) -> Option<&str> {
        self.cursor.as_deref()
    }

    /// A surface the list hosts inside its key scope (an inline field, a row's menu).
    pub fn set_accessory(&mut self, view: Option<AnyView>, cx: &mut Context<Self>) {
        self.accessory = view;
        cx.notify();
    }

    /// The task ids of the rows, in order.
    pub fn order(&self) -> Vec<String> {
        self.items
            .iter()
            .filter_map(|i| i.task_id().map(str::to_string))
            .collect()
    }

    pub fn focus_handle(&mut self, cx: &mut App) -> FocusHandle {
        self.focus.get_or_insert_with(|| cx.focus_handle()).clone()
    }

    fn report(&self, id: Option<String>, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_cursor.clone() {
            // The owner hands the cursor back into this entity: after this update ends.
            window.defer(cx, move |w, cx| f(id, w, cx));
        }
    }

    /// Whether a key is the list's: only while the container itself holds focus. A surface it hosts
    /// (a row's menu, an inline field) gets its keys after the bindings, so a binding that fired
    /// here would steal them: hand them on instead.
    fn owns_key(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let mine = self.focus_handle(cx).is_focused(window);
        if !mine {
            cx.propagate();
        }
        mine
    }

    fn step(&mut self, delta: i32, window: &mut Window, cx: &mut Context<Self>) {
        if !self.owns_key(window, cx) {
            return;
        }
        let order = self.order();
        if let Some(next) = step_cursor(self.cursor.as_deref(), delta, &order) {
            if Some(next.as_str()) != self.cursor.as_deref() {
                self.report(Some(next), window, cx);
            }
        }
    }

    fn clear(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.owns_key(window, cx) {
            return;
        }
        if self.cancel_drag(cx) || self.clear_selection(window, cx) {
            return;
        }
        if self.cursor.is_none() {
            // Nothing to clear: Esc belongs to a wider scope.
            cx.propagate();
            return;
        }
        self.report(None, window, cx);
    }

    fn click(&mut self, id: String, window: &mut Window, cx: &mut Context<Self>) {
        let focus = self.focus_handle(cx);
        focus.focus(window, cx);
        self.click_with_mods(id, window, cx);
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

    /// Task rows drawn (open groups only).
    pub fn len(&self) -> usize {
        self.items.iter().filter(|i| i.task_id().is_some()).count()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    fn data(&self) -> Arc<TasksData> {
        data_of(&self.selectors, &self.snapshot)
    }
}

/// The top-level tasks a place lists.
fn rows_of(data: &TasksData, place: &str, user: Option<&str>) -> Vec<Task> {
    // A subtask whose parent isn't there (deleted, or out of reach) lists at the top: never hidden.
    let live: HashSet<&str> = data.live_tasks.iter().map(|t| t.id.as_str()).collect();
    let top = |t: &&Task| t.parent_id.as_deref().is_none_or(|p| !live.contains(p));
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
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.ensure_search_field(window, cx);
        let focus = self.focus_handle(cx);
        let items = self.items.clone();
        let keys = self.items.clone();
        let heights = self.items.clone();
        let sticky: Vec<usize> = self
            .items
            .iter()
            .enumerate()
            .filter(|(_, i)| matches!(i, Item::Header { .. }))
            .map(|(n, _)| n)
            .collect();
        let row_h_sm = theme::px(cx, Token::RowHSm);
        let columns = self.columns;
        let built = self.rows_built.clone();
        built.set(0);
        let row_h = theme::px(cx, Token::RowH);
        let cursor: Option<SharedString> = self.cursor.clone().map(Into::into);
        let scroll = cursor.clone().map(|c| (c, self.scroll_seq));
        let this = cx.entity().downgrade();
        let editing = self
            .editing
            .as_ref()
            .map(|(id, field, _)| (SharedString::from(id.clone()), field.clone()));
        let can_edit = self.can_edit;
        let multi: Rc<HashSet<SharedString>> =
            Rc::new(self.selected().into_iter().map(Into::into).collect());
        let picker = self.picker.clone();
        let clock = self.clock.clone();
        // Late or drifted rows (their Move shows while selected).
        let late: Rc<HashMap<String, Task>> = Rc::new(
            self.cursor
                .as_ref()
                .and_then(|id| self.kept.get(id).map(|k| (id.clone(), k.task.clone())))
                .filter(|(_, t)| crate::date_pickers::is_late_row(t, &self.clock))
                .into_iter()
                .collect(),
        );
        let snap = self.snapshot.clone();
        let on_edit = self.on_edit.clone();
        let tasks: Rc<HashMap<String, Task>> = Rc::new(
            self.picker
                .as_ref()
                .and_then(|(_, id, _)| self.kept.get(id).map(|k| (id.clone(), k.task.clone())))
                .into_iter()
                .collect(),
        );
        let done_of: Rc<HashMap<String, ToggleLabel>> = Rc::new(
            self.kept
                .iter()
                .map(|(id, k)| (id.clone(), toggle_label(&k.task)))
                .collect(),
        );
        let body = if !self.snapshot.loaded {
            states::skeleton(cx)
        } else if items.is_empty() && (!self.filters.is_empty() || !self.query.trim().is_empty()) {
            let me = cx.entity().downgrade();
            states::no_match(
                self.hidden_by_filters,
                self.filters.len() + usize::from(!self.query.trim().is_empty()),
                move |w, cx| {
                    me.update(cx, |l, cx| l.clear_filters(w, cx)).ok();
                },
            )
        } else if items.is_empty() {
            states::empty_place(&self.title)
        } else {
            let rects = self.rects.clone();
            let this_press = cx.entity().downgrade();
            let decor = Rc::new(std::cell::RefCell::new(self.drag_decor()));
            let pinned = self.drag_pinned();
            let scroll_by = self.drag.as_ref().map(|d| d.scroll);
            VirtualStack::new("task-list", items.len(), move |i, _, _, cx| {
                let (f, depth) = match &items[i] {
                    Item::Header {
                        key,
                        label,
                        count,
                        folded,
                    } => {
                        let (key, this) = (key.to_string(), this.clone());
                        let measured = TaskList::measure(&rects, format!("h:{key}").into());
                        return div()
                            .relative()
                            .child(
                                GroupHeader::new(format!("group-{key}"), label.clone())
                                    .count(count.to_string())
                                    .collapsed(*folded)
                                    .on_toggle(move |w, cx| {
                                        let key = key.clone();
                                        this.update(cx, |l, cx| l.toggle_fold(key, w, cx)).ok();
                                    }),
                            )
                            .child(measured)
                            .into_any_element();
                    }
                    Item::Backlog { key, count, shown } => {
                        let (key, this) = (key.to_string(), this.clone());
                        let id = key.clone();
                        return states::backlog_line(&id, *count, *shown, cx, move |_, cx| {
                            let key = key.clone();
                            this.update(cx, |l, cx| l.toggle_backlog(key, cx)).ok();
                        });
                    }
                    Item::Task { facts, depth, .. } => (facts, *depth),
                };
                built.set(built.get() + 1);
                let id_key = f.id.clone();
                let selected = cursor.as_ref() == Some(&f.id) || multi.contains(&f.id);
                if let Some((_, field)) = editing.as_ref().filter(|(id, _)| *id == f.id) {
                    return task_row_editing(f, field.clone(), selected, cx);
                }
                let (id, this) = (f.id.to_string(), this.clone());
                let row = task_row(f, &columns, cx)
                    .selected(selected)
                    .on_click({
                        let (id, this) = (id.clone(), this.clone());
                        move |w, cx| {
                            let id = id.clone();
                            this.update(cx, |l, cx| l.click(id, w, cx)).ok();
                        }
                    })
                    .on_double_click({
                        let (id, this) = (id.clone(), this.clone());
                        move |w, cx| {
                            let id = id.clone();
                            this.update(cx, |l, cx| l.start_edit(id, w, cx)).ok();
                        }
                    });
                let row = match picker.as_ref().filter(|(_, pid, _)| *pid == id) {
                    Some((kind, _, request)) => crate::row_extras::with_picker(
                        row,
                        &id,
                        *kind,
                        tasks.get(&id).cloned(),
                        snap.clone(),
                        clock.clone(),
                        on_edit.clone(),
                        request.clone(),
                    ),
                    None => row,
                };
                // A late row's Move (`LateFixes`): Today or Tomorrow, while selected.
                let row = match late.get(&id).filter(|_| selected) {
                    Some(task) => crate::row_extras::with_move(
                        row,
                        &id,
                        task.clone(),
                        clock.clone(),
                        on_edit.clone(),
                    ),
                    None => row,
                };
                let done = done_of.get(&id).copied().unwrap_or(ToggleLabel::MarkDone);
                let menu = ContextMenu::new(format!("task-{id}-ctx"), row, move |_, _| {
                    row_menu(&id, done, can_edit, &this)
                })
                .grow(false);
                let measured = TaskList::measure(&rects, id_key.clone());
                let mark = decor.borrow_mut().remove(id_key.as_ref());
                // A subtask sits one step in, under its parent.
                let presser = this_press.clone();
                let pressed = id_key.to_string();
                div()
                    .relative()
                    .on_mouse_down(moduo_ui::gpui::MouseButton::Left, move |e, w, cx| {
                        let id = pressed.clone();
                        presser.update(cx, |l, cx| l.press_row(id, e, w, cx)).ok();
                    })
                    .when(depth > 0, |d| d.pl(sp(6.)))
                    .child(menu)
                    .child(measured)
                    .children(mark)
                    .into_any_element()
            })
            .key(move |i| keys[i].key())
            .estimate(move |i| match heights[i] {
                Item::Task { .. } => row_h,
                _ => row_h_sm,
            })
            .sticky(sticky)
            .scroll_to(scroll)
            .pinned(pinned)
            .scroll_by(scroll_by)
            .into_any_element()
        };
        let _ = window;
        moduo_ui::findable(div().id("task-list-keys"))
            .key_context(KEY_CONTEXT)
            .track_focus(&focus)
            .relative()
            .on_mouse_move(cx.listener(|l, e, w, cx| l.drag_move(e, w, cx)))
            .on_mouse_up(
                moduo_ui::gpui::MouseButton::Left,
                cx.listener(|l, e, w, cx| l.drag_up(e, w, cx)),
            )
            .size_full()
            .flex()
            .flex_col()
            .on_action(cx.listener(|l, _: &CursorNext, w, cx| l.step(1, w, cx)))
            .on_action(cx.listener(|l, _: &CursorPrev, w, cx| l.step(-1, w, cx)))
            .on_action(cx.listener(|l, _: &ClearCursor, w, cx| l.clear(w, cx)))
            .on_action(cx.listener(|l, _: &ToggleDone, w, cx| {
                if !l.bulk_key(Some(BulkChange::Complete), w, cx) {
                    l.toggle_done(w, cx)
                }
            }))
            .on_action(cx.listener(|l, _: &EditTitle, w, cx| {
                if !l.bulk_key(None, w, cx) {
                    l.edit_key(w, cx)
                }
            }))
            .on_action(cx.listener(|l, _: &DeleteTask, w, cx| {
                if !l.bulk_delete(w, cx) {
                    l.delete(w, cx)
                }
            }))
            .on_action(cx.listener(|l, _: &BulkDelete, w, cx| {
                if !l.bulk_delete(w, cx) {
                    cx.propagate();
                }
            }))
            .on_action(cx.listener(|l, _: &AssignToMe, w, cx| {
                let me = Some(l.snapshot.user_id.clone());
                if !l.bulk_key(Some(BulkChange::Assign(me)), w, cx) {
                    cx.propagate();
                }
            }))
            .on_action(cx.listener(|l, _: &ExtendNext, w, cx| l.extend(1, w, cx)))
            .on_action(cx.listener(|l, _: &ExtendPrev, w, cx| l.extend(-1, w, cx)))
            .on_action(cx.listener(|l, _: &SelectAll, w, cx| l.select_every(w, cx)))
            .on_action(cx.listener(|l, _: &ExpandRow, w, cx| l.expand(w, cx)))
            .on_action(cx.listener(|l, _: &Nest, w, cx| {
                if !l.bulk_key(None, w, cx) {
                    l.nest(w, cx)
                }
            }))
            .on_action(cx.listener(|l, _: &Capture, w, cx| {
                if l.owns_key(w, cx) {
                    l.open_capture(w, cx);
                }
            }))
            .on_action(cx.listener(|l, _: &NewTask, w, cx| l.open_capture(w, cx)))
            .on_action(cx.listener(|l, _: &FocusSearch, w, cx| {
                if l.owns_key(w, cx) {
                    l.focus_search(w, cx);
                }
            }))
            .on_action(cx.listener(|l, _: &OpenFilter, w, cx| {
                if l.owns_key(w, cx) {
                    l.filter_open.set(true);
                    cx.notify();
                }
            }))
            .on_action(cx.listener(|l, _: &Unnest, w, cx| {
                if !l.bulk_key(None, w, cx) {
                    l.unnest(w, cx)
                }
            }))
            .on_action(cx.listener(|l, _: &OpenStatus, w, cx| {
                if !l.open_bulk_status(w, cx) {
                    l.open_picker(Picker::Status, w, cx)
                }
            }))
            .on_action(
                cx.listener(|l, _: &OpenProject, w, cx| l.key_picker(Picker::Project, w, cx)),
            )
            .on_action(
                cx.listener(|l, _: &OpenSchedule, w, cx| l.key_picker(Picker::Schedule, w, cx)),
            )
            .on_action(cx.listener(|l, _: &OpenDue, w, cx| l.key_picker(Picker::Due, w, cx)))
            .on_action(cx.listener(|l, _: &CollapseRow, w, cx| l.collapse(w, cx)))
            .child(self.list_measure())
            .children(self.drag_overlay())
            .child(self.view_header(cx))
            .children(self.bulk_menu(cx))
            .children(self.capture.as_ref().map(|(field, _, _)| {
                let me = cx.entity().downgrade();
                let extra = self.capture_extras(cx);
                crate::capture::capture_bar(
                    field.clone(),
                    self.capture_queue,
                    move |_, cx| {
                        me.update(cx, |l, cx| {
                            l.capture_queue = !l.capture_queue;
                            cx.notify();
                        })
                        .ok();
                    },
                    extra,
                    cx,
                )
            }))
            .children(states::truncation_strip(&self.snapshot.truncated, cx))
            .child(div().flex_1().min_h_0().child(body))
            .children(self.accessory.clone())
    }
}
