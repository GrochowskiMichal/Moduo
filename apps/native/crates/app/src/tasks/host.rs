//! The window's side of Tasks (`TasksHost` for `AppState`): the stores' thread (`tasks::engine`)
//! started once per window, each store opened for the person and workspace on screen, its
//! snapshots and messages drained in `window::poll`, and every intent the views send: the stores'
//! jobs (`tasks::jobs::job_of`), the device files and synced prefs, the clipboard and file panels,
//! toasts with Undo, inbound links (`tasks::open`) and the bottom bar's tools.
//!
//! The traps this file exists for:
//!   - **A store opens only with a session token** (a scene or a test has none): nothing reaches
//!     the network from a snapshot.
//!   - **`run` has no `Tx`**: the clipboard and the file panels wait in `TasksRun::os` for the
//!     next `poll`, which runs right after the handler.
//!   - **Folds of a Board are their own reply** (`<ws>:<place>:board:<group>` keys).

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use futures::FutureExt as _;
use moduo_tasks_store::device_copy::DeviceCopies;
use moduo_tasks_ui::import::{import_zone, parse_import};
use moduo_tasks_ui::intent::{ExportIntent, ImportIntent, InboxIntent, RailIntent, WelcomeIntent};
use moduo_tasks_ui::keys::TaskKey as Key;
use moduo_tasks_ui::words::clock;
use moduo_tasks_ui::{Reply, TasksHost, TasksIntent, TasksUi, UiRequest};
use moduo_ui::primitives::{Toast, ToastKind};
use moduo_ui::rune::{FileDialogOptions, Tx};

use crate::panels::BarAction;
use crate::prefs::domain::{project_order, set_project_order, set_tasks_fold, tasks_folds};
use crate::prefs::sync::now_iso;
use crate::runtime::Inbox;
use crate::tasks::data::{LiveOutboxes, TasksData};
use crate::tasks::engine::{Job, LiveConfig, StoreEvent, TasksEngine, TasksMsg};
use crate::tasks::jobs::{job_of, JobArgs};
use crate::tasks::open::{LinkAsk, OpenEntity};
use crate::tasks::prefs::{
    csv_bytes, first_visit, mark_tasks_visit_seen, read_picked, set_snooze, snoozes_of,
    stamps_seen, tasks_role, PickedFile, TasksFiles,
};
use crate::tasks::slot::TasksSlot;
use crate::window::{AppState, Signed};

/// How long after a minute turns the window wakes for it (so `poll` reads the new minute).
const MINUTE_SLACK_MS: u64 = 20;

/// What waits for a `Tx`.
enum Os {
    Copy(String),
    SaveCsv { file_name: String, csv: String },
    PickImport,
}

/// The window's Tasks machinery.
pub struct TasksRun {
    engine: Option<TasksEngine>,
    msgs: Option<std::sync::mpsc::Receiver<TasksMsg>>,
    data_dir: Option<PathBuf>,
    pub files: TasksFiles,
    os: Vec<Os>,
    /// Answers worked out off the UI thread (a picked import file): workspace and reply.
    answers: Inbox<(String, Reply)>,
    import_stop: Option<Arc<AtomicBool>>,
    /// The views when no workspace with Tasks is open (a handler never finds none).
    spare: TasksUi,
    /// The minute the clock last read.
    minute: i64,
}

impl TasksRun {
    pub fn new(data_dir: Option<&std::path::Path>) -> Self {
        Self {
            engine: None,
            msgs: None,
            data_dir: data_dir.map(PathBuf::from),
            files: TasksFiles::new(data_dir),
            os: Vec::new(),
            answers: Inbox::default(),
            import_stop: None,
            spare: TasksUi::new("", None, None, clock()),
            minute: 0,
        }
    }

    pub fn engine(&self) -> Option<&TasksEngine> {
        self.engine.as_ref()
    }

    /// Sign-out: this person's stores stop without persisting; resolves once they have.
    pub fn stop(&self, user: &str) -> impl std::future::Future<Output = ()> + Send + 'static {
        let rx = self.engine.as_ref().map(|e| e.sign_out(user));
        async move {
            if let Some(rx) = rx {
                let _ = rx.await;
            }
        }
    }
}

fn slot_of(signed: &mut Option<Box<Signed>>) -> Option<&mut TasksSlot> {
    signed
        .as_mut()
        .and_then(|s| s.gate.chrome_mut())
        .and_then(|c| c.tasks.as_mut())
}

fn slot_ref(s: &AppState) -> Option<&TasksSlot> {
    s.chrome_ref().and_then(|c| c.tasks.as_ref())
}

/// Who runs a job: the person, the workspace and their edit rights.
fn who(s: &AppState) -> Option<(String, String, bool)> {
    let user = s.user_id()?.to_string();
    let slot = slot_ref(s)?;
    Some((user, slot.workspace_id.clone(), slot.can_edit))
}

impl TasksHost for AppState {
    fn tasks(&mut self) -> &mut TasksUi {
        match slot_of(&mut self.signed) {
            Some(slot) => &mut slot.ui,
            None => &mut self.tasks.spare,
        }
    }

    fn run(&mut self, intents: Vec<TasksIntent>) {
        for intent in intents {
            one(self, intent);
        }
        drain_ui(self);
    }
}

/// Intents the views flushed while the window acted on them (a reply, a pick).
fn drain_ui(s: &mut AppState) {
    for _ in 0..8 {
        let intents = {
            let t = s.tasks();
            t.flush();
            t.take_intents()
        };
        if intents.is_empty() {
            return;
        }
        for intent in intents {
            one(s, intent);
        }
    }
}

fn reply(s: &mut AppState, r: Reply) {
    s.tasks().reply(r);
}

fn update_prefs(s: &mut AppState, f: impl FnOnce(&mut serde_json::Value)) {
    let io = s.io.clone();
    s.synced.update(&io, f);
}

fn send(s: &AppState, job: Job) {
    let (Some(engine), Some((user, ws, can_edit))) = (s.tasks.engine.as_ref(), who(s)) else {
        return;
    };
    engine.run(&user, &ws, can_edit, job);
}

/// A row's id copies as its web link; anything else (a handle) as it is.
fn copy_text(text: &str) -> String {
    let is_id = text.len() == 36 && text.chars().filter(|c| *c == '-').count() == 4;
    if is_id {
        crate::chrome::bar::web_url(&format!("/tasks?task={text}"))
    } else {
        text.to_string()
    }
}

fn one(s: &mut AppState, intent: TasksIntent) {
    let Some((user, ws, _)) = who(s) else {
        return;
    };
    match intent {
        TasksIntent::RememberPlace(place) => s.tasks.files.remember(&user, &ws, &place),
        TasksIntent::SaveDisplay { place, display } => {
            s.tasks.files.save_display(&user, &ws, &place, &display)
        }
        TasksIntent::LoadDisplay { place } => {
            let display = s.tasks.files.display(&user, &ws, &place);
            reply(s, Reply::Display { place, display });
        }
        TasksIntent::LoadFolds { key } => {
            let folds = tasks_folds(s.synced.value(), &key);
            let r = if key.contains(":board:") {
                Reply::BoardFolds { key, folds }
            } else {
                Reply::Folds { key, folds }
            };
            reply(s, r);
        }
        TasksIntent::SaveFold { key, group, folded } => {
            let at = now_iso();
            update_prefs(s, |v| set_tasks_fold(v, &key, &group, folded, &at));
        }
        TasksIntent::Inbox(InboxIntent::Snooze { id, until }) => {
            update_prefs(s, |v| set_snooze(v, &ws, &id, &until));
            let snoozed = snoozes_of(s.synced.value(), &ws);
            reply(s, Reply::Snoozed(snoozed));
        }
        // Skip, Esc or Done: seen for good (a stamp lost on the way is written again).
        TasksIntent::Welcome(WelcomeIntent::Close) => {
            let at = now_iso();
            update_prefs(s, |v| mark_tasks_visit_seen(v, &at));
        }
        TasksIntent::Export(ExportIntent::Csv { file_name, csv }) => {
            s.tasks.os.push(Os::SaveCsv { file_name, csv })
        }
        // Save as view and Time report stay inside the views.
        TasksIntent::Export(_) => {}
        TasksIntent::AddSection { project_id } => {
            let t = s.tasks();
            t.pick(&project_id);
            t.out.request(UiRequest::StartAddSection);
        }
        TasksIntent::Undo(id) => {
            if let Some(e) = s.tasks.engine.as_ref() {
                e.undo(id);
            }
        }
        TasksIntent::Copy(text) => s.tasks.os.push(Os::Copy(copy_text(&text))),
        TasksIntent::Import(ImportIntent::PickFile) => s.tasks.os.push(Os::PickImport),
        TasksIntent::Import(ImportIntent::Stop) => {
            if let Some(stop) = &s.tasks.import_stop {
                stop.store(true, Ordering::SeqCst);
            }
        }
        TasksIntent::Import(ImportIntent::OpenProject(id)) => s.tasks().pick(&id),
        TasksIntent::Import(ImportIntent::Close) => {}
        TasksIntent::Import(ImportIntent::Run { plan, people }) => {
            let stop = Arc::new(AtomicBool::new(false));
            s.tasks.import_stop = Some(stop.clone());
            let args = JobArgs {
                import_stop: Some(stop),
                ..JobArgs::default()
            };
            if let Some(job) = job_of(
                TasksIntent::Import(ImportIntent::Run { plan, people }),
                &args,
            ) {
                send(s, job);
            }
        }
        TasksIntent::Rail(RailIntent::ReorderProject {
            id,
            order,
            area_id,
            area_changed,
        }) => {
            // The reader's own order is a synced pref (MOD-38); a new area is a write.
            update_prefs(s, |v| set_project_order(v, &ws, &order));
            reply(s, Reply::ProjectOrder(order.clone()));
            let intent = TasksIntent::Rail(RailIntent::ReorderProject {
                id,
                order,
                area_id,
                area_changed,
            });
            if let Some(job) = job_of(intent, &JobArgs::default()) {
                send(s, job);
            }
        }
        intent => {
            let t = s.tasks();
            let args = JobArgs {
                time_open: t.time.open.clone(),
                report_project: t.time.report.as_ref().map(|r| r.project_id.clone()),
                import_stop: None,
            };
            if let Some(job) = job_of(intent, &args) {
                send(s, job);
            }
        }
    }
}

// ── links ──

/// The asks a link makes, sent to the stores' thread after the opener has run.
#[derive(Default)]
struct Asks {
    lookups: Vec<String>,
    deleted: Vec<String>,
    retry: bool,
    can: bool,
}

impl LinkAsk for Asks {
    fn lookup(&mut self, handle: String) {
        self.lookups.push(handle);
    }
    fn deleted(&mut self, id: String) {
        self.deleted.push(id);
    }
    fn retry_later(&mut self) {
        self.retry = true;
    }
    fn can_lookup(&self) -> bool {
        self.can
    }
}

fn job(
    f: impl FnOnce(crate::tasks::engine::StoreCx) -> futures::future::LocalBoxFuture<'static, ()>
        + Send
        + 'static,
) -> Job {
    Box::new(f)
}

fn send_asks(s: &AppState, asks: Asks) {
    for handle in asks.lookups {
        send(
            s,
            job(move |cx| {
                async move {
                    let server = moduo_tasks_commands::ClientServer {
                        client: cx.client.clone(),
                        user_id: cx.user.clone(),
                        tz: jiff::tz::TimeZone::system(),
                    };
                    let answer = server
                        .resolve_handle(&cx.workspace, &handle)
                        .await
                        .map_err(|_| ());
                    let (user, workspace) = (cx.user.clone(), cx.workspace.clone());
                    cx.sink.post(TasksMsg::Handle {
                        user,
                        workspace,
                        handle,
                        answer,
                    });
                }
                .boxed_local()
            }),
        );
    }
    for id in asks.deleted {
        send(
            s,
            job(move |cx| {
                async move {
                    let trash = cx.commands.list_trash().await;
                    if trash.is_some_and(|t| t.tasks.iter().any(|x| x.id == id)) {
                        let (user, workspace) = (cx.user.clone(), cx.workspace.clone());
                        cx.sink.post(TasksMsg::Deleted {
                            user,
                            workspace,
                            id,
                        });
                    }
                }
                .boxed_local()
            }),
        );
    }
    if asks.retry {
        send(
            s,
            job(move |cx| {
                async move {
                    let wait = moduo_tasks_core::deep_link::HANDLE_RETRY_MS as u64;
                    tokio::time::sleep(std::time::Duration::from_millis(wait)).await;
                    let (user, workspace) = (cx.user.clone(), cx.workspace.clone());
                    cx.sink.post(TasksMsg::RetryLink { user, workspace });
                }
                .boxed_local()
            }),
        );
    }
}

/// Runs `f` on the open slot's opener with what a link may ask.
fn with_opener(
    s: &mut AppState,
    f: impl FnOnce(
        &mut crate::tasks::open::Opener,
        &mut TasksUi,
        &crate::workspaces::TaskKey,
        &mut dyn LinkAsk,
    ),
) {
    let mut asks = Asks {
        can: s.tasks.engine.is_some(),
        ..Asks::default()
    };
    let Some(slot) = slot_of(&mut s.signed) else {
        return;
    };
    let key = slot.task_key.clone();
    f(&mut slot.opener, &mut slot.ui, &key, &mut asks);
    send_asks(s, asks);
    drain_ui(s);
}

/// Open a task or a project by id or handle (search results, in-app links; NT-55).
pub fn open_entity(s: &mut AppState, open: OpenEntity) {
    // Tasks arrived on a link: its first visit keeps this place (`holdFirstView`).
    if let Some(slot) = slot_of(&mut s.signed) {
        slot.arrived_by_link = true;
    }
    with_opener(s, |o, t, key, ask| o.open(t, open, Some(key), ask));
}

// ── poll ──

/// Starts the stores' thread (once) and opens the store for the person and workspace on screen.
fn ensure_open(s: &mut AppState) {
    let Some(user) = s.user_id().map(str::to_string) else {
        return;
    };
    let fresh = slot_ref(s).is_some_and(|slot| slot.opened_for.as_deref() != Some(user.as_str()));
    if fresh {
        let ws = slot_ref(s)
            .map(|x| x.workspace_id.clone())
            .unwrap_or_default();
        let remembered = s.tasks.files.remembered(&user, &ws);
        if let Some(slot) = slot_of(&mut s.signed) {
            slot.start_for(&user, remembered);
        }
        let order = project_order(s.synced.value(), &ws);
        let snoozed = snoozes_of(s.synced.value(), &ws);
        reply(s, Reply::ProjectOrder(order));
        reply(s, Reply::Snoozed(snoozed));
        drain_ui(s);
    }
    let needs_feed = slot_ref(s).is_some_and(|slot| slot.feed.is_none());
    let token = s.signed.as_ref().and_then(|x| x.token.clone());
    let (Some(token), true) = (token, needs_feed) else {
        return;
    };
    let Some(conn) = s.conn() else { return };
    let (client, live) = (
        conn.client.clone(),
        LiveConfig {
            url: conn.url.clone(),
            publishable_key: conn.key.clone(),
            access_token: Some(token),
        },
    );
    if s.tasks.engine.is_none() {
        let outboxes = LiveOutboxes::default();
        if let Some(dir) = &s.tasks.data_dir {
            let data = TasksData::with_live(DeviceCopies::open(dir.clone()), outboxes.clone());
            s.data.register(Arc::new(data));
        }
        let wake = s.io.waker();
        let (engine, msgs) =
            TasksEngine::start_in(outboxes, s.tasks.data_dir.clone(), Arc::new(wake));
        s.tasks.engine = Some(engine);
        s.tasks.msgs = Some(msgs);
        // The minute turns without anything else waking the window: wake just after each turn
        // (`poll`'s minute check moves the clock), read off the wall clock each time so the
        // wakes never drift.
        let wake = s.io.waker();
        s.io.detach(async move {
            loop {
                let into = jiff::Timestamp::now().as_millisecond().rem_euclid(60_000);
                let wait = (60_000 - into) as u64 + MINUTE_SLACK_MS;
                tokio::time::sleep(std::time::Duration::from_millis(wait)).await;
                wake();
            }
        });
    }
    let Some(engine) = s.tasks.engine.clone() else {
        return;
    };
    if let Some(slot) = slot_of(&mut s.signed) {
        slot.feed = Some(engine.open(&user, &slot.workspace_id, client, live));
    }
}

/// The store's new snapshot, its sync state for the top bar, and what waits on it.
fn take_snapshot(s: &mut AppState) -> bool {
    // A parity loading scene keeps the first, empty snapshot.
    if crate::parity::holds() {
        return false;
    }
    let snap = slot_of(&mut s.signed).and_then(|slot| {
        let feed = slot.feed.as_mut()?;
        feed.has_changed()
            .ok()?
            .then(|| feed.borrow_and_update().clone())
    });
    let Some(snap) = snap else { return false };
    s.sync = s
        .sync
        .next(snap.offline, snap.pending, snap.sync_error.clone(), s.now);
    let tasks = snap.tasks.len();
    s.tasks().set_snapshot(snap);
    let rows = s.tasks().list.order().len();
    crate::perf::first_rows(rows, tasks);
    with_opener(s, |o, t, key, ask| o.evaluate(t, Some(key), ask));
    check_welcome(s);
    true
}

/// Tasks' first visit (AO-10, `use-first-visit.ts`, `use-tasks-welcome.ts`): only once Tasks was
/// opened on purpose (its tab or ⌘ number), decided once the person's prefs and the server's tasks
/// are in. Shown or skipped, it is stamped seen; shown, the role answered in onboarding (O3) opens
/// its first view, unless Tasks arrived on a link. Returns whether the modal opened.
fn check_welcome(s: &mut AppState) -> bool {
    use moduo_tasks_core::onboarding::{first_view_for, FirstVisitDecision};
    let Some(chrome) = s.signed.as_mut().and_then(|g| g.gate.chrome_mut()) else {
        return false;
    };
    let Some(intent) = chrome.visit_intent else {
        return false;
    };
    // It lapses once another tab shows first; a module with no first visit here spends it.
    if chrome.active != Some(intent) || intent != "tasks" {
        chrome.visit_intent = None;
        return false;
    }
    let (Some(user), Some(slot)) = (s.user_id(), slot_ref(s)) else {
        return false;
    };
    let value = s.synced.value();
    let decision = first_visit(value, s.synced.ready(), &slot.ui.ctx.snapshot, user);
    if decision == FirstVisitDecision::Wait {
        return false;
    }
    let first_view = (decision == FirstVisitDecision::Show && !slot.arrived_by_link)
        .then(|| tasks_role(value))
        .flatten()
        .map(|role| first_view_for(Some(role), &slot.ui.inputs.bucket_ids));
    if let Some(chrome) = s.signed.as_mut().and_then(|g| g.gate.chrome_mut()) {
        chrome.visit_intent = None;
    }
    if stamps_seen(decision) {
        let at = now_iso();
        update_prefs(s, |v| mark_tasks_visit_seen(v, &at));
    }
    if decision != FirstVisitDecision::Show {
        return false;
    }
    let Some(slot) = slot_of(&mut s.signed) else {
        return false;
    };
    let t = &mut slot.ui;
    if let Some(view) = first_view {
        t.page.close();
        t.pick(&view.selection);
        if view.board {
            t.list.set_layout(
                moduo_tasks_core::display::TaskLayout::Board,
                &t.ctx,
                &mut t.out,
            );
        }
    }
    t.out.request(UiRequest::OpenDialog(
        moduo_tasks_ui::dialogs::OpenDialog::Welcome,
    ));
    drain_ui(s);
    true
}

/// A store's toast: a refusal, a command's words, or one with Undo (or its own action).
pub fn toast(s: &mut AppState, ev: StoreEvent) {
    let engine = s.tasks.engine.clone();
    match ev {
        StoreEvent::Refused { title, why } => {
            s.toasts
                .show(Toast::new(title).description(why).kind(ToastKind::Error));
        }
        StoreEvent::Toast {
            title,
            description,
            error,
        } => {
            let mut t = Toast::new(title);
            if let Some(d) = description {
                t = t.description(d);
            }
            if error {
                t = t.kind(ToastKind::Error);
            }
            s.toasts.show(t);
        }
        StoreEvent::Undo { id, label } => {
            s.toasts.undo(label, move |_: &mut AppState| {
                if let Some(e) = &engine {
                    e.undo(id);
                }
            });
        }
        StoreEvent::Action { id, label, action } => {
            s.toasts
                .show(Toast::new(label).action(action, move |_: &mut AppState| {
                    if let Some(e) = &engine {
                        e.undo(id);
                    }
                }));
        }
    }
}

/// What the stores' thread said.
fn take_msgs(s: &mut AppState) -> bool {
    let msgs: Vec<TasksMsg> = match &s.tasks.msgs {
        Some(rx) => rx.try_iter().collect(),
        None => Vec::new(),
    };
    // Changed only when a message was used: one for someone signed out since redraws nothing.
    // (The minute is `poll`'s own check, not a message.)
    let mut changed = false;
    let user = s.user_id().map(str::to_string);
    let ws = slot_ref(s).map(|x| x.workspace_id.clone());
    // Every message names its person and workspace: one for someone signed out since is dropped.
    let here = |u: &str, w: &str| ws.as_deref() == Some(w) && user.as_deref() == Some(u);
    for msg in msgs {
        changed |= match msg {
            TasksMsg::Event {
                user: u,
                workspace,
                ev,
            } if here(&u, &workspace) => {
                toast(s, ev);
                true
            }
            TasksMsg::Reply {
                user: u,
                workspace,
                reply: r,
            } if here(&u, &workspace) => {
                reply(s, r);
                true
            }
            TasksMsg::Pick {
                user: u,
                workspace,
                place,
            } if here(&u, &workspace) => {
                s.tasks().pick(&place);
                true
            }
            TasksMsg::Handle {
                user: u,
                workspace,
                handle,
                answer,
            } if here(&u, &workspace) => {
                with_opener(s, |o, t, key, ask| {
                    o.handle_answer(t, &handle, answer, Some(key), ask)
                });
                true
            }
            TasksMsg::Deleted {
                user: u,
                workspace,
                id,
            } if here(&u, &workspace) => match slot_of(&mut s.signed) {
                Some(slot) => {
                    slot.opener.deleted(&id);
                    true
                }
                None => false,
            },
            TasksMsg::RetryLink { user: u, workspace } if here(&u, &workspace) => {
                with_opener(s, |o, t, key, ask| o.retry(t, Some(key), ask));
                true
            }
            TasksMsg::People {
                user: u,
                workspace,
                rows,
            } if here(&u, &workspace) => {
                let email = s.chrome_ref().and_then(|c| c.person.email.clone());
                let people = crate::tasks::people::people_of(&rows, &u, email.as_deref());
                let first = slot_of(&mut s.signed).is_some_and(|slot| {
                    let first = !slot.people_read;
                    slot.people_read = true;
                    first
                });
                s.tasks().set_people(people) | first
            }
            _ => false,
        };
    }
    changed
}

/// The clipboard and the file panels the views asked for.
fn run_os(s: &mut AppState, tx: &mut Tx) {
    for ask in std::mem::take(&mut s.tasks.os) {
        match ask {
            Os::Copy(text) => tx.copy(text),
            Os::SaveCsv { file_name, csv } => {
                let opts = FileDialogOptions {
                    title: "Export view as CSV".into(),
                    file_name: Some(file_name),
                    filters: vec![("CSV".into(), vec!["csv".into()])],
                    ..FileDialogOptions::default()
                };
                tx.save_file(opts, move |s: &mut AppState, answer, _| {
                    if let Ok(Some(path)) = answer {
                        if let Err(e) = std::fs::write(&path, csv_bytes(&csv)) {
                            s.toasts.show(
                                Toast::new("The CSV wasn't saved")
                                    .description(e.to_string())
                                    .kind(ToastKind::Error),
                            );
                        }
                    }
                });
            }
            Os::PickImport => {
                let opts = FileDialogOptions {
                    title: "Import tasks".into(),
                    filters: vec![("CSV or JSON".into(), vec!["csv".into(), "json".into()])],
                    ..FileDialogOptions::default()
                };
                tx.open_file(opts, |s: &mut AppState, answer, _| {
                    let Ok(Some(path)) = answer else { return };
                    let Some(ws) = slot_ref(s).map(|x| x.workspace_id.clone()) else {
                        return;
                    };
                    let zone = import_zone(&s.tasks().ctx);
                    let read = async move {
                        let r = match read_picked(&path) {
                            PickedFile::Text { name, text } => {
                                let plan = parse_import(&name, &text, &zone);
                                Reply::ImportFile { name, plan }
                            }
                            PickedFile::TooBig(n) => Reply::ImportFile {
                                name: String::new(),
                                plan: Err(format!("The file is too big ({n} bytes).")),
                            },
                            PickedFile::Unreadable(e) => Reply::ImportFile {
                                name: String::new(),
                                plan: Err(format!("The file couldn't be read: {e}")),
                            },
                        };
                        (ws, r)
                    };
                    let inbox = &s.tasks.answers;
                    s.io.send_to(inbox, read, |x| x);
                });
            }
        }
    }
}

/// `window::poll`'s Tasks part: true when something changed.
pub fn poll(s: &mut AppState, tx: &mut Tx) -> bool {
    if slot_ref(s).is_none() {
        return false;
    }
    ensure_open(s);
    let mut changed = take_snapshot(s);
    changed |= take_msgs(s);
    let ws = slot_ref(s).map(|x| x.workspace_id.clone());
    for (w, r) in s.tasks.answers.drain() {
        if Some(&w) == ws.as_ref() {
            reply(s, r);
            changed = true;
        }
    }
    let minute = jiff::Timestamp::now().as_second() / 60;
    if minute != s.tasks.minute {
        s.tasks.minute = minute;
        changed |= s.tasks().set_clock(clock());
    }
    drain_ui(s);
    // A tab press or ⌘ number since the last frame: Tasks' first visit may open now.
    changed |= check_welcome(s);
    if let Some(key) = s.tasks().take_focus() {
        tx.focus(key, false);
    }
    run_os(s, tx);
    changed
}

/// The synced prefs changed (another device, the first read, a push settling): the order and the
/// snoozes again, each only when it differs from what the views hold (a reply writes their state,
/// so the rail or the List would draw again for nothing).
pub fn prefs_changed(s: &mut AppState) {
    let Some(ws) = slot_ref(s).map(|x| x.workspace_id.clone()) else {
        return;
    };
    let order = project_order(s.synced.value(), &ws);
    let snoozed = snoozes_of(s.synced.value(), &ws);
    let t = s.tasks();
    let new_order = t.rail.order != order;
    let new_snoozed = t.list.snoozed() != snoozed.as_slice();
    if new_order {
        reply(s, Reply::ProjectOrder(order));
    }
    if new_snoozed {
        reply(s, Reply::Snoozed(snoozed));
    }
    check_welcome(s);
    drain_ui(s);
}

/// A bottom-bar tool, ⌘K or ⌘N: the Tasks search, quick add, or a capture into the Inbox.
pub fn bar(s: &mut AppState, action: BarAction, tx: Option<&mut Tx>) -> bool {
    if slot_ref(s).is_none() {
        return false;
    }
    let t = s.tasks();
    match action {
        BarAction::Search => {
            t.key(Key::FocusSearch);
        }
        BarAction::Create => {
            t.key(Key::NewTask);
        }
        BarAction::Compose => {
            t.pick("inbox");
            t.flush();
            t.key(Key::NewTask);
        }
    }
    drain_ui(s);
    if let (Some(tx), Some(key)) = (tx, s.tasks().take_focus()) {
        tx.focus(key, false);
    }
    true
}

/// Live's Focus card: a place in Tasks (Open in Focus).
pub fn open_place(s: &mut AppState, place: &str) {
    if slot_ref(s).is_none() {
        return;
    }
    let t = s.tasks();
    t.pick(place);
    t.flush();
    drain_ui(s);
}

/// "Not up to date" was pressed: the open store reads the server now.
pub fn retry_sync(s: &AppState) {
    if let (Some(e), Some((user, ws, _))) = (s.tasks.engine.as_ref(), who(s)) {
        e.sync_now(&user, &ws);
    }
}
