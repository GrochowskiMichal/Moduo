//! The native Moduo desktop app: one window, no webview, drawn with Rune through `moduo-ui`.

pub mod about;
pub mod agent_login;
pub mod app_location;
pub mod chrome;
pub mod chrome_bar;
pub mod gate;
pub mod health;
pub mod hotkeys;
pub mod instance;
pub mod live;
pub mod live_feed;
pub mod live_view;
pub mod logging;
pub mod panels;
pub mod parity;
#[cfg(feature = "parity")]
pub mod parity_run;
pub mod perf;
pub mod prefs;
pub mod prefs_domain;
pub mod prefs_sync;
pub mod prefs_writer;
pub mod runtime;
pub mod scenes;
pub mod session;
pub mod signin;
pub mod sync_status;
pub mod tasks_data;
pub mod tasks_engine;
pub mod tasks_feed;
pub mod tasks_host;
pub mod tasks_jobs;
pub mod tasks_open;
pub mod tasks_ops;
pub mod tasks_people;
pub mod tasks_prefs;
pub mod tasks_slot;
pub mod tasks_time;
pub mod tasks_timeline;
pub mod time_region;
pub mod updates;
pub mod window;
pub mod workspaces;

use std::sync::Arc;

use moduo_auth::{KeychainStore, MemoryStore, SessionStore};
use moduo_config::backend;
use moduo_config::identity;
use moduo_ui::rune;

use crate::window::{AppState, Conn};

/// Whether this run renders headless for tooling (`--snap`, `--tree`, ...): no instance lock,
/// no Keychain.
fn tooling_run() -> bool {
    std::env::args().skip(1).any(|a| a.starts_with("--"))
}

/// Starts the app and opens its window. Returns when the app quits, or at once when another
/// launch already owns the app (it is brought forward instead).
pub fn run() {
    // ND-10's never-ready build: it never tells a launcher it got ready. First thing, while
    // this process has one thread.
    #[cfg(feature = "e2e-never-ready")]
    std::env::remove_var("RUNE_READY_DIR");
    // The update supervisor (ND-7): this binary, opened as its own Launch Services instance by
    // the app it replaces.
    if std::env::args_os()
        .nth(1)
        .is_some_and(|a| a == moduo_updater::APPLY_FLAG)
    {
        std::process::exit(updates::supervise(std::env::args_os().skip(2)));
    }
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
    // A parity capture (NV-3): headless, against the local stack, then quit.
    if std::env::var_os("MODUO_SCENE").is_some_and(|v| !v.is_empty()) {
        #[cfg(feature = "parity")]
        std::process::exit(parity_run::main(&backend, &data_dir));
        #[cfg(not(feature = "parity"))]
        {
            eprintln!("moduo parity: MODUO_SCENE needs a parity build: cargo run -p moduo-app --features parity");
            std::process::exit(2);
        }
    }
    let tooling = tooling_run();
    if !tooling {
        logging::init(&data_dir);
        health::init(&data_dir);
    }
    perf::log_start();
    let owner = if tooling {
        None
    } else {
        match instance::claim(&data_dir) {
            Ok(instance::Claim::First(owner)) => {
                // A verified update waits beside the app: hand it to the supervisor now, before
                // the window, and quit (ND-7). Leftovers of earlier updates are cleaned here.
                if updates::hand_off_at_launch(&data_dir) {
                    drop(owner);
                    return;
                }
                health::begin_run();
                Some(owner)
            }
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
        }
    };
    tracing::info!(backend = backend.label(), "starting");
    // The saved look, before the first frame.
    let _device = prefs::init(&data_dir);

    let cloud = backend.is_cloud();
    let title: &'static str = Box::leak(window::title(Some(&backend)).into_boxed_str());
    let spec = rune::AppSpec {
        min_size: Some(window::MIN_SIZE),
        scenes: scenes::SCENES,
        setup: Some(window::setup),
        poll: Some(window::poll),
        on_key: Some(window::on_key),
        ..moduo_ui::spec(title, window::DEFAULT_SIZE, AppState::bare, window::view)
    };
    let dir = data_dir.clone();
    let mut app = rune::App::new(spec)
        .init(move || {
            // An agent's local login keeps its session in memory: the person's Keychain item
            // stays. A tooling run (snapshots) never touches the Keychain either.
            let agent = agent_login::from_env(cloud);
            let sessions: Arc<dyn SessionStore> = if agent.is_some() || tooling {
                Arc::new(MemoryStore::default())
            } else {
                Arc::new(KeychainStore::for_this_build())
            };
            let mut auth = moduo_auth::Auth::new(
                &backend.url,
                &backend.publishable_key,
                sessions,
                Arc::new(moduo_auth::SystemClock),
            );
            if let Some((email, password)) = &agent {
                auth = auth.with_password_login(email, password);
            }
            let conn =
                Conn::with_auth(Arc::new(auth), &backend.url, &backend.publishable_key, &dir);
            AppState::new(
                runtime::Io::new(),
                Some(conn),
                Some(&dir),
                window::shows_cloud_strip(cloud, !cfg!(debug_assertions)),
            )
        })
        // A native title bar, as the GPUI app had.
        .chrome(rune::Chrome {
            full_size_content: false,
            traffic_lights: None,
            drag_regions: false,
        })
        .on_close(window::on_quit)
        .on_quit(window::on_app_quit)
        .standard_menus();
    for item in updates::menu(false) {
        app = app.menu_item(item);
    }
    // The update checks start with the window (ND-6); a tooling run never checks.
    let ready = app.handle();
    let updates_dir = data_dir.clone();
    app = app.on_ready(move |_| {
        health::launched();
        if !tooling {
            let (menu, dir) = (ready.clone(), updates_dir.clone());
            ready.update(move |s, _| updates::start(s, menu, &dir));
        }
    });
    if let Some(owner) = owner {
        let handle = app.handle();
        instance::listen(owner, move || handle.open());
    }
    app.run();
    prefs_writer::flush();
}
