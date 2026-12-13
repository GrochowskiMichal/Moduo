//! The running Tasks stores (NT-14): one per person and workspace, made with `Store::shared` and
//! held for the session, with their live channels (`pump_live`), the auth refresh's new token
//! (`token_refreshed`), and `network_changed` on wake.
//!
//! The traps this file exists for:
//!   - **A store is not `Send`** (`Rc`, `RefCell`), and its reads, writes and Realtime need tokio.
//!     So every store lives on one thread of its own, on a current-thread tokio runtime with a
//!     `LocalSet`. The window only sees snapshots (a watch channel per open) and [`TasksMsg`]s
//!     (toasts, answers for the views); it sends commands. Every message wakes the window.
//!   - **Sign-out disposes without persisting**, and the waiting entries a running store holds
//!     must reach the wipe first: every store publishes its waiting entries and handled ids into
//!     `LiveOutboxes` on every change, stops publishing once disposed, and the entry is dropped
//!     only after the wipe (`TasksData::with_live` reads it).
//!   - **Offline retries are the caller's timer**: the store says how long (`retry_in_ms`), this
//!     loop waits and calls `sync_now`. The status's retry press asks the same.
//!   - **A machine that slept** has a socket that looks open: wall time jumping past monotonic time
//!     is read as a wake, and each socket is checked at once (`network_changed`).

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use futures::future::LocalBoxFuture;
use jiff::tz::TimeZone;
use moduo_supabase::Client;
use moduo_sync_kernel::landing::now_ms;
use moduo_sync_kernel::registry::{DisposeOpts, Hold, RegisteredStore};
use moduo_tasks_store::device_copy::DeviceCopies;
use moduo_tasks_store::live::{pump_live, token_refreshed, TasksLive};
use moduo_tasks_store::store::{Snapshot, Store, StoreOptions, Timing};
use moduo_tasks_supabase::SupabaseTasks;
use moduo_tasks_ui::Reply;
use tokio::sync::{mpsc, oneshot, watch, Notify};
use tokio::task::{spawn_local, JoinHandle, LocalSet};

use crate::tasks::data::LiveOutboxes;
use crate::tasks::ops::{Commands, EngineNotifier, Undos};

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
    /// "Task deleted · Undo": pressing it sends `id` back (`TasksIntent::Undo`).
    Undo { id: u64, label: String },
    /// A toast with its own action ("Restore the reminder? · Restore"), run like an Undo.
    Action {
        id: u64,
        label: String,
        action: String,
    },
}

/// What the stores' thread hands the window.
#[allow(clippy::large_enum_variant)]
#[derive(Debug)]
pub enum TasksMsg {
    /// A toast from one person's workspace's store or commands.
    Event {
        user: String,
        workspace: String,
        ev: StoreEvent,
    },
    /// An answer for one person's workspace's views (`TasksUi::reply`).
    Reply {
        user: String,
        workspace: String,
        reply: Reply,
    },
    /// Open this place in that workspace (a project a template made, an import's project).
    Pick {
        user: String,
        workspace: String,
        place: String,
    },
    /// A link's handle, asked of the server: the task it names (Err: couldn't ask).
    Handle {
        user: String,
        workspace: String,
        handle: String,
        answer: Result<Option<String>, ()>,
    },
    /// Whether a followed link's id is in Recently deleted.
    Deleted {
        user: String,
        workspace: String,
        id: String,
    },
    /// A link's failed lookup may be asked again.
    RetryLink { user: String, workspace: String },
    /// The workspace's members (`workspace_members` rows; empty when the read failed).
    People {
        user: String,
        workspace: String,
        rows: Vec<serde_json::Value>,
    },
}

/// How the stores' thread reaches the window: a message, then a wake.
#[derive(Clone)]
pub struct Sink {
    tx: std::sync::mpsc::Sender<TasksMsg>,
    wake: Arc<dyn Fn() + Send + Sync>,
}

impl Sink {
    pub fn new(tx: std::sync::mpsc::Sender<TasksMsg>, wake: Arc<dyn Fn() + Send + Sync>) -> Self {
        Self { tx, wake }
    }

    /// False when the window has gone.
    pub fn post(&self, msg: TasksMsg) -> bool {
        let sent = self.tx.send(msg).is_ok();
        (self.wake)();
        sent
    }

    /// A toast for this person's workspace; the window drops it once they have gone.
    pub fn event(&self, user: &str, workspace: &str, ev: StoreEvent) -> bool {
        self.post(TasksMsg::Event {
            user: user.to_string(),
            workspace: workspace.to_string(),
            ev,
        })
    }

    pub fn wake(&self) {
        (self.wake)();
    }
}

/// What a job on the stores' thread works with: one running store and its commands.
#[derive(Clone)]
pub struct StoreCx {
    pub commands: Commands,
    pub store: Rc<Store<SupabaseTasks>>,
    pub client: Client,
    pub user: String,
    pub workspace: String,
    pub sink: Sink,
}

impl StoreCx {
    /// An answer for this store's views.
    pub fn reply(&self, reply: Reply) {
        self.sink.post(TasksMsg::Reply {
            user: self.user.clone(),
            workspace: self.workspace.clone(),
            reply,
        });
    }

    /// Open a place in this store's workspace.
    pub fn pick(&self, place: String) {
        self.sink.post(TasksMsg::Pick {
            user: self.user.clone(),
            workspace: self.workspace.clone(),
            place,
        });
    }

    /// The store's snapshot now (a command reads the store's rows when it runs).
    pub fn snapshot(&self) -> Arc<Snapshot> {
        self.store.snapshot()
    }
}

/// A command the window builds, run on the stores' thread with one store's commands.
pub type Job = Box<dyn FnOnce(StoreCx) -> LocalBoxFuture<'static, ()> + Send>;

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
    Undo(u64),
    Run {
        user: String,
        workspace: String,
        can_edit: bool,
        job: Job,
    },
}

/// The handle the window holds: commands go to the stores' thread.
#[derive(Clone)]
pub struct TasksEngine {
    tx: mpsc::UnboundedSender<Cmd>,
    live: LiveOutboxes,
}

impl TasksEngine {
    /// Starts the stores' thread, its device copies under `data_dir` (`None` keeps no copy).
    /// What it tells the window arrives on the returned receiver; `wake` runs after each.
    pub fn start_in(
        live: LiveOutboxes,
        data_dir: Option<PathBuf>,
        wake: Arc<dyn Fn() + Send + Sync>,
    ) -> (Self, std::sync::mpsc::Receiver<TasksMsg>) {
        let (tx, rx) = mpsc::unbounded_channel();
        let (msgs, msgs_rx) = std::sync::mpsc::channel();
        let sink = Sink::new(msgs, wake);
        let outboxes = live.clone();
        let spawned = std::thread::Builder::new()
            .name("moduo-tasks".into())
            .spawn(move || {
                let runtime = tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build();
                match runtime {
                    Ok(rt) => LocalSet::new().block_on(&rt, serve(rx, sink, outboxes, data_dir)),
                    Err(e) => tracing::error!("the Tasks runtime didn't start: {e}"),
                }
            });
        if let Err(e) = spawned {
            tracing::error!("the Tasks thread didn't start: {e}");
        }
        (Self { tx, live }, msgs_rx)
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

    /// A command on this person and workspace's store (nothing when it isn't open).
    pub fn run(&self, user: &str, workspace: &str, can_edit: bool, job: Job) {
        let _ = self.tx.send(Cmd::Run {
            user: user.into(),
            workspace: workspace.into(),
            can_edit,
            job,
        });
    }

    /// The Undo (or action) of an offered toast, once.
    pub fn undo(&self, id: u64) {
        let _ = self.tx.send(Cmd::Undo(id));
    }

    /// Read the server now (the status's retry press).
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

struct Running {
    cx: StoreCx,
    wake: Rc<Notify>,
    tasks: Vec<JoinHandle<()>>,
    _hold: Hold,
}

struct Engine {
    stores: HashMap<(String, String), Running>,
    sockets: HashMap<String, moduo_realtime::Client>,
    data_dir: Option<PathBuf>,
    undos: Rc<Undos>,
    sink: Sink,
}

async fn serve(
    mut rx: mpsc::UnboundedReceiver<Cmd>,
    sink: Sink,
    live: LiveOutboxes,
    data_dir: Option<PathBuf>,
) {
    let engine = Rc::new(RefCell::new(Engine {
        stores: HashMap::new(),
        sockets: HashMap::new(),
        data_dir,
        undos: Rc::default(),
        sink,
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
            } => open(&engine, &live, user, workspace, client, config, feed),
            Cmd::SyncNow { user, workspace } => {
                if let Some(r) = engine.borrow().stores.get(&(user, workspace)) {
                    let (store, wake) = (r.cx.store.clone(), r.wake.clone());
                    spawn_local(async move {
                        store.sync_now().await;
                        wake.notify_one();
                    });
                }
            }
            Cmd::Run {
                user,
                workspace,
                can_edit,
                job,
            } => {
                if let Some(r) = engine.borrow().stores.get(&(user, workspace)) {
                    r.cx.commands.set_can_edit(can_edit);
                    spawn_local(job(r.cx.clone()));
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
                        r.cx.store.dispose(DisposeOpts {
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

fn publish(live: &LiveOutboxes, store: &Store<SupabaseTasks>, user: &str, workspace: &str) {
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

fn open(
    engine: &Rc<RefCell<Engine>>,
    live: &LiveOutboxes,
    user: String,
    workspace: String,
    client: Client,
    config: LiveConfig,
    feed: watch::Sender<Arc<Snapshot>>,
) {
    let key = (user.clone(), workspace.clone());
    let mut e = engine.borrow_mut();
    let sink = e.sink.clone();
    if let Some(r) = e.stores.get_mut(&key) {
        let (store, wake) = (r.cx.store.clone(), r.wake.clone());
        // A reopen replaces its feed: the forwards whose window side went away have ended.
        r.tasks.retain(|t| !t.is_finished());
        r.tasks
            .push(spawn_local(forward(store, feed, live.clone(), sink)));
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
        SupabaseTasks::new(client.clone()),
        &user,
        &workspace,
        StoreOptions {
            copies: e.data_dir.clone().map(|d| Rc::new(DeviceCopies::open(d))),
            // Snapshots coalesced to a frame (250 ms while a first load lands): `publisher`.
            timing: Timing::app(),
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
        notifier: Rc::new(EngineNotifier {
            sink: sink.clone(),
            user: user.clone(),
            workspace: workspace.clone(),
            undos: e.undos.clone(),
        }),
        tz: TimeZone::system(),
    });
    commands.set_device_id(&crate::tasks::time::device_id(e.data_dir.as_deref()));
    if let Some(dir) = &e.data_dir {
        commands.keep_timer_at(dir.join(crate::tasks::time::TIMER_BOOK_FILE));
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
        sink.clone(),
        live.clone(),
    ));
    let feeder = spawn_local(forward(store.clone(), feed, live.clone(), sink.clone()));
    let publisher = spawn_local(publish_frames(store.clone()));
    let cx = StoreCx {
        commands,
        store,
        client,
        user,
        workspace,
        sink,
    };
    // The timer is read now and once a minute while the store runs (NT-56).
    let timer = spawn_local(crate::tasks::time::keep_reading(cx.clone()));
    let people = spawn_local(crate::tasks::people::read(
        cx.client.clone(),
        cx.user.clone(),
        cx.workspace.clone(),
        cx.sink.clone(),
    ));
    e.stores.insert(
        key,
        Running {
            cx,
            wake,
            tasks: vec![pump, driver, feeder, publisher, timer, people],
            _hold: hold,
        },
    );
}

/// Every snapshot to the window; the outbox to `LiveOutboxes` on each change.
async fn forward(
    store: Rc<Store<SupabaseTasks>>,
    feed: watch::Sender<Arc<Snapshot>>,
    live: LiveOutboxes,
    sink: Sink,
) {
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
        sink.wake();
        if sub.changed().await.is_err() {
            return;
        }
    }
}

/// Sends a snapshot that waits for its frame once the frame is due (`Store::publish_due_at`):
/// changes only mark the store, so a Realtime burst reaches the window once or twice, not per row.
async fn publish_frames(store: Rc<Store<SupabaseTasks>>) {
    let mut deferred = store.deferred();
    loop {
        if store.is_disposed() {
            return;
        }
        match store.publish_due_at() {
            Some(at) => {
                let wait = u64::try_from((at - now_ms()).max(0)).unwrap_or(0);
                tokio::time::sleep(Duration::from_millis(wait)).await;
                store.publish_pending();
            }
            None => {
                if deferred.changed().await.is_err() {
                    return;
                }
            }
        }
    }
}

/// Does what the store asked, sends refusals on, and keeps the offline retry and the copy's
/// write on time.
async fn drive(store: Rc<Store<SupabaseTasks>>, wake: Rc<Notify>, sink: Sink, live: LiveOutboxes) {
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
            sink.event(
                &user,
                &workspace,
                StoreEvent::Refused {
                    title: r.title,
                    why: r.why,
                },
            );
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
