//! The real window, headless, signed in with Tasks open (as `crates/app/tests/support` mounts it,
//! at 1440x900, scale 2), and the real store and commands on the in-memory server.
//!
//! No token is set, so the window starts no stores' thread and nothing reaches the network: a
//! scenario hands the window each snapshot itself (`feed`), as `tasks::host::take_snapshot` does.

use std::collections::HashMap;
use std::future::Future;
use std::rc::Rc;
use std::sync::Arc;

use jiff::tz::TimeZone;
use moduo_app::chrome::{Chrome, Person};
use moduo_app::gate::{Gate, Stage};
use moduo_app::session::Session;
use moduo_app::window::{self, offline_conn, AppState, Signed};
use moduo_app::workspaces::{Access, Module, Workspace, WorkspaceState};
use moduo_sync_kernel::registry::Hold;
use moduo_tasks_commands::{CommandContext, TaskCommands};
use moduo_tasks_store::device_copy::DeviceCopies;
use moduo_tasks_store::store::{Snapshot, Store, StoreOptions, Timing};
use moduo_tasks_ui::TasksHost as _;
use moduo_ui::rune::{Env, Runtime};

use crate::fixture::{people, Fixture, ME, WS};
use crate::server::{PerfServer, Quiet};
use crate::stats::time;

pub type Rt = Runtime<AppState>;
pub const SIZE: (f32, f32) = (1440.0, 900.0);
/// One frame at 120 Hz.
pub const DT: f64 = 1.0 / 120.0;

/// A current-thread tokio runtime with a `LocalSet`: the store is `!Send`, as on the app's
/// stores' thread.
pub struct Exec {
    rt: tokio::runtime::Runtime,
    local: tokio::task::LocalSet,
}

impl Exec {
    pub fn new() -> Self {
        Self {
            rt: tokio::runtime::Builder::new_current_thread()
                .build()
                .expect("a tokio runtime"),
            local: tokio::task::LocalSet::new(),
        }
    }

    pub fn run<F: Future>(&self, f: F) -> F::Output {
        self.local.block_on(&self.rt, f)
    }
}

pub type PerfStore = Store<PerfServer>;
pub type Commands = TaskCommands<PerfServer, PerfServer>;

/// A store on the server, held, and the commands on it.
pub struct Loaded {
    pub server: PerfServer,
    pub store: Rc<PerfStore>,
    pub cmds: Commands,
    pub said: Rc<Quiet>,
    _hold: Hold,
}

fn timing() -> Timing {
    // The app's (`Timing::app`): snapshots coalesced to a frame.
    Timing {
        persist_ms: 0,
        throttle_ms: 0,
        retry_ms: 60_000,
        ..Timing::app()
    }
}

/// A new store on `server` (with a device copy when given), held, nothing read yet.
pub fn store(server: &PerfServer, copies: Option<Rc<DeviceCopies>>) -> Loaded {
    let store = Store::shared(
        server.clone(),
        ME,
        WS,
        StoreOptions {
            copies,
            timing: timing(),
            tz: TimeZone::UTC,
            clock: None,
        },
    );
    let hold = store.acquire();
    let said = Rc::new(Quiet::default());
    let cmds = TaskCommands::new(CommandContext {
        store: store.clone(),
        server: Rc::new(server.clone()),
        user_id: ME.into(),
        workspace_id: WS.into(),
        can_edit: true,
        notifier: said.clone(),
        tz: TimeZone::UTC,
    });
    Loaded {
        server: server.clone(),
        store,
        cmds,
        said,
        _hold: hold,
    }
}

/// A store loaded whole from the server (open tasks, then the rest).
pub fn loaded(exec: &Exec, fixture: &Fixture, copies: Option<Rc<DeviceCopies>>) -> Loaded {
    let l = store(&PerfServer::new(fixture), copies);
    exec.run(l.store.run());
    let snap = l.store.snapshot();
    assert!(snap.loaded && snap.rest_loaded, "the store loaded");
    assert_eq!(snap.tasks.len(), fixture.tasks, "every task shows");
    l
}

fn workspace() -> Workspace {
    Workspace {
        id: WS.into(),
        name: "Perf workspace".into(),
        role: "owner".into(),
        access: HashMap::from(Module::ALL.map(|m| (m, Access::Edit))),
    }
}

/// The window, signed in as me with Tasks open on an empty snapshot, first frames drawn.
pub fn mount() -> Rt {
    let mut state = AppState::bare();
    state.started = true;
    let person = Person {
        id: ME.into(),
        name: Some("Ola Nowak".into()),
        email: Some("ola@example.com".into()),
    };
    let ws = workspace();
    let chrome = Chrome::new(
        WorkspaceState {
            list: vec![ws.clone()],
            selected: Some(ws),
        },
        person.clone(),
        None,
        false,
    );
    let conn = offline_conn();
    let session = Arc::new(Session {
        auth: conn.auth.clone(),
        client: conn.client.clone(),
        store: conn.store.clone(),
        data: state.data.clone(),
        user_id: ME.into(),
    });
    state.signed = Some(Box::new(Signed::scene(
        session,
        Gate::idle(person, Stage::Ready(Box::new(chrome))),
    )));
    let mut rt = Runtime::new(state, window::view, SIZE, Env::new(true, 2.0));
    rt.poll = Some(window::poll);
    rt.on_key = Some(window::on_key);
    rt.set_full_keyboard_access(true);
    rt.frame(0.0);
    rt.frame(DT);
    rt.update(|s, _| {
        s.tasks().set_people(people());
    });
    rt.frame(DT);
    rt
}

/// The store's snapshot into the window (`take_snapshot`); the UI's ms.
pub fn feed(rt: &mut Rt, snap: Arc<Snapshot>) -> f64 {
    let mut ui = 0.0;
    rt.update(|s, _| {
        ui = time(|| s.tasks().set_snapshot(snap)).1;
    });
    ui
}

/// One frame at 120 Hz; its ms.
pub fn frame(rt: &mut Rt) -> f64 {
    time(|| rt.frame(DT)).1
}

pub fn settle(rt: &mut Rt, frames: usize) {
    for _ in 0..frames {
        rt.frame(DT);
    }
}

/// Opens a place (the rail's press does the same through `on::<S>`); the pick's ms.
pub fn pick(rt: &mut Rt, place: &str) -> f64 {
    let mut ui = 0.0;
    rt.update(|s, _| {
        ui = time(|| s.tasks().act(|t| t.pick(place))).1;
    });
    let now = rt.state.tasks().place().to_string();
    assert_eq!(now, place, "the place opened");
    ui
}

/// The view runs (rebuilds) so far.
pub fn view_runs(rt: &Rt) -> u64 {
    rt.stats.rebuilds
}

/// Whether the row of task `id` is drawn.
pub fn row_drawn(rt: &Rt, id: &str) -> bool {
    rt.find(&format!("task-{id}")).is_some()
}

/// The List's first row.
pub fn first_row(rt: &mut Rt) -> String {
    rt.state
        .tasks()
        .list
        .order()
        .first()
        .cloned()
        .expect("the list has rows")
}

/// A window on `snap`, All open, settled.
pub fn mount_on(snap: Arc<Snapshot>) -> Rt {
    let mut rt = mount();
    feed(&mut rt, snap);
    pick(&mut rt, "all");
    settle(&mut rt, 30);
    rt
}
