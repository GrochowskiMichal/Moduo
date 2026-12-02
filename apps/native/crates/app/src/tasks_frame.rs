//! The Tasks module in the three-panel shell (NT-14, `tasks-plan-layout.tsx`, `plan-body.tsx`):
//! the rail on the left, the centre switched by place, the right pane empty for now. It opens the
//! workspace's store (`tasks_engine`), feeds its snapshot to the rail, the list and the top bar's
//! sync status, and keeps the place.
//!
//! The traps this file exists for:
//!   - **The place has one source** (`docs/decisions/tasks.md:52`): `PlanState`. The rail, a
//!     fallback and a gone project all write it through `pick`; the centre reads `place`, the rail
//!     highlight the selection.
//!   - **The app reopens on the last place**, per workspace, in a device file; a place that is gone
//!     falls back to the Inbox once the data has loaded (never on a cold start).
//!   - **The cursor has one owner, `PlanState`** (NT-15): the List reports gestures; the frame
//!     settles the cursor after each change of rows (a neighbour, else the backstop's pick) and hands
//!     it back. Focus and Upcoming opt out of the backstop and may keep nothing selected. The cursor
//!     is the right pane's subject (`cursor`).
//!   - **A new workspace's Inbox doesn't exist until first opened**: the Inbox place waits for it
//!     and shows nothing meanwhile.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use moduo_auth::Auth;
use moduo_supabase::Client;
use moduo_tasks_core::plan_state::{PlanInputs, PlanState};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::rail::RailModel;
use moduo_tasks_ui::words::clock;
use moduo_ui::gpui::{div, prelude::*, App, Context, Entity, Global, Task, Window};

use crate::prefs::DeviceStore;
use crate::sync_status::{SyncInput, SyncRetry, TasksSync};
use crate::tasks_engine::{engine, LiveConfig};

/// The signed-in session's connection, for the stores (set at sign-in).
#[derive(Clone)]
pub struct TasksConnection {
    pub client: Client,
    pub auth: Arc<Auth>,
    pub url: String,
    pub publishable_key: String,
}

impl Global for TasksConnection {}

/// Where you left Tasks, per person and workspace, on this device.
type Places = HashMap<String, String>;

/// The Display chosen per place (`tasks_display_key`), on this device.
type DisplaysFile = HashMap<String, serde_json::Value>;

fn displays_store(data_dir: Option<PathBuf>) -> Option<DeviceStore<DisplaysFile>> {
    data_dir.map(|dir| DeviceStore::new(dir.join("tasks-display.json")))
}

fn places_store(data_dir: Option<PathBuf>) -> Option<DeviceStore<Places>> {
    data_dir.map(|dir| DeviceStore::new(dir.join("tasks-places.json")))
}

fn place_key(user: &str, workspace: &str) -> String {
    format!("{user}:{workspace}")
}

/// What the place is resolved against, from a snapshot.
pub fn inputs_of(s: &Snapshot) -> PlanInputs {
    // A soft-deleted project is no place (`derived::live_buckets_of`).
    let live = || s.buckets.iter().filter(|b| !is_deleted(&b.deleted_at));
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

fn is_deleted(at: &Option<String>) -> bool {
    at.as_deref().is_some_and(|s| !s.is_empty())
}

pub struct TasksFrame {
    user: String,
    workspace: String,
    snapshot: Arc<Snapshot>,
    plan: PlanState,
    pub(crate) inputs: PlanInputs,
    rail: RailModel,
    list: Entity<TaskList>,
    /// The right pane: the cursor's task, read-only for now (NT-20).
    detail: Entity<moduo_tasks_ui::detail::TaskDetail>,
    /// The right pane with no task open (NT-35).
    project: Entity<moduo_tasks_ui::project_panel::ProjectPanel>,
    /// The Board, shown when the place's layout is Board (NT-38).
    board: Entity<moduo_tasks_ui::board::TaskBoard>,
    /// The Focus place (NT-40).
    focus: Entity<moduo_tasks_ui::focus_view::FocusView>,
    /// The Timeline, shown when the place's layout is Timeline (NT-53).
    timeline: Entity<moduo_tasks_ui::timeline_view::TimelineView>,
    /// Saved views, Templates, Recently deleted, Import and Export (NT-54).
    places_ui: Entity<crate::tasks_places::Places>,
    /// The task timer, your entries and the time report (NT-56).
    time: Entity<crate::tasks_time::TimeHost>,
    places: Option<DeviceStore<Places>>,
    displays: Option<DeviceStore<DisplaysFile>>,
    /// The fold key the List shows now (`<workspace>:<place>:<group by>` in the synced domain).
    fold_key: String,
    _prefs: Option<moduo_ui::gpui::Subscription>,
    /// The person's time region arrived or changed: the views' clocks read on it (NV-12).
    _region: moduo_ui::gpui::Subscription,
    _feed: Option<Task<()>>,
    /// The List's rows when the cursor was last settled, and the place and load state then.
    settled_rows: Vec<String>,
    settled_key: (String, bool),
    /// Edit rights to Tasks in this workspace.
    can_edit: bool,
    /// The full page, the open-by-id link and the welcome (NT-55).
    pub(crate) opener: crate::tasks_open::Opener,
}

/// Views that keep a task selected (the backstop); Focus and Upcoming may keep none.
fn has_backstop(place: &str) -> bool {
    !matches!(place, "today" | "upcoming")
}

impl TasksFrame {
    pub fn new(user: &str, workspace: &str, cx: &mut Context<Self>) -> Self {
        Self::new_in(
            user,
            workspace,
            moduo_config::identity::current_data_dir(),
            cx,
        )
    }

    /// As `new`, with the remembered places under `data_dir` (tests pass a temporary folder;
    /// `None` remembers nothing).
    pub fn new_in(
        user: &str,
        workspace: &str,
        data_dir: Option<PathBuf>,
        cx: &mut Context<Self>,
    ) -> Self {
        let snapshot = Arc::new(Snapshot::default());
        let s = snapshot.clone();
        let list = cx.new(|_| TaskList::new(s.clone(), clock()));
        let detail = cx.new(|_| moduo_tasks_ui::detail::TaskDetail::new(s.clone(), clock()));
        let project = crate::tasks_project::mount_project_panel(cx.weak_entity(), s.clone(), cx);
        let board = crate::tasks_board::mount_board(cx.weak_entity(), s.clone(), cx);
        let timeline = crate::tasks_timeline::mount_timeline(cx.weak_entity(), s.clone(), cx);
        let focus = crate::tasks_project::mount_focus(cx.weak_entity(), s, cx);
        let places_ui = crate::tasks_places::mount_places(cx.weak_entity(), user, cx);
        let time = crate::tasks_time::mount_time(cx.weak_entity(), cx);
        crate::tasks_open::wire(&list, cx);
        crate::tasks_people::wire(&list, &project, cx);
        {
            let view = moduo_ui::gpui::AnyView::from(project.clone());
            detail.update(cx, |d, cx| d.set_project_view(Some(view), cx));
        }
        {
            let ed = cx.weak_entity();
            let feed = ed.clone();
            detail.update(cx, |d, _| {
                d.on_edit(move |edit, _, cx| send_edit(&ed, edit, cx));
                // Deferred: the pane asks while the frame may be updating.
                d.on_feed_request(move |id, _, cx| {
                    let feed = feed.clone();
                    cx.defer(move |cx| crate::tasks_feed::load_feed(&feed, id, cx));
                });
            });
        }
        let this = cx.weak_entity();
        let writer = this.clone();
        let editor = this.clone();
        let folder = this.clone();
        list.update(cx, |l, _| {
            l.on_cursor(move |id, _, cx| {
                this.update(cx, |f, cx| f.select(id, cx)).ok();
            });
            let searcher = folder.clone();
            l.on_server_search(move |query, _, cx| {
                let Some(f) = searcher.upgrade() else { return };
                let (user, ws, list) = {
                    let f = f.read(cx);
                    (f.user.clone(), f.workspace.clone(), f.list.clone())
                };
                let Some(engine) = engine(cx) else { return };
                let rx = engine.search(&user, &ws, &query);
                cx.spawn(async move |cx| {
                    if let Ok(Some(ids)) = rx.await {
                        cx.update(|cx| {
                            list.update(cx, |l, cx| l.set_server_matches(&query, ids, cx))
                        });
                    }
                })
                .detach();
            });
            let shower = folder.clone();
            l.on_display(move |place, display, _, cx| {
                shower
                    .update(cx, |f, _| f.save_display(&place, &display))
                    .ok();
            });
            l.on_fold(move |group, folded, _, cx| {
                folder
                    .update(cx, |f, cx| f.save_fold(group, folded, cx))
                    .ok();
            });
            let ed = editor.clone();
            l.on_edit(move |edit, _, cx| send_edit(&ed, edit, cx));
            // The multi-selection (NT-31): the right pane becomes the bulk panel.
            let picker = writer.clone();
            l.on_selection(move |ids, _, cx| {
                picker
                    .update(cx, |f, cx| {
                        f.detail.update(cx, |d, cx| d.set_selection(ids, cx))
                    })
                    .ok();
            });
            let bulker = writer.clone();
            l.on_bulk(move |intent, _, cx| {
                let Some(f) = bulker.upgrade() else { return };
                let (user, ws, can_edit) = {
                    let f = f.read(cx);
                    (f.user.clone(), f.workspace.clone(), f.can_edit)
                };
                if let Some(engine) = engine(cx) {
                    engine.bulk(&user, &ws, can_edit, intent);
                }
            });
            // A drop on a rail row, and a selection dropped as one change (NT-33).
            let railer = writer.clone();
            l.on_rail_drop(move |action, _, cx| {
                let Some(f) = railer.upgrade() else { return };
                let (user, ws, can_edit) = {
                    let f = f.read(cx);
                    (f.user.clone(), f.workspace.clone(), f.can_edit)
                };
                if let Some(engine) = engine(cx) {
                    engine.rail_drop(&user, &ws, can_edit, action);
                }
            });
            let many = writer.clone();
            l.on_drop_many(move |writes, label, _, cx| {
                let Some(f) = many.upgrade() else { return };
                let (user, ws, can_edit) = {
                    let f = f.read(cx);
                    (f.user.clone(), f.workspace.clone(), f.can_edit)
                };
                if let Some(engine) = engine(cx) {
                    engine.drop_many(&user, &ws, can_edit, writes, label);
                }
            });
            // A row drop (NT-32): the drop command with its one Undo.
            let dropper = writer.clone();
            l.on_drop(move |write, _, cx| {
                let Some(f) = dropper.upgrade() else { return };
                let (user, ws, can_edit) = {
                    let f = f.read(cx);
                    (f.user.clone(), f.workspace.clone(), f.can_edit)
                };
                if let Some(engine) = engine(cx) {
                    engine.drop_task(&user, &ws, can_edit, write);
                }
            });
            // q: in or out of my queue (NT-40).
            let queuer = writer.clone();
            l.on_toggle_queue(move |id, _, cx| {
                crate::tasks_project::send(
                    &queuer,
                    crate::tasks_ops::StructureCmd::ToggleQueue(id),
                    cx,
                )
            });
            // ⇧F: Focus on this (NT-57).
            let focuser = writer.clone();
            l.on_focus_on(move |id, _, cx| {
                let cmd = crate::tasks_ops::StructureCmd::Focus(
                    moduo_tasks_ui::focus_view::FocusIntent::Promote { id },
                );
                crate::tasks_project::send(&focuser, cmd, cx)
            });
            // The Inbox's triage (NT-37).
            let triager = writer.clone();
            l.on_inbox(move |intent, _, cx| crate::tasks_inbox::run(&triager, intent, cx));
            // The List's writes run as Tasks commands on the stores' thread (NT-17).
            l.on_intent(move |intent, _, cx| {
                let Some(f) = writer.upgrade() else { return };
                let (user, ws, can_edit) = {
                    let f = f.read(cx);
                    (f.user.clone(), f.workspace.clone(), f.can_edit)
                };
                if let Some(engine) = engine(cx) {
                    engine.act(&user, &ws, can_edit, intent);
                }
            });
        });
        let mut frame = Self {
            user: user.into(),
            workspace: String::new(),
            snapshot,
            plan: PlanState::open(workspace, None, None, false),
            inputs: PlanInputs::default(),
            rail: RailModel::default(),
            list,
            detail,
            project,
            board,
            focus,
            timeline,
            places_ui,
            time,
            places: places_store(data_dir.clone()),
            displays: displays_store(data_dir),
            fold_key: String::new(),
            // A newer copy from another device (or the first read after sign-in): folds read again.
            _region: cx.observe_global::<moduo_ui::region::TimeRegion>(|f, cx| {
                f.list.update(cx, |l, cx| l.set_clock(clock(), cx));
                f.detail.update(cx, |d, cx| d.set_clock(clock(), cx));
            }),
            _prefs: cx
                .try_global::<crate::prefs_domain::SyncedPrefs>()
                .is_some()
                .then(|| {
                    cx.observe_global::<crate::prefs_domain::SyncedPrefs>(|f, cx| {
                        let snoozed = crate::tasks_inbox::snoozes_of(
                            &crate::prefs_domain::SyncedPrefs::value(cx),
                            &f.workspace,
                        );
                        f.list.update(cx, |l, cx| l.set_snoozed(snoozed, cx));
                        f.fold_key.clear();
                        let place = f.place();
                        f.load_folds(&place, cx);
                        // Reconciled at last: the welcome may be decided now (NT-55).
                        crate::tasks_welcome::check(f, cx);
                    })
                }),
            _feed: None,
            settled_rows: Vec::new(),
            settled_key: (String::new(), false),
            can_edit: true,
            opener: Default::default(),
        };
        frame.open_workspace(workspace, cx);
        frame
    }

    /// Edit rights to Tasks here (the workspace's access): without them the List writes nothing.
    pub fn set_can_edit(&mut self, can_edit: bool, cx: &mut Context<Self>) {
        self.can_edit = can_edit;
        self.list.update(cx, |l, cx| l.set_can_edit(can_edit, cx));
        self.detail.update(cx, |d, cx| d.set_can_edit(can_edit, cx));
    }

    /// The place the centre shows: a saved view's selection shows the view's place.
    pub fn place(&self) -> String {
        let selection = self.selection();
        crate::tasks_places::view_place_of(&selection, &self.snapshot).unwrap_or(selection)
    }

    /// The rail's selection: a place, or `view:<id>`.
    pub fn selection(&self) -> String {
        self.plan.place(&self.inputs)
    }

    pub fn places(&self) -> &Entity<crate::tasks_places::Places> {
        &self.places_ui
    }

    pub fn time(&self) -> &Entity<crate::tasks_time::TimeHost> {
        &self.time
    }

    pub fn focus(&self) -> &Entity<moduo_tasks_ui::focus_view::FocusView> {
        &self.focus
    }

    /// The right pane.
    pub fn detail(&self) -> &Entity<moduo_tasks_ui::detail::TaskDetail> {
        &self.detail
    }

    /// The centre's List.
    pub fn board(&self) -> &Entity<moduo_tasks_ui::board::TaskBoard> {
        &self.board
    }

    pub fn timeline(&self) -> &Entity<moduo_tasks_ui::timeline_view::TimelineView> {
        &self.timeline
    }

    pub fn list(&self) -> &Entity<TaskList> {
        &self.list
    }

    /// The selected task: the List's cursor, the right pane's subject.
    pub fn cursor(&self) -> Option<&str> {
        self.plan.cursor()
    }

    /// A cursor gesture from the List (a click, a key), or a deep link's task.
    pub fn select(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        crate::tasks_open::cursor_moved(self, id.as_deref());
        if self.plan.set_cursor(id) {
            self.push_cursor(cx);
            cx.notify();
        }
    }

    /// The project panel shows the place's project (none for a place that spans projects).
    fn sync_project(&self, cx: &mut Context<Self>) {
        let place = self.place();
        let id = self
            .snapshot
            .buckets
            .iter()
            .chain(self.snapshot.archived_buckets.iter())
            .find(|b| b.id == place)
            .map(|b| b.id.clone());
        let snap = self.snapshot.clone();
        self.project.update(cx, |p, cx| {
            p.set_snapshot(snap, cx);
            p.set_project(id, cx);
        });
    }

    fn push_cursor(&self, cx: &mut Context<Self>) {
        self.sync_project(cx);
        let cursor = self.plan.cursor().map(str::to_string);
        self.list
            .update(cx, |l, cx| l.set_cursor(cursor.clone(), cx));
        // The pane follows the cursor.
        self.detail.update(cx, |d, cx| d.set_task(cursor, cx));
    }

    /// The place's project panel (the right pane while the full page is open, NV-20).
    pub fn project_panel(&self) -> &Entity<moduo_tasks_ui::project_panel::ProjectPanel> {
        &self.project
    }

    pub fn user(&self) -> &str {
        &self.user
    }

    pub fn can_edit(&self) -> bool {
        self.can_edit
    }

    pub fn snapshot(&self) -> Arc<Snapshot> {
        self.snapshot.clone()
    }

    pub fn workspace(&self) -> &str {
        &self.workspace
    }

    /// Another workspace: its store, its remembered place.
    pub fn open_workspace(&mut self, workspace: &str, cx: &mut Context<Self>) {
        if workspace == self.workspace {
            return;
        }
        self.workspace = workspace.into();
        crate::tasks_open::leave_page(self, cx);
        let remembered = self
            .places
            .as_ref()
            .and_then(|p| p.load().get(&place_key(&self.user, workspace)).cloned());
        self.plan = PlanState::open(workspace, None, remembered, false);
        self.set_snapshot(
            Arc::new(Snapshot {
                user_id: self.user.clone(),
                workspace_id: workspace.into(),
                ..Snapshot::default()
            }),
            cx,
        );
        self._feed = None;
        let (Some(engine), Some(conn)) = (engine(cx), cx.try_global::<TasksConnection>().cloned())
        else {
            return;
        };
        let live = LiveConfig {
            url: conn.url.clone(),
            publishable_key: conn.publishable_key.clone(),
            access_token: conn.auth.session().map(|s| s.access_token),
        };
        let mut rx = engine.open(&self.user, workspace, conn.client.clone(), live);
        crate::tasks_people::load(
            self.list.clone(),
            self.detail.clone(),
            workspace.into(),
            self.user.clone(),
            cx,
        );
        let (user, ws) = (self.user.clone(), workspace.to_string());
        let retry_engine = engine.clone();
        cx.set_global(SyncRetry(Arc::new(move || {
            retry_engine.sync_now(&user, &ws)
        })));
        self._feed = Some(cx.spawn(async move |this, cx| {
            while rx.changed().await.is_ok() {
                let snap = rx.borrow_and_update().clone();
                if this.update(cx, |f, cx| f.set_snapshot(snap, cx)).is_err() {
                    return;
                }
            }
        }));
    }

    /// A new snapshot from the store.
    pub fn set_snapshot(&mut self, snapshot: Arc<Snapshot>, cx: &mut Context<Self>) {
        if crate::parity::holds(cx) {
            return;
        }
        if !snapshot.workspace_id.is_empty() && snapshot.workspace_id != self.workspace {
            return;
        }
        self.rail = RailModel::of(&snapshot);
        self.inputs = inputs_of(&snapshot);
        self.inputs.hold_default = !self.opener.settled();
        self.snapshot = snapshot.clone();
        self.list
            .update(cx, |l, cx| l.set_snapshot(snapshot.clone(), cx));
        self.detail
            .update(cx, |d, cx| d.set_snapshot(snapshot.clone(), cx));
        self.sync_project(cx);
        TasksSync::publish(
            cx,
            SyncInput {
                offline: snapshot.offline,
                pending: snapshot.pending,
                sync_error: snapshot.sync_error.clone(),
            },
        );
        self.apply(cx);
        crate::tasks_welcome::check(self, cx);
        if !self.opener.settled() {
            let me = cx.entity();
            cx.defer(move |cx| crate::tasks_open::evaluate(&me, cx));
        }
    }

    /// What the place resolves against (`hold_default` among them).
    pub fn inputs(&self) -> &PlanInputs {
        &self.inputs
    }

    /// The full page, the link and the welcome (NT-55).
    pub fn opener(&self) -> &crate::tasks_open::Opener {
        &self.opener
    }

    pub fn opener_mut(&mut self) -> &mut crate::tasks_open::Opener {
        &mut self.opener
    }

    fn save_display(&self, place: &str, display: &moduo_tasks_core::display::TasksDisplay) {
        let (Some(store), Some(key)) = (
            &self.displays,
            moduo_tasks_core::display::tasks_display_key(&self.workspace, place),
        ) else {
            return;
        };
        let mut all = store.load();
        if let Ok(v) = serde_json::to_value(display) {
            all.insert(format!("{}:{key}", self.user), v);
            if let Err(e) = store.save(&all) {
                tracing::warn!("tasks-display.json not saved: {e}");
            }
        }
    }

    /// The place's remembered Display, handed to the List once.
    fn load_display(&mut self, place: &str, cx: &mut Context<Self>) {
        let (Some(store), Some(key)) = (
            &self.displays,
            moduo_tasks_core::display::tasks_display_key(&self.workspace, place),
        ) else {
            return;
        };
        let Some(raw) = store.load().get(&format!("{}:{key}", self.user)).cloned() else {
            return;
        };
        if let Ok(d) = serde_json::from_value::<moduo_tasks_core::display::TasksDisplay>(raw) {
            let place = place.to_string();
            self.list.update(cx, |l, cx| {
                if l.display() != d {
                    l.set_display(&place, d, cx);
                }
            });
        }
    }

    /// The List's remembered folds for this place and grouping, once per change of key.
    fn load_folds(&mut self, place: &str, cx: &mut Context<Self>) {
        let by = self.list.read(cx).effective_group_by();
        let key = moduo_tasks_core::folds::list_fold_key(&self.workspace, place, by.as_str());
        if key == self.fold_key {
            return;
        }
        self.fold_key = key.clone();
        let saved =
            crate::prefs_domain::tasks_folds(&crate::prefs_domain::SyncedPrefs::value(cx), &key);
        self.list.update(cx, |l, cx| l.set_folds(saved, cx));
    }

    /// A fold the person chose: kept for this List.
    fn save_fold(&mut self, group: String, folded: bool, cx: &mut App) {
        let key = self.fold_key.clone();
        let at = crate::prefs_sync::now_iso();
        crate::prefs_domain::SyncedPrefs::update(cx, |v| {
            crate::prefs_domain::set_tasks_fold(v, &key, &group, folded, &at)
        });
    }

    /// Open a place (the rail, a deep link).
    pub fn pick(&mut self, place: &str, cx: &mut Context<Self>) {
        if let Some(write) = self.plan.pick(place) {
            self.plan.commit(Some(write));
        }
        self.apply(cx);
    }

    fn apply(&mut self, cx: &mut Context<Self>) {
        let effects = self.plan.settle(&self.inputs);
        if let Some(write) = effects.write {
            // No address bar, no lag: a write is committed at once.
            self.plan.commit(Some(write));
        }
        crate::tasks_open::check_page(self, cx);
        if let (Some(place), Some(store)) = (effects.remember, &self.places) {
            let key = place_key(&self.user, &self.workspace);
            let mut all = store.load();
            if all.get(&key) != Some(&place) {
                all.insert(key, place);
                if let Err(e) = store.save(&all) {
                    tracing::warn!("tasks-places.json not saved: {e}");
                }
            }
        }
        let place = self.place();
        let name = crate::tasks_places::view_name_of(&self.selection(), &self.snapshot);
        self.list.update(cx, |l, cx| {
            l.set_view_name(name, cx);
            l.set_place(&place, cx);
        });
        // Leaving a view gives the place back its own Display and Filter (NT-54).
        let (sel, list) = (self.selection(), self.list.clone());
        self.places_ui
            .update(cx, |p, cx| p.selection_changed(&sel, &place, &list, cx));
        // A saved view brings its own Display (`tasks_places::open_view`).
        if !self.selection().starts_with("view:") {
            self.load_display(&place, cx);
        }
        self.load_folds(&place, cx);
        let rows = self.list.read(cx).order();
        let key = (place.clone(), self.snapshot.loaded);
        let fresh = key != self.settled_key;
        if self.snapshot.loaded {
            // The full page holds its task: no backstop under it (`listInCentre`).
            let list =
                (has_backstop(&place) && self.opener.page.is_none()).then_some(rows.as_slice());
            self.plan.settle_cursor(&self.settled_rows, list, fresh);
            self.settled_rows = rows;
            self.settled_key = key;
        }
        crate::tasks_open::sync_page(self, cx);
        self.push_cursor(cx);
        cx.notify();
    }
}

/// The left pane: the rail (NT-34: an entity that edits projects).
pub struct RailPane {
    frame: Entity<TasksFrame>,
    view: Entity<moduo_tasks_ui::rail_view::RailView>,
}

impl RailPane {
    pub fn new(frame: Entity<TasksFrame>, cx: &mut Context<Self>) -> Self {
        cx.observe(&frame, |_, _, cx| cx.notify()).detach();
        let snap = frame.read(cx).snapshot.clone();
        let place = frame.read(cx).place();
        let view = cx.new(|_| moduo_tasks_ui::rail_view::RailView::new(snap, &place));
        let (picker, writer) = (frame.clone(), frame.clone());
        let rail = view.downgrade();
        view.update(cx, |v, _| {
            v.on_pick(move |place, _, cx| picker.update(cx, |f, cx| f.pick(place, cx)));
            v.on_intent(move |intent, w, cx| {
                use moduo_tasks_ui::rail_view::RailIntent;
                if crate::tasks_templates::rail_dialog(&writer, &intent, w, cx)
                    || crate::tasks_confirms::rail_confirm(&writer, &intent, w, cx)
                {
                    return;
                }
                match &intent {
                    RailIntent::Import => {
                        let places = writer.read(cx).places().clone();
                        crate::tasks_import::open(&places, w, cx);
                        return;
                    }
                    // The rail opened the name field itself.
                    RailIntent::NewView => return,
                    RailIntent::NewTaskIn { id } => {
                        return crate::tasks_bar::new_task_in(&writer, id, w, cx)
                    }
                    _ => {}
                }
                if let RailIntent::ReorderProject { order, .. } = &intent {
                    // Each person's own order (MOD-38), in their synced preferences.
                    let ws = writer.read(cx).workspace.clone();
                    let ids = order.clone();
                    crate::prefs_domain::SyncedPrefs::update(cx, |v| {
                        crate::prefs_domain::set_project_order(v, &ws, &ids)
                    });
                    let order = order.clone();
                    rail.update(cx, |r, cx| r.set_order(order, cx)).ok();
                }
                crate::tasks_project::send_rail(&writer.downgrade(), intent, cx);
            });
        });
        Self { frame, view }
    }
}

impl Render for RailPane {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let f = self.frame.read(cx);
        let (snap, place, can_edit) = (f.snapshot.clone(), f.selection(), f.can_edit);
        let order = crate::prefs_domain::project_order(
            &crate::prefs_domain::SyncedPrefs::value(cx),
            &self.frame.read(cx).workspace,
        );
        let saved = crate::tasks_places::rail_views(&self.frame, cx);
        self.view.update(cx, |v, cx| {
            v.set_order(order, cx);
            v.set_snapshot(snap, cx);
            v.set_selection(&place, cx);
            v.set_can_edit(can_edit, cx);
            v.set_saved_views(Some(saved), cx);
        });
        div()
            .size_full()
            .flex()
            .flex_col()
            .child(div().flex_1().min_h_0().child(self.view.clone()))
    }
}

/// The centre: switched by place.
pub struct CenterPane {
    frame: Entity<TasksFrame>,
}

impl CenterPane {
    pub fn new(frame: Entity<TasksFrame>, cx: &mut Context<Self>) -> Self {
        cx.observe(&frame, |_, _, cx| cx.notify()).detach();
        Self { frame }
    }
}

impl Render for CenterPane {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::tasks_places::center(&self.frame, window, cx)
    }
}

/// A comment op, then the thread read again.
fn send_comment(
    frame: &moduo_ui::gpui::WeakEntity<TasksFrame>,
    edit: moduo_tasks_ui::edit::TaskEdit,
    cx: &mut App,
) {
    let Some(f) = frame.upgrade() else { return };
    let Some(conn) = cx.try_global::<TasksConnection>().cloned() else {
        return;
    };
    let (ws, task_id) = {
        let f = f.read(cx);
        (f.workspace.clone(), f.plan.cursor().map(String::from))
    };
    let weak = frame.clone();
    let op = crate::runtime::spawn_io(cx, crate::tasks_feed::comment_op(conn.client, ws, edit));
    cx.spawn(async move |cx| {
        let done = op.await;
        cx.update(|cx| {
            if let Err(why) = done {
                moduo_ui::primitives::toast(
                    cx,
                    moduo_ui::primitives::Toast::new("Couldn’t save the comment.")
                        .description(why)
                        .kind(moduo_ui::primitives::ToastKind::Error),
                );
            }
            if let Some(id) = task_id {
                crate::tasks_feed::load_feed(&weak, id, cx);
            }
        });
    })
    .detach();
}

/// A property edit, to this workspace's store.
pub(crate) fn send_edit(
    frame: &moduo_ui::gpui::WeakEntity<TasksFrame>,
    edit: moduo_tasks_ui::edit::TaskEdit,
    cx: &mut App,
) {
    use moduo_tasks_ui::edit::TaskEdit;
    if matches!(
        edit,
        TaskEdit::PostComment { .. }
            | TaskEdit::EditComment { .. }
            | TaskEdit::DeleteComment { .. }
    ) {
        send_comment(frame, edit, cx);
        return;
    }
    // Links are the spine's, and the native app has no port to it yet (NT-52 gap).
    if matches!(edit, TaskEdit::Link { .. }) {
        moduo_ui::primitives::toast(
            cx,
            moduo_ui::primitives::Toast::new("Links aren’t available yet"),
        );
        return;
    }
    let Some(f) = frame.upgrade() else { return };
    crate::tasks_project::sent(cx, crate::tasks_project::Sent::Edit(edit.clone()));
    let (user, ws, can_edit) = {
        let f = f.read(cx);
        (f.user.clone(), f.workspace.clone(), f.can_edit)
    };
    if let Some(engine) = engine(cx) {
        engine.edit(&user, &ws, can_edit, edit);
    }
}
