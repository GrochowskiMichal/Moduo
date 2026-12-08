//! The native Moduo desktop app: one window, no webview.

pub mod agent_login;
pub mod chrome;
pub mod chrome_bar;
pub mod gate;
pub mod hotkeys;
pub mod instance;
pub mod logging;
pub mod panels;
pub mod parity;
pub mod perf;
pub mod prefs;
pub mod prefs_domain;
pub mod prefs_sync;
pub mod runtime;
pub mod session;
pub mod signin;
pub mod sync_status;
pub mod tasks_bar;
pub mod tasks_board;
pub mod tasks_confirms;
pub mod tasks_data;
pub mod tasks_detail_host;
pub mod tasks_engine;
pub mod tasks_feed;
pub mod tasks_focus;
pub mod tasks_frame;
pub mod tasks_import;
pub mod tasks_inbox;
pub mod tasks_open;
pub mod tasks_ops;
pub mod tasks_people;
pub mod tasks_places;
pub mod tasks_project;
pub mod tasks_templates;
pub mod tasks_time;
pub mod tasks_timeline;
pub mod tasks_welcome;
pub mod time_region;
pub mod window;
pub mod workspaces;

use moduo_config::backend::{self, Backend};
use moduo_config::identity;
use moduo_ui::gpui::Global;

/// The backend this run talks to (the window title and the cloud strip read it).
pub struct CurrentBackend(pub Backend);

impl Global for CurrentBackend {}

/// Starts the app and opens its window. Returns when the app quits, or at once when another
/// launch already owns the app (it is brought forward instead).
pub fn run() {
    perf::mark_start();
    let backend = match backend::from_process() {
        Ok(backend) => backend,
        Err(err) => {
            eprintln!("moduo: {err}");
            std::process::exit(2);
        }
    };
    let Some(data_dir) = identity::current_data_dir() else {
        eprintln!("moduo: HOME is not set, so there is no data folder");
        std::process::exit(2);
    };
    logging::init(&data_dir);
    perf::log_start();
    let owner = match instance::claim(&data_dir) {
        Ok(instance::Claim::First(owner)) => Some(owner),
        Ok(instance::Claim::Second) => {
            // An agent run must never drive the person's own window (it may be on cloud).
            if std::env::var_os("MODUO_AGENT_LOGIN").is_some() {
                eprintln!("moduo: MODUO_AGENT_LOGIN set but another copy of the app is running; quit it first");
                std::process::exit(3);
            }
            tracing::info!("another launch owns the app; it was brought forward");
            return;
        }
        Err(err) => {
            tracing::warn!("no single-instance lock: {err}");
            None
        }
    };
    tracing::info!(backend = backend.label(), "starting");

    moduo_ui::application().run(move |cx| {
        moduo_ui::init(cx);
        // The saved look, before the first frame.
        prefs::init(cx, &data_dir);
        // A parity capture (NV-3): the frozen clock and the scene's look, before the first frame.
        if let Err(err) = parity::start(cx, backend.is_cloud()) {
            eprintln!("moduo parity: {err}");
            std::process::exit(2);
        }
        // The synced preferences (Tasks' folds among them), reconciled at each sign-in (NT-19).
        prefs_domain::SyncedPrefs::init(cx, &data_dir);
        panels::init(cx, &data_dir);
        let device_data = session::DeviceDataRegistry::default();
        // The Tasks copy and the running stores' outboxes: sign-out counts what waits in both
        // and keeps that (NT-8).
        let outboxes = tasks_data::LiveOutboxes::default();
        if let Some(copies) = moduo_tasks_store::device_copy::DeviceCopies::for_this_build() {
            device_data.register(std::sync::Arc::new(tasks_data::TasksData::with_live(
                copies,
                outboxes.clone(),
            )));
        }
        // The Tasks stores run on a thread of their own; a refused write becomes a toast.
        let (engine, mut refusals) = tasks_engine::TasksEngine::start(outboxes);
        cx.set_global(engine);
        cx.spawn(async move |cx| {
            while let Some(event) = refusals.recv().await {
                cx.update(|cx| tasks_ops::show(event, cx));
            }
        })
        .detach();
        cx.set_global(device_data);
        cx.set_global(sync_status::TasksSync::default());
        runtime::init(cx);
        hotkeys::init(cx);
        tasks_open::init(cx);
        chrome::init_menus(cx);
        cx.set_global(CurrentBackend(backend));
        if let Some(owner) = owner {
            instance::listen(owner, cx);
        }
        window::open_main_window(cx).expect("the main window opens");
        // One window: closing it quits.
        cx.on_window_closed(|cx, _| {
            if cx.windows().is_empty() {
                cx.quit();
            }
        })
        .detach();
        cx.activate(true);
    });
}
