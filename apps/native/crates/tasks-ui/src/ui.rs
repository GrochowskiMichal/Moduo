//! [`TasksUi`]: the whole Tasks module's state as one plain value, held inside the app's window
//! state and reached through [`crate::TasksHost::tasks`]. It replaces GPUI's `TasksFrame` and every
//! view `Entity` it owned: one sub-struct per old entity, plus the frame's own job (the place, the
//! cursor's one owner `PlanState`, and settling the cursor after each change of rows).
//!
//! Every sub-state method that reacts to input has the shape
//! `fn op(&mut self, .., ctx: &Ctx, out: &mut Out)`: it changes its own fields, reads the shared
//! facts from [`Ctx`], and reports anything beyond itself to [`Out`] (a cursor gesture, a place, a
//! focus move, an intent for the app). [`TasksUi::flush`] then applies the cross-view requests
//! (the cursor's owner settles and hands it back to every surface) and leaves the intents for the
//! host. The `on::<S>` helper flushes after every handler; tests call [`TasksUi::act`].

use std::collections::HashMap;
use std::sync::Arc;

use moduo_tasks_core::derived::{TasksData, TasksSelectors, TasksTables};
use moduo_tasks_core::display::{tasks_display_base, TaskLayout, TasksDisplay};
use moduo_tasks_core::plan_state::{PlanInputs, PlanState};
use moduo_tasks_core::views::{task_view_from_row, view_id_of, view_place, TaskView};
use moduo_tasks_store::store::Snapshot;

use crate::board::BoardState;
use crate::capture::CaptureState;
use crate::detail::DetailState;
use crate::dialogs::Dialogs;
use crate::focus::FocusState;
use crate::full_page::PageState;
use crate::import::ImportState;
use crate::intent::TasksIntent;
use crate::keys::{scope_of, KeyScope, TaskKey};
use crate::list::ListState;
use crate::project_panel::ProjectPanelState;
use crate::rail::RailState;
use crate::reply::Reply;
use crate::saved_views::ViewsState;
use crate::templates::TemplatesState;
use crate::time::TimeState;
use crate::timeline::TimelineState;
use crate::trash::TrashState;
use crate::words::Clock;

/// The facts every surface reads, worked out once per change (snapshot, place, clock, rights,
/// cursor). Surfaces never keep their own copy of these.
#[derive(Clone)]
pub struct Ctx {
    pub snapshot: Arc<Snapshot>,
    /// The derived tables (live tasks, the Inbox, …), memoised on the snapshot.
    pub data: Arc<TasksData>,
    pub clock: Clock,
    /// Edit rights to Tasks in this workspace: without them no key or menu item writes.
    pub can_edit: bool,
    /// The rail's selection: a place, or `view:<id>`.
    pub selection: String,
    /// The place the centre shows (a saved view's selection shows the view's place).
    pub place: String,
    /// The selected task (the cursor's one owner is `TasksUi::plan`; this is its copy for reading).
    pub cursor: Option<String>,
    /// The workspace's people by user id (names for rows and pickers).
    pub people: HashMap<String, String>,
    /// The place's Display (layout, grouping, order, the Board's and Timeline's choices). The List
    /// owns the choices per place; this is its copy for the other surfaces, set before they sync.
    pub display: TasksDisplay,
}

impl Ctx {
    fn new(snapshot: Arc<Snapshot>, clock: Clock) -> Self {
        let data = data_of(&TasksSelectors::default(), &snapshot);
        Self {
            snapshot,
            data,
            clock,
            can_edit: true,
            selection: "all".into(),
            place: "all".into(),
            cursor: None,
            people: HashMap::new(),
            display: tasks_display_base(),
        }
    }

    /// The signed-in person, when the store knows them.
    pub fn user(&self) -> Option<&str> {
        Some(self.snapshot.user_id.as_str()).filter(|u| !u.is_empty())
    }

    /// A task by id: live, then archived.
    pub fn task(&self, id: &str) -> Option<&moduo_contracts::model::Task> {
        self.snapshot
            .tasks
            .iter()
            .chain(self.snapshot.archived_tasks.iter())
            .find(|t| t.id == id)
    }
}

/// A request a surface makes of the views around it (applied by `TasksUi::flush`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum UiRequest {
    /// A cursor gesture (a click, ↓ j ↑ k, Esc): the owner decides and hands it back.
    Cursor(Option<String>),
    /// Open a place (the rail, a deep link, a saved view).
    Pick(String),
    /// Move keyboard focus to the element with this key (the handler's `Tx::focus`).
    Focus(String),
    /// Open the task as a full page (⏎, ↗).
    OpenPage(String),
    ClosePage,
    /// The multi-selection changed: the detail pane shows the bulk panel for it.
    Selection(Vec<String>),
    /// Open quick add for this place (c in the List, ⌘N, the empty state's button, Focus's c);
    /// `queue`: "Add to Focus" starts on.
    OpenCapture {
        place: String,
        queue: bool,
    },
    /// ⋯ → Track time (the detail header): open the task's timer and entries.
    TrackTime(String),
    /// A project's ⋯ → Time report: open the project's time report.
    TimeReport(String),
    /// The place's Display changed (the List owns it): every surface syncs again.
    DisplayChanged,
    /// The List's "+ Add section": the project panel's new-section field opens (NV-10).
    StartAddSection,
    /// Open a dialog (the rail's Archive…, the project panel's "Edit statuses…", the welcome).
    OpenDialog(crate::dialogs::OpenDialog),
    /// A saved view (opened, reset, or left) hands the List its Filter and Display
    /// (`saved_views::apply_pending`).
    ApplyView,
    /// Open "Import tasks…" (the rail's hairline ⋯).
    OpenImport,
    /// Open a template dialog (Save as template…, Duplicate project…, New project from
    /// template…) from another surface.
    OpenTemplateDialog(crate::templates::TemplateAsk),
}

/// What a handler reported: cross-view requests and the intents for the app.
#[derive(Default, Debug)]
pub struct Out {
    pub intents: Vec<TasksIntent>,
    pub requests: Vec<UiRequest>,
}

impl Out {
    /// An intent for the app.
    pub fn push(&mut self, intent: TasksIntent) {
        self.intents.push(intent);
    }

    pub fn cursor(&mut self, id: Option<String>) {
        self.requests.push(UiRequest::Cursor(id));
    }

    pub fn request(&mut self, r: UiRequest) {
        self.requests.push(r);
    }

    pub fn focus(&mut self, key: impl Into<String>) {
        self.requests.push(UiRequest::Focus(key.into()));
    }
}

/// What every sub-state answers to. Defaults do nothing, so a surface implements what it needs.
pub trait Surface {
    /// The snapshot, the place, the clock or the rights changed: work out what it draws from.
    fn sync(&mut self, _ctx: &Ctx, _out: &mut Out) {}
    /// The cursor moved (the owner's copy is in `ctx.cursor`).
    fn cursor_changed(&mut self, _ctx: &Ctx) {}
    /// A key routed here by `TasksUi::key`; answers whether it was handled (false: it bubbles).
    fn key(&mut self, _key: TaskKey, _ctx: &Ctx, _out: &mut Out) -> bool {
        false
    }
}

/// Views that keep a task selected (the backstop); Focus and Upcoming may keep none.
pub fn has_backstop(place: &str) -> bool {
    !matches!(place, "today" | "upcoming")
}

/// The whole Tasks state.
pub struct TasksUi {
    pub ctx: Ctx,
    /// The place and the cursor's one owner (NT-14, NT-15).
    pub plan: PlanState,
    pub inputs: PlanInputs,
    pub list: ListState,
    pub board: BoardState,
    pub timeline: TimelineState,
    pub detail: DetailState,
    pub page: PageState,
    pub project: ProjectPanelState,
    pub rail: RailState,
    pub capture: CaptureState,
    pub focus: FocusState,
    pub time: TimeState,
    pub templates: TemplatesState,
    pub import: ImportState,
    pub views: ViewsState,
    pub trash: TrashState,
    pub dialogs: Dialogs,
    /// What handlers reported since the last flush.
    pub out: Out,
    /// Intents flushed and waiting for the host (`take_intents`).
    outbox: Vec<TasksIntent>,
    /// The element key focus should move to (taken by a `_tx` handler, `take_focus`).
    focus_request: Option<String>,
    /// The List's rows when the cursor was last settled, and the place and load state then.
    settled_rows: Vec<String>,
    settled_key: (String, bool),
}

impl TasksUi {
    /// Tasks for one workspace: what it reopens on (`remembered`) and an optional deep link.
    pub fn new(
        workspace: &str,
        remembered: Option<String>,
        link: Option<String>,
        clock: Clock,
    ) -> Self {
        let snapshot = Arc::new(Snapshot {
            workspace_id: workspace.into(),
            ..Snapshot::default()
        });
        let mut t = Self {
            ctx: Ctx::new(snapshot, clock),
            plan: PlanState::open(workspace, link, remembered, false),
            inputs: PlanInputs::default(),
            list: ListState::default(),
            board: BoardState::default(),
            timeline: TimelineState::default(),
            detail: DetailState::default(),
            page: PageState::default(),
            project: ProjectPanelState::default(),
            rail: RailState::default(),
            capture: CaptureState::default(),
            focus: FocusState::default(),
            time: TimeState::default(),
            templates: TemplatesState::default(),
            import: ImportState::default(),
            views: ViewsState::default(),
            trash: TrashState::default(),
            dialogs: Dialogs::default(),
            out: Out::default(),
            outbox: Vec::new(),
            focus_request: None,
            settled_rows: Vec::new(),
            settled_key: (String::new(), false),
        };
        t.apply();
        t
    }

    /// Runs `f` on the state, then flushes (what `on::<S>` does after every handler).
    pub fn act(&mut self, f: impl FnOnce(&mut Self)) {
        f(self);
        self.flush();
    }

    /// The intents flushed since the last call (the host runs them).
    pub fn take_intents(&mut self) -> Vec<TasksIntent> {
        std::mem::take(&mut self.outbox)
    }

    /// The element key focus should move to, once.
    pub fn take_focus(&mut self) -> Option<String> {
        self.focus_request.take()
    }

    /// Applies what handlers reported: requests between views now, intents to the outbox.
    pub fn flush(&mut self) {
        // A request may cause more (a pick settles the cursor): loop until quiet.
        for _ in 0..8 {
            let out = std::mem::take(&mut self.out);
            self.outbox.extend(out.intents);
            if out.requests.is_empty() {
                break;
            }
            for r in out.requests {
                match r {
                    UiRequest::Cursor(id) => self.select(id),
                    UiRequest::Pick(place) => self.pick(&place),
                    UiRequest::Focus(key) => self.focus_request = Some(key),
                    UiRequest::OpenPage(id) => {
                        self.page.open(&id, &self.ctx);
                        self.select(Some(id));
                    }
                    UiRequest::ClosePage => self.page.close(),
                    UiRequest::Selection(ids) => self.detail.set_selection(ids),
                    UiRequest::DisplayChanged => self.sync_all(),
                    UiRequest::StartAddSection => self.project.start_add(&self.ctx, &mut self.out),
                    UiRequest::OpenDialog(d) => self.dialogs.open(d, &self.ctx, &mut self.out),
                    UiRequest::ApplyView => crate::saved_views::apply_pending(self),
                    UiRequest::OpenCapture { place, queue } => {
                        self.capture.open(&place, queue, &self.ctx, &mut self.out)
                    }
                    UiRequest::TrackTime(id) => self.time.open_entries(&id, &mut self.out),
                    UiRequest::TimeReport(id) => {
                        self.time.open_report(&id, &self.ctx, &mut self.out)
                    }
                    UiRequest::OpenImport => self.import.open(&self.ctx, &mut self.out),
                    UiRequest::OpenTemplateDialog(ask) => {
                        self.templates.ask(ask, &self.ctx, &mut self.out)
                    }
                }
            }
        }
    }

    // ── inputs from the app ──

    /// A new snapshot from the store.
    pub fn set_snapshot(&mut self, snapshot: Arc<Snapshot>) {
        if Arc::ptr_eq(&snapshot, &self.ctx.snapshot) {
            return;
        }
        if !snapshot.workspace_id.is_empty() && snapshot.workspace_id != self.plan.workspace_id {
            return;
        }
        let hold = self.inputs.hold_default;
        self.inputs = inputs_of(&snapshot);
        self.inputs.hold_default = hold;
        self.ctx.data = data_of(&TasksSelectors::default(), &snapshot);
        self.ctx.snapshot = snapshot;
        self.apply();
    }

    /// A new day or a new clock setting: every date reads again.
    pub fn set_clock(&mut self, clock: Clock) {
        if clock != self.ctx.clock {
            self.ctx.clock = clock;
            self.sync_all();
        }
    }

    /// Edit rights here (a read-only build or a viewer).
    pub fn set_can_edit(&mut self, can_edit: bool) {
        if can_edit != self.ctx.can_edit {
            self.ctx.can_edit = can_edit;
            self.sync_all();
        }
    }

    /// The workspace's people by user id.
    pub fn set_people(&mut self, people: HashMap<String, String>) {
        if people != self.ctx.people {
            self.ctx.people = people;
            self.sync_all();
        }
    }

    /// An inbound deep link owns the entry place until it settles.
    pub fn hold_default(&mut self, hold: bool) {
        self.inputs.hold_default = hold;
        self.apply();
    }

    /// A result of background work, or an answer to a read intent (the app's `poll`).
    pub fn reply(&mut self, reply: Reply) {
        crate::reply::apply(self, reply);
        self.flush();
    }

    // ── the place and the cursor (the frame's job) ──

    /// The rail's selection: a place, or `view:<id>`.
    pub fn selection(&self) -> &str {
        &self.ctx.selection
    }

    /// The place the centre shows.
    pub fn place(&self) -> &str {
        &self.ctx.place
    }

    /// The selected task: the List's cursor, the right pane's subject.
    pub fn cursor(&self) -> Option<&str> {
        self.plan.cursor()
    }

    /// The centre's layout for the place (List, Board, Timeline).
    pub fn layout(&self) -> TaskLayout {
        self.list.display().layout
    }

    /// Open a place (the rail, a deep link).
    pub fn pick(&mut self, place: &str) {
        if let Some(write) = self.plan.pick(place) {
            self.plan.commit(Some(write));
        }
        self.apply();
    }

    /// A cursor gesture from any surface, or a deep link's task.
    pub fn select(&mut self, id: Option<String>) {
        if self.plan.set_cursor(id) {
            self.push_cursor();
        }
    }

    fn push_cursor(&mut self) {
        self.ctx.cursor = self.plan.cursor().map(str::to_string);
        let ctx = &self.ctx;
        self.list.cursor_changed(ctx);
        self.board.cursor_changed(ctx);
        self.timeline.cursor_changed(ctx);
        self.detail.cursor_changed(ctx);
        self.page.cursor_changed(ctx);
        self.project.cursor_changed(ctx);
        self.focus.cursor_changed(ctx);
        // The pane's thread read for its new task.
        self.detail.take_requests(&mut self.out);
    }

    fn sync_all(&mut self) {
        self.list.sync(&self.ctx, &mut self.out);
        self.ctx.display = self.list.display();
        // The page's Filter as the List left it: the saved views keep it per place.
        self.views.filters = self.list.filters_json();
        let (ctx, out) = (&self.ctx, &mut self.out);
        self.board.sync(ctx, out);
        self.timeline.sync(ctx, out);
        self.detail.sync(ctx, out);
        // The page walks the List's order as it is now (`pageOrder`, NV-20).
        self.page.set_order(self.list.page_order());
        self.page.sync(ctx, out);
        self.project.sync(ctx, out);
        self.rail.sync(ctx, out);
        self.capture.sync(ctx, out);
        self.focus.sync(ctx, out);
        self.time.sync(ctx, out);
        self.templates.sync(ctx, out);
        self.import.sync(ctx, out);
        self.views.sync(ctx, out);
        self.trash.sync(ctx, out);
        self.dialogs.sync(ctx, out);
    }

    /// After any change of inputs: settle the place, rebuild every surface, settle the cursor.
    fn apply(&mut self) {
        let effects = self.plan.settle(&self.inputs);
        if let Some(write) = effects.write {
            // No address bar, no lag: a write is committed at once.
            self.plan.commit(Some(write));
        }
        if let Some(place) = effects.remember {
            self.out.push(TasksIntent::RememberPlace(place));
        }
        let selection = self.plan.place(&self.inputs);
        self.ctx.place = view_place_of(&selection, &self.ctx.snapshot).unwrap_or(selection.clone());
        self.ctx.selection = selection;
        self.sync_all();
        let rows = self.list.order();
        let key = (self.ctx.place.clone(), self.ctx.snapshot.loaded);
        let fresh = key != self.settled_key;
        if self.ctx.snapshot.loaded {
            // The full page holds its task: no backstop under it (`listInCentre`).
            let backstop = has_backstop(&self.ctx.place) && !self.page.is_open();
            // Focus: opening it shows Now in Details, unless the open task is lined up here
            // (`focus-view.tsx`, "The panel follows Now").
            let queued: Vec<String> = if self.ctx.place == "today" && fresh {
                self.focus.queue.iter().map(|t| t.id.clone()).collect()
            } else {
                Vec::new()
            };
            let list = if !queued.is_empty() {
                Some(queued.as_slice())
            } else {
                backstop.then_some(rows.as_slice())
            };
            self.plan.settle_cursor(&self.settled_rows, list, fresh);
            self.settled_rows = rows;
            self.settled_key = key;
        }
        self.push_cursor();
    }

    // ── keys ──

    /// A key's meaning, routed to the surface that owns its scope. Answers whether it was
    /// handled; false lets the event bubble (Esc with nothing to clear belongs to a wider scope).
    pub fn key(&mut self, key: TaskKey) -> bool {
        let centre = self.centre();
        let (ctx, out) = (&self.ctx, &mut self.out);
        let handled = match scope_of(key) {
            KeyScope::Tasks => match centre {
                // The Board's cursor keys are the List's own (a card is a row); its own scope
                // adds ⌥⇧←/→.
                Centre::Board => self.board.key(key, ctx, out) || self.list.key(key, ctx, out),
                Centre::Timeline => self.timeline.key(key, ctx, out),
                Centre::List => self.list.key(key, ctx, out),
                _ => false,
            },
            KeyScope::Board => self.board.key(key, ctx, out),
            KeyScope::Timeline => self.timeline.key(key, ctx, out),
            KeyScope::Focus => self.focus.key(key, ctx, out),
            KeyScope::TaskPage => self.page.key(key, ctx, out),
        };
        self.flush();
        handled
    }

    /// What the centre shows (`tasks_places::center`): the full page over everything, then the
    /// place's own content, then the layout the place's Display picks.
    pub fn centre(&self) -> Centre {
        if self.page.is_open() {
            return Centre::Page;
        }
        match self.ctx.place.as_str() {
            "today" => Centre::Focus,
            "templates" => Centre::Templates,
            "trash" => Centre::Trash,
            _ => match self.layout() {
                TaskLayout::Board => Centre::Board,
                TaskLayout::Timeline => Centre::Timeline,
                _ => Centre::List,
            },
        }
    }
}

/// What the centre pane draws.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Centre {
    Page,
    Focus,
    Templates,
    Trash,
    List,
    Board,
    Timeline,
}

/// What the place is resolved against, from a snapshot.
pub fn inputs_of(s: &Snapshot) -> PlanInputs {
    let deleted = |at: &Option<String>| at.as_deref().is_some_and(|s| !s.is_empty());
    // A soft-deleted project is no place (`derived::live_buckets_of`).
    let live = || s.buckets.iter().filter(|b| !deleted(&b.deleted_at));
    let inbox = live()
        .find(|b| b.is_system && b.owner_id == s.user_id)
        .or_else(|| live().find(|b| b.is_system));
    PlanInputs {
        inbox_id: inbox.map(|b| b.id.clone()),
        bucket_ids: live()
            .filter(|b| !b.is_system)
            .map(|b| b.id.clone())
            .collect(),
        archived_bucket_ids: s.archived_buckets.iter().map(|b| b.id.clone()).collect(),
        view_selections: s
            .views
            .iter()
            .filter_map(|v| v.get("id").and_then(|id| id.as_str()))
            .map(|id| format!("view:{id}"))
            .collect(),
        first_view: None,
        loaded: s.loaded,
        reached_server: s.loaded && !s.from_cache,
        hold_default: false,
    }
}

/// The saved views in a snapshot.
pub fn views_of(snap: &Snapshot) -> Vec<TaskView> {
    snap.views.iter().filter_map(task_view_from_row).collect()
}

/// The place a view's selection shows, or None for any other selection.
pub fn view_place_of(selection: &str, snap: &Snapshot) -> Option<String> {
    let id = view_id_of(Some(selection))?;
    views_of(snap)
        .iter()
        .find(|v| v.id == id && v.deleted_at.is_none())
        .map(view_place)
}

/// The open view's name, or None for any other selection.
pub fn view_name_of(selection: &str, snap: &Snapshot) -> Option<String> {
    let id = view_id_of(Some(selection))?;
    views_of(snap)
        .into_iter()
        .find(|v| v.id == id && v.deleted_at.is_none())
        .map(|v| v.name)
}

/// The derived tables of a snapshot.
pub fn data_of(selectors: &TasksSelectors, s: &Snapshot) -> Arc<TasksData> {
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
