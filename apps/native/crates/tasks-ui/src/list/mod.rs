//! The List (`task-list-view.tsx`, NT-13; places NT-14): the place's top-level tasks, grouped,
//! their open subtasks under them, drawn virtualised. The place picks the rows (`plan-body.tsx`
//! :111-197): the Inbox, a project (archived too), My tasks, All, Upcoming.
//!
//! The traps this module exists for:
//!   - **Facts are kept per task** with the task and the inputs they were read from, so a new
//!     snapshot rebuilds the facts of the tasks that changed and no others; drawing reads facts.
//!   - **Columns come from every row the view can show**, so scrolling never pops a column in.
//!   - **The cursor has one owner** (`TasksUi::plan`, NT-15): the List reports a gesture
//!     (`out.cursor`) and reads `ctx.cursor`; it never moves a copy of its own. In
//!     `cursor_changed` it scrolls to it and opens a fold holding it.
//!   - **Writes are the owner's** (NT-17): Space/x, e, ⌘⌫ and the row's menu push an intent; the
//!     app runs the command (and its Undo toast). A menu acts on the row it was opened on.
//!
//! The model is split by the old files: `rebuild` (rows, facts, groups), `groups` (folds,
//! subtasks), `display` and `header` (Display, the view header), `filters` (search, Filter),
//! `select` (the multi-selection, bulk keys), `edits` (the title editor, pickers, nesting),
//! `row_menu`, `capture` (the inline new-task row), `drag` and `drop` (NT-32, NT-33), `inbox`
//! (triage), `move_all` (Upcoming's Earlier), `people` and `lines` (the non-task lines), `keys`.

use std::sync::Arc;

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use moduo_contracts::model::{ProjectStatus, Task};
use moduo_tasks_core::derived::TasksData;
use moduo_tasks_core::display::TasksDisplay;
use moduo_tasks_core::filters::FilterCondition;
use moduo_tasks_core::folds::FoldChoices;
use moduo_tasks_core::grouping::TaskGroup;
use moduo_tasks_core::inbox::InboxSnooze;
use moduo_tasks_core::place::my_tasks_scope;
use moduo_tasks_core::selection::TaskSelection;
use moduo_tasks_core::GroupBy;
use moduo_tasks_store::store::Snapshot;
use moduo_ui::rune::{TextEdit, Tracked};

use crate::columns::RowColumns;
use crate::facts::{FactsInput, RowFacts};
use crate::keys::TaskKey;
use crate::layout::Item;
use crate::ui::{data_of, Ctx, Out, Surface, UiRequest};

mod capture;
mod catch_up;
mod display;
mod drag;
mod draw;
mod drop;
mod edits;
mod facts_env;
mod filters;
mod groups;
mod header;
mod inbox;
mod keys;
mod lines;
mod move_all;
mod people;
mod rebuild;
mod row_menu;
mod select;
mod view;

pub use capture::{capture_bar_view, inline_capture_edit};
pub use display::{control_kind, display_panel_view, DisplayRow};
pub use drag::{
    drag_mark_el, drag_mark_view, drag_overlay_view, measured, row_drag, Drag, DragMark,
};
pub use draw::{lo, lo_tx, menu_model, named, status_glyph, xs, MenuSlot};
pub use edits::LateFixes;
pub use filters::{filter_menu_view, search_view, FilterDim};
pub use header::{
    ghost_trigger, header_compact, view_header_view, view_switch_view, ViewSwitchItem, VIEW_SWITCH,
};
pub use inbox::{inbox_triage_view, TriageMenu};
pub use lines::{completed_words, line_view, HeaderAction, HeaderMark};
pub use move_all::{move_all_choices, move_all_name};
pub use people::{first_name, order_my_tasks, INBOX_NOTE};
pub use row_menu::{row_menu_view, task_row_editing_view, toggle_label_of, ToggleLabel};
pub use view::{list_view, STACK_KEY};

/// Element keys the List asks focus to move to (`out.focus`).
pub const LIST_KEY: &str = "list";
pub const TITLE_EDIT_KEY: &str = "list/title-edit";
pub const SEARCH_KEY: &str = "list/search";
pub const CAPTURE_KEY: &str = "list/capture";
pub const DECLINE_NOTE_KEY: &str = "list/decline-note";
/// Where the List's menus hang from (each `DropdownMenu`'s `<id>-anchor`).
pub const MOVE_ALL_ANCHOR: &str = "group-earlier-move-all-menu-anchor";
pub const LATE_MOVE_ANCHOR: &str = "late-move-anchor";
pub const TRIAGE_ANCHOR: &str = "inbox-triage-menu-anchor";
pub const BULK_ANCHOR: &str = "bulk-status-menu-anchor";

/// A task the List shows, the inputs its facts were read from, and the facts.
#[derive(Clone)]
pub(crate) struct Kept {
    pub task: Arc<Task>,
    pub input: Rc<FactsInput>,
    pub facts: Rc<RowFacts>,
}

/// Which picker is open on a row (a key on the cursor's row, the row menu, a glyph or a date).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Picker {
    Status,
    Project,
    Schedule,
    Due,
}

/// What the List's body shows (`task-view-states.tsx`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ListBody {
    /// Not loaded yet: still rows, never "No tasks".
    Skeleton,
    /// Filters or search hide every task: how many, by how many conditions.
    NoMatch {
        hidden: usize,
        filters: usize,
    },
    /// A loaded place with no rows; `capture`: "+ Add a task" offered, `add_section` too.
    Empty {
        title: String,
        capture: bool,
        add_section: bool,
    },
    Rows,
}

/// The List's state.
#[derive(Default)]
pub struct ListState {
    /// The place the rows are of (the last synced `ctx.place`).
    place: String,
    pub(crate) kept: HashMap<String, Kept>,
    /// The place's top-level rows in order (every group's), and what the last build read: a new
    /// snapshot is caught up from them per changed task (`catch_up.rs`).
    rows: Vec<Arc<Task>>,
    built: Option<catch_up::Built>,
    /// Snapshots caught up per change rather than rebuilt whole (the perf harness and tests read it).
    catch_ups: usize,
    /// Every row's facts worked out lately, any place's (`facts_env::FactsCache`): a place opened
    /// again reads none of them again.
    facts_cache: facts_env::FactsCache,
    /// What is drawn, in order.
    items: Rc<Vec<Item>>,
    /// What the virtual list reads beside the items, worked out with them (`index_rows`), never
    /// per view pass: the header rows that stick, the rows' version, the lines' context, and
    /// whether the chevron's gutter shows.
    sticky: Vec<usize>,
    rows_version: u64,
    lines: lines::LinesCx,
    expand_slot: bool,
    groups: Vec<TaskGroup>,
    /// Subtasks under each listed parent, in order.
    children: HashMap<String, Vec<String>>,
    /// The grouping chosen without a Display (a test, an old caller); None: the place's default.
    group_by: Option<GroupBy>,
    folds: FoldChoices,
    /// The fold key the folds belong to (`<workspace>:<place>:<group by>`).
    fold_key: String,
    expanded: HashSet<String>,
    open_backlogs: HashSet<String>,
    /// What the cursor opens in the layout as it stands (the cursor itself is no input to it).
    reveal: crate::layout::Reveal,
    /// The rows' task ids in order (`order_ids`).
    order_ids: Rc<Vec<String>>,
    /// One project's statuses (Status grouping inside it).
    statuses: Vec<ProjectStatus>,
    /// The place is a project with sections (its default grouping is Section).
    place_has_sections: bool,
    columns: RowColumns,
    facts_built: usize,
    /// What the empty state and the header name.
    title: String,
    /// The open saved view's name.
    view_name: Option<String>,
    /// The cursor last scrolled to, and the scroll request's sequence.
    scrolled: Option<String>,
    scroll_seq: u64,
    open_total: usize,
    /// A group's quiet line after its name, by key (Upcoming's "· Fri, Oct 9 · 2").
    group_subs: HashMap<String, String>,
    /// A picker open on a row: which, and the row's task.
    picker: Option<(Picker, String)>,
    /// The row the row menu acts on (the right-pressed row).
    menu_target: Option<String>,
    /// The inline new-task row (NT-27): its draft, "Add to Focus", the text it opened with, the
    /// kept draft and the one before it, and a pasted list waiting on its offer (NT-28).
    pub capture: Option<TextEdit>,
    capture_opening: String,
    pub capture_queue: bool,
    capture_draft: (String, String),
    capture_paste: Option<String>,
    /// The Display chosen per place (NT-29).
    displays: HashMap<String, TasksDisplay>,
    /// Filters and search (NT-30). Its own `Tracked` cell inside the List's, so the rail (which
    /// reads the List untracked: its views group compares these) doesn't rebuild for a cursor
    /// move.
    filters: Tracked<Vec<FilterCondition>>,
    query: String,
    /// The search field's draft, and whether it shows.
    pub search: TextEdit,
    pub search_open: bool,
    pub filter_open: bool,
    hidden_by_filters: usize,
    server_matches: (String, HashSet<String>),
    /// The task whose title is edited in place, and its draft.
    pub editing: Option<(String, TextEdit)>,
    /// The multi-selection besides the cursor (NT-31), and ⇧S's menu.
    selection: TaskSelection,
    pub bulk_status_open: bool,
    /// A row drag (NT-32): the press before it, the drag, the rects the drawing records.
    press: Option<(String, f32, f32)>,
    /// Its own cell, as `filters`: the rail lights the row a task drag is over.
    drag: Tracked<Option<Drag>>,
    rects: HashMap<String, moduo_tasks_core::drops::Rect>,
    /// The Inbox's triage (NT-37): the open menu on its task, the decline note's draft.
    triage_menu: Option<(TriageMenu, String)>,
    pub decline_note: Option<(String, TextEdit)>,
    /// This person's snoozes here: held ones leave the Inbox until their day.
    snoozed: Vec<(String, InboxSnooze)>,
    /// Display's completed tasks shown, how many it hides, the date column's widest label.
    done_shown: bool,
    hidden_done: usize,
    date_chars: usize,
    /// The place ends with "+ Add section".
    adds_section: bool,
    /// The drawing's retained state: menus, the Filter menu, Display, the header's width.
    pub menus: ListMenus,
    /// What a field's access reads while its draft is gone (a closed row being blurred).
    pub(crate) scratch: TextEdit,
}

/// The List's menus and panels as Rune keeps them between view passes.
#[derive(Default)]
pub struct ListMenus {
    /// A key's or a press's picker on a row (Status, Project, Schedule).
    pub picker: MenuSlot,
    /// The one row menu over every row (a context menu).
    pub row: moduo_ui::primitives::MenuState,
    /// The Inbox's triage menu, and ⇧S's menu over a selection.
    pub triage: MenuSlot,
    pub bulk: MenuSlot,
    /// Upcoming's Earlier "Move all…", and a late row's Move.
    pub move_all: moduo_ui::primitives::MenuState,
    pub late_move: moduo_ui::primitives::MenuState,
    /// The Display panel's selects, by row.
    pub selects: [moduo_ui::primitives::MenuState; 8],
    /// The row's due panel's month.
    pub due_cal: moduo_ui::primitives::CalendarState,
    pub filter: moduo_ui::primitives::FilterMenuState,
    pub display_open: bool,
    /// The view header's width last layout (under 576 px Filter and Display are icons).
    pub header_w: Option<f32>,
}

impl ListState {
    /// The task ids of the rows, in order, shared: the same `Rc` while the ids are the same
    /// (`relayout` keeps it; a change that only swaps facts never touches it).
    pub fn order_ids(&self) -> Rc<Vec<String>> {
        self.order_ids.clone()
    }

    /// The task ids of the rows, in order.
    pub fn order(&self) -> Vec<String> {
        self.items
            .iter()
            .filter_map(|i| i.task_id().map(str::to_string))
            .collect()
    }

    /// The full page's walk (`pageOrder`): every top-level task the place lists, in group order,
    /// a folded group's too.
    pub fn page_order(&self) -> Vec<String> {
        self.groups
            .iter()
            .flat_map(|g| g.tasks.iter().map(|t| t.id.clone()))
            .collect()
    }

    /// What is drawn, in order.
    pub fn items(&self) -> &[Item] {
        &self.items
    }

    /// The place the rows are of.
    pub fn place(&self) -> &str {
        &self.place
    }

    pub fn facts_of(&self, task_id: &str) -> Option<Rc<RowFacts>> {
        self.kept.get(task_id).map(|k| k.facts.clone())
    }

    /// The task a row shows, as the List read it.
    pub fn task_of(&self, task_id: &str) -> Option<&Arc<Task>> {
        self.kept.get(task_id).map(|k| &k.task)
    }

    /// Everything the List worked out from the snapshot (rows, groups, items, facts, counts,
    /// columns), as text: the catch-up's differential test compares it with a whole rebuild's.
    #[doc(hidden)]
    pub fn model_dump(&self) -> String {
        use std::fmt::Write;
        let mut s = String::new();
        let _ = writeln!(
            s,
            "place {} title {:?} view {:?}",
            self.place, self.title, self.view_name
        );
        let _ = writeln!(
            s,
            "open {} hidden {} done {} chars {} slot {} cols {:?}",
            self.open_total,
            self.hidden_by_filters,
            self.hidden_done,
            self.date_chars,
            self.expand_slot,
            self.columns
        );
        for g in &self.groups {
            let ids: Vec<&str> = g.tasks.iter().map(|t| t.id.as_str()).collect();
            let _ = writeln!(s, "group {} {:?} {:?}", g.key, g.label, ids);
        }
        let mut kids: Vec<_> = self.children.iter().collect();
        kids.sort();
        let _ = writeln!(s, "children {kids:?}");
        for i in self.items.iter() {
            let _ = match i {
                Item::Header {
                    key,
                    label,
                    count,
                    folded,
                } => {
                    writeln!(s, "  header {key} {label:?} {count} {folded}")
                }
                Item::Task {
                    facts,
                    depth,
                    parent,
                } => {
                    writeln!(s, "  task {} {depth} {parent:?} {facts:?}", facts.id)
                }
                Item::Backlog { key, count, shown } => {
                    writeln!(s, "  backlog {key} {count} {shown}")
                }
                Item::End { key } => writeln!(s, "  end {key}"),
                Item::AddSection => writeln!(s, "  add-section"),
                Item::Completed { count, shown } => writeln!(s, "  completed {count} {shown}"),
            };
        }
        let mut kept: Vec<_> = self.kept.iter().collect();
        kept.sort_by(|a, b| a.0.cmp(b.0));
        for (id, k) in kept {
            let _ = writeln!(s, "kept {id} {:?}", k.facts);
        }
        let _ = writeln!(
            s,
            "editing {:?} sticky {:?} version {}",
            self.editing_id(),
            self.sticky,
            self.rows_version
        );
        s
    }

    /// Lays the rows out again from scratch (tests: a cursor move that skipped it must leave the
    /// same items).
    #[doc(hidden)]
    pub fn force_relayout(&mut self, ctx: &Ctx) {
        self.relayout(ctx);
    }

    /// Snapshots the List caught up per changed task instead of rebuilding.
    pub fn catch_ups(&self) -> usize {
        self.catch_ups
    }

    /// Facts worked out since the List was made.
    pub fn facts_built(&self) -> usize {
        self.facts_built
    }

    /// Task rows drawn (open groups only).
    pub fn len(&self) -> usize {
        self.items.iter().filter(|i| i.task_id().is_some()).count()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn columns(&self) -> RowColumns {
        self.columns
    }

    /// The scope nests subtasks: every top-level row keeps the chevron's gutter.
    pub fn expand_slot(&self) -> bool {
        self.expand_slot
    }

    /// The date column's widest label, in characters (the drawing adds the clock's room).
    pub fn date_chars(&self) -> usize {
        self.date_chars
    }

    /// The row the cursor's scroll asks for, with its sequence (a new one scrolls again).
    pub fn scroll_target(&self) -> Option<(&str, u64)> {
        self.scrolled.as_deref().map(|id| (id, self.scroll_seq))
    }

    /// The task whose title is being edited.
    pub fn editing_id(&self) -> Option<&str> {
        self.editing.as_ref().map(|(id, _)| id.as_str())
    }

    /// The picker open on a row.
    pub fn picker(&self) -> Option<(Picker, &str)> {
        self.picker.as_ref().map(|(k, id)| (*k, id.as_str()))
    }

    /// What the body shows.
    pub fn body(&self, ctx: &Ctx) -> ListBody {
        if !ctx.snapshot.loaded {
            return ListBody::Skeleton;
        }
        if !self.items.is_empty() {
            return ListBody::Rows;
        }
        let searching = !self.query.trim().is_empty();
        if !self.filters.is_empty() || searching {
            return ListBody::NoMatch {
                hidden: self.hidden_by_filters,
                filters: self.filters.len() + usize::from(searching),
            };
        }
        ListBody::Empty {
            title: self.title.clone(),
            capture: *ctx.can_edit,
            add_section: self.adds_section,
        }
    }

    /// The cursor's task, for a key that writes (with edit rights, on a row the List shows).
    fn cursor_target(&self, ctx: &Ctx) -> Option<String> {
        if !*ctx.can_edit {
            return None;
        }
        (*ctx.cursor)
            .clone()
            .filter(|id| self.kept.contains_key(id))
    }

    /// A row write, only with edit rights.
    pub(crate) fn intent(&self, intent: crate::intent::ListIntent, ctx: &Ctx, out: &mut Out) {
        if *ctx.can_edit {
            out.push(crate::TasksIntent::List(intent));
        }
    }

    /// The picker drawn as a menu (Status, Project, Schedule) and the row it is on, as a key.
    pub(crate) fn picker_key(&self) -> Option<String> {
        self.picker
            .as_ref()
            .filter(|(k, _)| *k != Picker::Due)
            .map(|(k, id)| format!("{k:?}:{id}"))
    }

    pub(crate) fn triage_key(&self) -> Option<String> {
        self.triage_menu
            .as_ref()
            .map(|(k, id)| format!("{k:?}:{id}"))
    }

    pub(crate) fn bulk_menu_key(&self) -> Option<String> {
        self.bulk_status_open.then(|| "bulk".to_string())
    }

    /// Menus Rune closed (Esc, a press outside) close in the model too; a menu the model closed
    /// starts afresh next time. Every List handler runs this first (`lo`).
    pub fn settle_menus(&mut self) {
        let k = self.picker_key();
        if self.menus.picker.dismissed(k.as_deref()) {
            self.picker = None;
        }
        if self.picker_key().is_none() {
            self.menus.picker.forget();
        }
        let k = self.triage_key();
        if self.menus.triage.dismissed(k.as_deref()) {
            self.triage_menu = None;
        }
        if self.triage_menu.is_none() {
            self.menus.triage.forget();
        }
        let k = self.bulk_menu_key();
        if self.menus.bulk.dismissed(k.as_deref()) {
            self.bulk_status_open = false;
        }
        if !self.bulk_status_open {
            self.menus.bulk.forget();
        }
        if !self.menus.row.is_open() {
            self.menu_target = None;
        }
    }

    /// This person's snoozes here, as the List holds them (`Reply::Snoozed`).
    pub fn snoozed(&self) -> &[(String, InboxSnooze)] {
        &self.snoozed
    }

    /// Drops the kept facts: they read a clock that has moved on (`TasksUi::set_clock`, the only
    /// writer of `ctx.clock`), so the next sync works every row's out again.
    pub(crate) fn forget_facts(&mut self) {
        self.kept.clear();
        self.facts_cache.clear();
    }

    /// The place's Display shows Completed → Last 7 days (its rows read the instant).
    pub(crate) fn completed_week(&self) -> bool {
        self.displays
            .get(&self.place)
            .is_some_and(|d| d.completed == moduo_tasks_core::display::CompletedMode::Week)
    }

    /// The Inbox's snoozes (synced preferences), answered by `Reply::Snoozed`.
    pub fn set_snoozed(&mut self, snoozed: Vec<(String, InboxSnooze)>, ctx: &Ctx) {
        if snoozed != self.snoozed {
            self.snoozed = snoozed;
            self.rebuild(ctx);
        }
    }
}

impl Surface for ListState {
    fn sync(&mut self, ctx: &Ctx, out: &mut Out) {
        let place_changed = ctx.place != self.place;
        if place_changed {
            self.place = (*ctx.place).clone();
            self.done_shown = false;
            self.picker = None;
            self.triage_menu = None;
            // A saved view brings its own Display (`tasks_places::open_view`).
            if !ctx.selection.starts_with("view:") {
                out.push(crate::TasksIntent::LoadDisplay {
                    place: self.place.clone(),
                });
            }
        }
        if !*ctx.can_edit {
            self.editing = None;
            self.capture = None;
        }
        if place_changed || !self.catch_up(ctx) {
            self.rebuild(ctx);
        }
        self.check_fold_key(ctx, out);
        self.prune_selection(ctx, out);
    }

    fn cursor_changed(&mut self, ctx: &Ctx) {
        if ctx.cursor != self.scrolled {
            self.scrolled = (*ctx.cursor).clone();
            self.scroll_seq += 1;
        }
        // A Won't do or completed task the cursor lands on stays in view (rows are rebuilt for
        // it); a folded group, a Backlog line or a parent holding the cursor opens for it.
        if ctx
            .cursor
            .as_ref()
            .is_some_and(|c| !self.kept.contains_key(c))
        {
            self.rebuild(ctx);
        } else if self.reveal_for(ctx.cursor.as_deref()) != self.reveal {
            // Only a move into or out of a folded group, a closed Backlog or a parent's subtasks
            // lays the rows out again: the cursor is no input to the items otherwise.
            self.relayout(ctx);
        }
    }

    fn key(&mut self, key: TaskKey, ctx: &Ctx, out: &mut Out) -> bool {
        self.handle_key(key, ctx, out)
    }
}

/// The top-level tasks a place lists.
pub(crate) fn rows_of(
    data: &TasksData,
    tasks: &moduo_tasks_core::table::Table<Task>,
    place: &str,
    user: Option<&str>,
) -> Vec<Arc<Task>> {
    // A subtask whose parent isn't there (deleted, or out of reach) lists at the top: never hidden.
    // The live tasks are the table's undeleted rows (`derived::live_tasks_of`).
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
            moduo_tasks_core::place::all_scope(&top, inbox)
        }
        "mine" => {
            let top: Vec<Arc<Task>> = data.live_tasks.iter().filter(top).cloned().collect();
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
pub fn place_tasks(snapshot: &Snapshot, place: &str) -> Vec<Arc<Task>> {
    let data = data_of(&Default::default(), snapshot);
    let user = Some(snapshot.user_id.as_str()).filter(|u| !u.is_empty());
    rows_of(&data, &snapshot.tasks, place, user)
}

/// A cross-surface request the List makes (kept here so a test reads one name).
pub(crate) fn open_capture(ctx: &Ctx, out: &mut Out) {
    if *ctx.can_edit {
        out.request(UiRequest::OpenCapture {
            place: (*ctx.place).clone(),
            queue: false,
        });
    }
}
