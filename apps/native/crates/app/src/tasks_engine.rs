//! The running Tasks stores (NT-14): one per person and workspace, made with `Store::shared` and
//! held for the session, with their live channels (`pump_live`), the auth refresh's new token
//! (`token_refreshed`), and `network_changed` on wake.
//!
//! The traps this file exists for:
//!   - **A Client call on the GPUI executor panics** (NT-8), and the store is not `Send` (`Rc`,
//!     `RefCell`). So every store lives on one thread of its own, on a current-thread tokio runtime
//!     with a `LocalSet`: its reads, writes and Realtime all run where tokio is. GPUI only sees
//!     snapshots (a watch channel) and events (refusals); it sends commands.
//!   - **Sign-out disposes without persisting**, and the waiting entries a running store holds
//!     must reach the wipe first: every store publishes its waiting entries and handled ids into
//!     `LiveOutboxes` on every change, stops publishing once disposed, and the entry is dropped
//!     only after the wipe (`TasksData::with_live` reads it).
//!   - **Offline retries are the caller's timer**: the store says how long (`retry_in_ms`), this
//!     loop waits and calls `sync_now`. The status's retry click asks the same.
//!   - **A machine that slept** has a socket that looks open: wall time jumping past monotonic time
//!     is read as a wake, and each socket is checked at once (`network_changed`).

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use jiff::tz::TimeZone;
use moduo_supabase::Client;
use moduo_sync_kernel::landing::now_ms;
use moduo_sync_kernel::registry::{DisposeOpts, Hold, RegisteredStore};
use moduo_tasks_store::device_copy::DeviceCopies;
use moduo_tasks_store::live::{pump_live, token_refreshed, TasksLive};
use moduo_tasks_store::store::{Snapshot, Store, StoreOptions, Timing};
use moduo_ui::gpui::{App, Global};
use tokio::sync::{mpsc, oneshot, watch, Notify};
use tokio::task::{spawn_local, JoinHandle, LocalSet};

use crate::tasks_data::LiveOutboxes;

/// Where Realtime is and who joins it.
#[derive(Clone)]
pub struct LiveConfig {
    pub url: String,
    pub publishable_key: String,
    pub access_token: Option<String>,
}

/// What a store tells the app.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum StoreEvent {
    /// A queued write the server refused: a toast, in the server's words.
    Refused { title: String, why: String },
    /// A command's toast (NT-17).
    Toast {
        title: String,
        description: Option<String>,
        error: bool,
    },
    /// "Task deleted · Undo": pressing it sends `id` back (`TasksEngine::undo`).
    Undo { id: u64, label: String },
    /// A toast with its own action ("Restore the reminder? · Restore"), run like an Undo.
    Action {
        id: u64,
        label: String,
        action: String,
    },
}

enum Cmd {
    Open {
        user: String,
        workspace: String,
        client: Client,
        live: LiveConfig,
        feed: watch::Sender<Arc<Snapshot>>,
    },
    SyncNow {
        user: String,
        workspace: String,
    },
    Token(String),
    Wake,
    SignOut {
        user: String,
        done: oneshot::Sender<()>,
    },
    Act {
        user: String,
        workspace: String,
        can_edit: bool,
        intent: moduo_tasks_ui::list::ListIntent,
    },
    Bulk {
        user: String,
        workspace: String,
        can_edit: bool,
        intent: moduo_tasks_ui::list::BulkIntent,
    },
    Drop {
        user: String,
        workspace: String,
        can_edit: bool,
        write: Box<moduo_tasks_core::write_plan::BulkWrite>,
    },
    RailDrop {
        user: String,
        workspace: String,
        can_edit: bool,
        action: moduo_tasks_core::drops::RailDropAction,
    },
    DropMany {
        user: String,
        workspace: String,
        can_edit: bool,
        writes: Vec<moduo_tasks_core::write_plan::BulkWrite>,
        label: String,
    },
    Rail {
        user: String,
        workspace: String,
        can_edit: bool,
        intent: moduo_tasks_ui::rail_view::RailIntent,
    },
    Structure {
        user: String,
        workspace: String,
        can_edit: bool,
        cmd: Box<crate::tasks_ops::StructureCmd>,
    },
    Undo(u64),
    Run {
        user: String,
        workspace: String,
        can_edit: bool,
        job: Job,
    },
    Search {
        user: String,
        workspace: String,
        query: String,
        reply: oneshot::Sender<Option<Vec<String>>>,
    },
    Edit {
        user: String,
        workspace: String,
        can_edit: bool,
        edit: Box<moduo_tasks_ui::edit::TaskEdit>,
    },
}

/// A command the caller builds (the places, NT-54), run on the stores' thread with its commands.
pub type Job = Box<
    dyn FnOnce(crate::tasks_ops::Commands) -> futures::future::LocalBoxFuture<'static, ()> + Send,
>;

/// The handle the app holds (a global): commands go to the stores' thread.
#[derive(Clone)]
pub struct TasksEngine {
    tx: mpsc::UnboundedSender<Cmd>,
    live: LiveOutboxes,
}

impl Global for TasksEngine {}

impl TasksEngine {
    /// Starts the stores' thread. Refusals arrive on the returned receiver.
    pub fn start(live: LiveOutboxes) -> (Self, mpsc::UnboundedReceiver<StoreEvent>) {
        Self::start_in(live, moduo_config::identity::current_data_dir())
    }

    /// As `start`, with the device copies under `data_dir` (tests pass a temporary folder;
    /// `None` keeps no copy).
    pub fn start_in(
        live: LiveOutboxes,
        data_dir: Option<PathBuf>,
    ) -> (Self, mpsc::UnboundedReceiver<StoreEvent>) {
        let (tx, rx) = mpsc::unbounded_channel();
        let (events, events_rx) = mpsc::unbounded_channel();
        let outboxes = live.clone();
        let spawned = std::thread::Builder::new()
            .name("moduo-tasks".into())
            .spawn(move || {
                let runtime = tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build();
                match runtime {
                    Ok(rt) => LocalSet::new().block_on(&rt, serve(rx, events, outboxes, data_dir)),
                    Err(e) => tracing::error!("the Tasks runtime didn't start: {e}"),
                }
            });
        if let Err(e) = spawned {
            tracing::error!("the Tasks thread didn't start: {e}");
        }
        (Self { tx, live }, events_rx)
    }

    /// The store for this person and workspace (started on first open); its snapshots.
    pub fn open(
        &self,
        user: &str,
        workspace: &str,
        client: Client,
        live: LiveConfig,
    ) -> watch::Receiver<Arc<Snapshot>> {
        let (feed, rx) = watch::channel(Arc::new(Snapshot::default()));
        let _ = self.tx.send(Cmd::Open {
            user: user.into(),
            workspace: workspace.into(),
            client,
            live,
            feed,
        });
        rx
    }

    /// A List write for this person and workspace's store (NT-17).
    pub fn act(
        &self,
        user: &str,
        workspace: &str,
        can_edit: bool,
        intent: moduo_tasks_ui::list::ListIntent,
    ) {
        let _ = self.tx.send(Cmd::Act {
            user: user.into(),
            workspace: workspace.into(),
            can_edit,
            intent,
        });
    }

    /// A write on the List's whole selection (NT-31): one change, one Undo.
    pub fn bulk(
        &self,
        user: &str,
        workspace: &str,
        can_edit: bool,
        intent: moduo_tasks_ui::list::BulkIntent,
    ) {
        let _ = self.tx.send(Cmd::Bulk {
            user: user.into(),
            workspace: workspace.into(),
            can_edit,
            intent,
        });
    }

    /// A List drop (NT-32): one write with one Undo.
    pub fn drop_task(
        &self,
        user: &str,
        workspace: &str,
        can_edit: bool,
        write: moduo_tasks_core::write_plan::BulkWrite,
    ) {
        let _ = self.tx.send(Cmd::Drop {
            user: user.into(),
            workspace: workspace.into(),
            can_edit,
            write: Box::new(write),
        });
    }

    /// A drop on a rail row (NT-33).
    pub fn rail_drop(
        &self,
        user: &str,
        workspace: &str,
        can_edit: bool,
        action: moduo_tasks_core::drops::RailDropAction,
    ) {
        let _ = self.tx.send(Cmd::RailDrop {
            user: user.into(),
            workspace: workspace.into(),
            can_edit,
            action,
        });
    }

    /// A selection dropped as one change (NT-33).
    pub fn drop_many(
        &self,
        user: &str,
        workspace: &str,
        can_edit: bool,
        writes: Vec<moduo_tasks_core::write_plan::BulkWrite>,
        label: String,
    ) {
        let _ = self.tx.send(Cmd::DropMany {
            user: user.into(),
            workspace: workspace.into(),
            can_edit,
            writes,
            label,
        });
    }

    /// A project edit from the rail (NT-34).
    pub fn rail_intent(
        &self,
        user: &str,
        workspace: &str,
        can_edit: bool,
        intent: moduo_tasks_ui::rail_view::RailIntent,
    ) {
        let _ = self.tx.send(Cmd::Rail {
            user: user.into(),
            workspace: workspace.into(),
            can_edit,
            intent,
        });
    }

    /// A project panel, statuses or triage edit (NT-35).
    pub fn structure(
        &self,
        user: &str,
        workspace: &str,
        can_edit: bool,
        cmd: crate::tasks_ops::StructureCmd,
    ) {
        let _ = self.tx.send(Cmd::Structure {
            user: user.into(),
            workspace: workspace.into(),
            can_edit,
            cmd: Box::new(cmd),
        });
    }

    /// A property edit from the List or the detail pane (NT-21).
    pub fn edit(
        &self,
        user: &str,
        workspace: &str,
        can_edit: bool,
        edit: moduo_tasks_ui::edit::TaskEdit,
    ) {
        let _ = self.tx.send(Cmd::Edit {
            user: user.into(),
            workspace: workspace.into(),
            can_edit,
            edit: Box::new(edit),
        });
    }

    /// A server search for this person and workspace (`tasks_search`); None offline or covered.
    pub fn search(
        &self,
        user: &str,
        workspace: &str,
        query: &str,
    ) -> oneshot::Receiver<Option<Vec<String>>> {
        let (reply, rx) = oneshot::channel();
        let _ = self.tx.send(Cmd::Search {
            user: user.into(),
            workspace: workspace.into(),
            query: query.into(),
            reply,
        });
        rx
    }

    /// A caller's command on this person and workspace's store (NT-54).
    pub fn run(&self, user: &str, workspace: &str, can_edit: bool, job: Job) {
        let (user, workspace) = (user.into(), workspace.into());
        let _ = self.tx.send(Cmd::Run {
            user,
            workspace,
            can_edit,
            job,
        });
    }

    /// The Undo of an offered toast, once.
    pub fn undo(&self, id: u64) {
        let _ = self.tx.send(Cmd::Undo(id));
    }

    /// Read the server now (the status's retry click).
    pub fn sync_now(&self, user: &str, workspace: &str) {
        let _ = self.tx.send(Cmd::SyncNow {
            user: user.into(),
            workspace: workspace.into(),
        });
    }

    /// The auth refresh's new access token, for every open channel and later join.
    pub fn token_refreshed(&self, token: &str) {
        let _ = self.tx.send(Cmd::Token(token.into()));
    }

    /// The network changed or the machine woke.
    pub fn network_changed(&self) {
        let _ = self.tx.send(Cmd::Wake);
    }

    /// Sign-out: this person's stores are disposed without persisting. Resolves once they are;
    /// their published outboxes stay for the wipe (`forget_outboxes` after it).
    pub fn sign_out(&self, user: &str) -> oneshot::Receiver<()> {
        let (done, rx) = oneshot::channel();
        let _ = self.tx.send(Cmd::SignOut {
            user: user.into(),
            done,
        });
        rx
    }

    /// The wipe is done: drop what this person's stores published.
    pub fn forget_outboxes(&self, user: &str) {
        self.live.stopped_user(user);
    }
}

/// The engine, when the app runs one (never in tests).
pub fn engine(cx: &App) -> Option<TasksEngine> {
    cx.try_global::<TasksEngine>().cloned()
}

struct Running {
    commands: crate::tasks_ops::Commands,
    store: Rc<Store<Client>>,
    wake: Rc<Notify>,
    tasks: Vec<JoinHandle<()>>,
    _hold: Hold,
}

#[derive(Default)]
struct Engine {
    stores: HashMap<(String, String), Running>,
    sockets: HashMap<String, moduo_realtime::Client>,
    data_dir: Option<PathBuf>,
    undos: Rc<crate::tasks_ops::Undos>,
}

async fn serve(
    mut rx: mpsc::UnboundedReceiver<Cmd>,
    events: mpsc::UnboundedSender<StoreEvent>,
    live: LiveOutboxes,
    data_dir: Option<PathBuf>,
) {
    let engine = Rc::new(RefCell::new(Engine {
        data_dir,
        ..Engine::default()
    }));
    let (wake_tx, mut wake_rx) = mpsc::unbounded_channel::<()>();
    let _watch = spawn_local(watch_for_wake(wake_tx));
    loop {
        let cmd = tokio::select! {
            cmd = rx.recv() => match cmd { Some(c) => c, None => break },
            Some(()) = wake_rx.recv() => Cmd::Wake,
        };
        match cmd {
            Cmd::Open {
                user,
                workspace,
                client,
                live: config,
                feed,
            } => open(
                &engine, &events, &live, user, workspace, client, config, feed,
            ),
            Cmd::SyncNow { user, workspace } => {
                if let Some(r) = engine.borrow().stores.get(&(user, workspace)) {
                    let (store, wake) = (r.store.clone(), r.wake.clone());
                    spawn_local(async move {
                        store.sync_now().await;
                        wake.notify_one();
                    });
                }
            }
            Cmd::Act {
                user,
                workspace,
                can_edit,
                intent,
            } => {
                if let Some(r) = engine.borrow().stores.get(&(user, workspace)) {
                    let commands = r.commands.clone();
                    commands.set_can_edit(can_edit);
                    let task = match &intent {
                        moduo_tasks_ui::list::ListIntent::ToggleDone(id) => r
                            .store
                            .snapshot()
                            .tasks
                            .iter()
                            .find(|t| &t.id == id)
                            .cloned(),
                        _ => None,
                    };
                    spawn_local(
                        async move { crate::tasks_ops::run(&commands, task, intent).await },
                    );
                }
            }
            Cmd::Bulk {
                user,
                workspace,
                can_edit,
                intent,
            } => {
                if let Some(r) = engine.borrow().stores.get(&(user, workspace)) {
                    let commands = r.commands.clone();
                    commands.set_can_edit(can_edit);
                    let snap = r.store.snapshot();
                    spawn_local(async move {
                        crate::tasks_ops::run_bulk(&commands, &snap, intent).await
                    });
                }
            }
            Cmd::RailDrop {
                user,
                workspace,
                can_edit,
                action,
            } => {
                if let Some(r) = engine.borrow().stores.get(&(user, workspace)) {
                    let commands = r.commands.clone();
                    commands.set_can_edit(can_edit);
                    let snap = r.store.snapshot();
                    spawn_local(async move {
                        crate::tasks_ops::run_rail_drop(&commands, &snap, action).await
                    });
                }
            }
            Cmd::DropMany {
                user,
                workspace,
                can_edit,
                writes,
                label,
            } => {
                if let Some(r) = engine.borrow().stores.get(&(user, workspace)) {
                    let commands = r.commands.clone();
                    commands.set_can_edit(can_edit);
                    spawn_local(async move {
                        let opts =
                            moduo_tasks_commands::BulkWriteOptions::new(move |_, _| label.clone());
                        commands.bulk_write(&writes, opts).await;
                    });
                }
            }
            Cmd::Drop {
                user,
                workspace,
                can_edit,
                write,
            } => {
                if let Some(r) = engine.borrow().stores.get(&(user, workspace)) {
                    let commands = r.commands.clone();
                    commands.set_can_edit(can_edit);
                    let snap = r.store.snapshot();
                    spawn_local(async move {
                        crate::tasks_ops::run_drop(&commands, &snap, *write).await
                    });
                }
            }
            Cmd::Rail {
                user,
                workspace,
                can_edit,
                intent,
            } => {
                if let Some(r) = engine.borrow().stores.get(&(user, workspace)) {
                    let commands = r.commands.clone();
                    commands.set_can_edit(can_edit);
                    spawn_local(async move { crate::tasks_ops::run_rail(&commands, intent).await });
                }
            }
            Cmd::Structure {
                user,
                workspace,
                can_edit,
                cmd,
            } => {
                if let Some(r) = engine.borrow().stores.get(&(user, workspace)) {
                    let commands = r.commands.clone();
                    commands.set_can_edit(can_edit);
                    spawn_local(
                        async move { crate::tasks_ops::run_structure(&commands, *cmd).await },
                    );
                }
            }
            Cmd::Edit {
                user,
                workspace,
                can_edit,
                edit,
            } => {
                if let Some(r) = engine.borrow().stores.get(&(user, workspace)) {
                    let commands = r.commands.clone();
                    commands.set_can_edit(can_edit);
                    let edit = *edit;
                    // A capture lands in the place's project, or the Inbox for a place that spans projects.
                    let edit = match edit {
                        moduo_tasks_ui::edit::TaskEdit::Create {
                            title,
                            place,
                            queue,
                        } => {
                            let snap = r.store.snapshot();
                            let bucket = snap
                                .buckets
                                .iter()
                                .find(|b| b.id == place)
                                .or_else(|| {
                                    snap.buckets
                                        .iter()
                                        .find(|b| b.is_system && b.owner_id == snap.user_id)
                                })
                                .or_else(|| snap.buckets.iter().find(|b| b.is_system))
                                .map(|b| b.id.clone());
                            let Some(bucket) = bucket else { continue };
                            spawn_local(async move {
                                let fields = moduo_tasks_commands::NewTaskInput {
                                    bucket_id: bucket,
                                    title,
                                    parent_id: None,
                                };
                                crate::tasks_ops::create_captured(&commands, fields, queue, &place)
                                    .await;
                            });
                            continue;
                        }
                        moduo_tasks_ui::edit::TaskEdit::CreateParsed {
                            title,
                            place,
                            queue,
                            due_day,
                            scheduled_at,
                            recurrence,
                        } => {
                            let snap = r.store.snapshot();
                            let bucket = snap
                                .buckets
                                .iter()
                                .find(|b| b.id == place)
                                .or_else(|| {
                                    snap.buckets
                                        .iter()
                                        .find(|b| b.is_system && b.owner_id == snap.user_id)
                                })
                                .or_else(|| snap.buckets.iter().find(|b| b.is_system))
                                .map(|b| b.id.clone());
                            let Some(bucket) = bucket else { continue };
                            spawn_local(async move {
                                let fields = moduo_tasks_commands::NewTaskInput {
                                    bucket_id: bucket,
                                    title,
                                    parent_id: None,
                                };
                                let saved = crate::tasks_ops::create_captured(
                                    &commands, fields, queue, &place,
                                )
                                .await;
                                // The words' dates and repeat follow the create.
                                if let Some(t) = saved {
                                    let tz = jiff::tz::TimeZone::system();
                                    let change = moduo_tasks_core::change::TaskChange {
                                        due_date: due_day.as_ref().map(|d| {
                                            moduo_contracts::task_rows::due_on_to_local_instant(
                                                Some(d),
                                                &tz,
                                            )
                                        }),
                                        due_on: due_day.map(Some),
                                        scheduled_at: scheduled_at.map(Some),
                                        recurrence: recurrence.map(Some),
                                        ..Default::default()
                                    };
                                    if change != moduo_tasks_core::change::TaskChange::default() {
                                        commands.patch_task(&t.id, &change).await;
                                    }
                                }
                            });
                            continue;
                        }
                        // Quick add: the task, then what its pills set, its tags and subtasks.
                        full @ moduo_tasks_ui::edit::TaskEdit::CreateFull { .. } => {
                            let snap = r.store.snapshot();
                            spawn_local(async move {
                                crate::tasks_ops::create_full(&commands, &snap, full).await
                            });
                            continue;
                        }
                        other => other,
                    };
                    spawn_local(async move { crate::tasks_ops::run_edit(&commands, edit).await });
                }
            }
            Cmd::Search {
                user,
                workspace,
                query,
                reply,
            } => match engine.borrow().stores.get(&(user, workspace)) {
                Some(r) => {
                    let store = r.store.clone();
                    spawn_local(async move {
                        let _ = reply.send(store.search_tasks(&query).await);
                    });
                }
                None => {
                    let _ = reply.send(None);
                }
            },
            Cmd::Run {
                user,
                workspace,
                can_edit,
                job,
            } => {
                if let Some(r) = engine.borrow().stores.get(&(user, workspace)) {
                    r.commands.set_can_edit(can_edit);
                    spawn_local(job(r.commands.clone()));
                }
            }
            Cmd::Undo(id) => {
                let undo = engine.borrow().undos.take(id);
                if let Some(undo) = undo {
                    spawn_local(undo());
                }
            }
            Cmd::Token(token) => {
                for socket in engine.borrow().sockets.values() {
                    token_refreshed(socket, &token);
                }
            }
            Cmd::Wake => {
                let e = engine.borrow();
                for socket in e.sockets.values() {
                    socket.network_changed();
                }
                for r in e.stores.values() {
                    r.wake.notify_one();
                }
            }
            Cmd::SignOut { user, done } => {
                let mut e = engine.borrow_mut();
                let keys: Vec<_> = e.stores.keys().filter(|k| k.0 == user).cloned().collect();
                for key in keys {
                    if let Some(r) = e.stores.remove(&key) {
                        r.store.dispose(DisposeOpts {
                            persist: false,
                            erase: false,
                        });
                        for t in r.tasks {
                            t.abort();
                        }
                    }
                }
                e.sockets.remove(&user);
                // An Undo offered before sign-out would write through the ended session.
                e.undos.clear();
                let _ = done.send(());
            }
        }
    }
}

/// Wall time running ahead of monotonic time: the machine slept.
async fn watch_for_wake(tx: mpsc::UnboundedSender<()>) {
    const TICK: Duration = Duration::from_secs(5);
    let (mut mono, mut wall) = (Instant::now(), SystemTime::now());
    loop {
        tokio::time::sleep(TICK).await;
        let (m, w) = (Instant::now(), SystemTime::now());
        let slept = w
            .duration_since(wall)
            .unwrap_or_default()
            .saturating_sub(m.duration_since(mono));
        if slept > Duration::from_secs(10) && tx.send(()).is_err() {
            return;
        }
        (mono, wall) = (m, w);
    }
}

fn publish(live: &LiveOutboxes, store: &Store<Client>, user: &str, workspace: &str) {
    // A disposed store holds nothing: publishing that would hide what waits from the wipe.
    if store.is_disposed() {
        return;
    }
    live.publish(
        user,
        workspace,
        store.waiting_entries(),
        store.handled_ids(),
    );
}

#[allow(clippy::too_many_arguments)]
fn open(
    engine: &Rc<RefCell<Engine>>,
    events: &mpsc::UnboundedSender<StoreEvent>,
    live: &LiveOutboxes,
    user: String,
    workspace: String,
    client: Client,
    config: LiveConfig,
    feed: watch::Sender<Arc<Snapshot>>,
) {
    let key = (user.clone(), workspace.clone());
    let mut e = engine.borrow_mut();
    if let Some(r) = e.stores.get_mut(&key) {
        let (store, wake) = (r.store.clone(), r.wake.clone());
        // A reopen replaces its feed: the forwards whose app side went away have ended.
        r.tasks.retain(|t| !t.is_finished());
        r.tasks
            .push(spawn_local(forward(store, feed, live.clone())));
        wake.notify_one();
        return;
    }
    let socket = e
        .sockets
        .entry(user.clone())
        .or_insert_with(|| {
            moduo_realtime::Client::connect(
                moduo_realtime::Config::new(&config.url, &config.publishable_key),
                config.access_token.clone(),
            )
        })
        .clone();
    let server = Rc::new(moduo_tasks_commands::ClientServer {
        client: client.clone(),
        user_id: user.clone(),
        tz: TimeZone::system(),
    });
    let store = Store::shared(
        client,
        &user,
        &workspace,
        StoreOptions {
            copies: e.data_dir.clone().map(|d| Rc::new(DeviceCopies::open(d))),
            timing: Timing::default(),
            tz: TimeZone::system(),
            clock: None,
        },
    );
    let hold = store.acquire();
    let commands = moduo_tasks_commands::TaskCommands::new(moduo_tasks_commands::CommandContext {
        store: store.clone(),
        server,
        user_id: user.clone(),
        workspace_id: workspace.clone(),
        can_edit: true,
        notifier: Rc::new(crate::tasks_ops::EngineNotifier {
            events: events.clone(),
            undos: e.undos.clone(),
        }),
        tz: TimeZone::system(),
    });
    commands.set_device_id(&crate::tasks_time::device_id(e.data_dir.as_deref()));
    if let Some(dir) = &e.data_dir {
        commands.keep_timer_at(dir.join(crate::tasks_time::TIMER_BOOK_FILE));
    }
    let wake = Rc::new(Notify::new());
    let mut channels = TasksLive::open(&socket, &workspace, &user);
    let pump = {
        let (store, wake) = (store.clone(), wake.clone());
        spawn_local(async move {
            pump_live(&store, &mut channels).await;
            wake.notify_one();
        })
    };
    let driver = spawn_local(drive(
        store.clone(),
        wake.clone(),
        events.clone(),
        live.clone(),
    ));
    let feeder = spawn_local(forward(store.clone(), feed, live.clone()));
    e.stores.insert(
        key,
        Running {
            commands,
            store,
            wake,
            tasks: vec![pump, driver, feeder],
            _hold: hold,
        },
    );
}

/// Every snapshot to the app; the outbox to `LiveOutboxes` on each change.
async fn forward(store: Rc<Store<Client>>, feed: watch::Sender<Arc<Snapshot>>, live: LiveOutboxes) {
    let mut sub = store.subscribe();
    let (user, workspace) = {
        let s = store.snapshot();
        (s.user_id.clone(), s.workspace_id.clone())
    };
    loop {
        let snap = sub.borrow_and_update().clone();
        publish(&live, &store, &user, &workspace);
        if feed.send(snap).is_err() || store.is_disposed() {
            return;
        }
        if sub.changed().await.is_err() {
            return;
        }
    }
}

/// Does what the store asked, sends refusals on, and keeps the offline retry and the copy's
/// write on time.
async fn drive(
    store: Rc<Store<Client>>,
    wake: Rc<Notify>,
    events: mpsc::UnboundedSender<StoreEvent>,
    live: LiveOutboxes,
) {
    let (user, workspace) = {
        let s = store.snapshot();
        (s.user_id.clone(), s.workspace_id.clone())
    };
    // A live change lands through the pump, not here: its copy write is timed from here too.
    let mut changes = store.subscribe();
    loop {
        if store.is_disposed() {
            return;
        }
        store.run().await;
        publish(&live, &store, &user, &workspace);
        for r in store.take_refusals() {
            let _ = events.send(StoreEvent::Refused {
                title: r.title,
                why: r.why,
            });
        }
        let retry = store.retry_in_ms();
        let persist = store
            .persist_due_at()
            .map(|at| u64::try_from((at - now_ms()).max(0)).unwrap_or(0));
        let wait = retry.into_iter().chain(persist).min().unwrap_or(60_000);
        let retry_due = retry.is_some_and(|r| r <= wait);
        tokio::select! {
            () = wake.notified() => {}
            Ok(()) = changes.changed() => {}
            () = tokio::time::sleep(Duration::from_millis(wait)) => {
                if retry_due {
                    store.sync_now().await;
                }
            }
        }
    }
}
