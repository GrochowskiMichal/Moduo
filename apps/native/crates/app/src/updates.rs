//! The app's side of the updater (ND-6, `moduo-updater`): the check loop starts on tokio once
//! the window is ready (a release build on a channel, run from its `.app`; a `dev` build never
//! checks), its outcomes arrive in an inbox `poll` drains, and they show as toasts and the app
//! menu's items. Check for Updates… asks for a check now; a staged update offers Restart (the
//! swap itself is ND-7, so Restart only logs for now and Restart to Update stays disabled).
//! A thrown-away update is reported once as `native_update_rejected`.

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use moduo_config::{build_info, identity};
use moduo_ui::primitives::Toast;
use moduo_updater::{
    keys, run, running_bundle, server_origin, Channel, HttpTransport, MacPlatform, Outcome,
    Settings, Staged, Trigger, Updater,
};
use tokio::sync::mpsc;

use crate::runtime::Inbox;
use crate::window::AppState;
use crate::{about, rune};

/// How long "… is ready" stays: long enough to reach Restart (the app menu keeps it after).
const READY_TOAST: Duration = Duration::from_secs(30);
const READY_TOAST_ID: &str = "update-ready";

/// One check's outcome, posted from tokio.
pub struct Checked(Trigger, Outcome);

/// The updater as the window holds it.
#[derive(Default)]
pub struct Updates {
    inbox: Inbox<Checked>,
    /// Asks the loop for a check now; `None` until it runs (never in a `dev` build).
    manual: Option<mpsc::UnboundedSender<()>>,
    /// The update waiting beside the app.
    pub staged: Option<Staged>,
    menu: Option<rune::AppHandle<AppState>>,
    started: bool,
}

/// What this app checks with, or `None` (with why, logged) when it doesn't update itself.
fn settings(data_dir: &Path) -> Option<Settings> {
    let info = build_info::current();
    let Some(channel) = Channel::parse(info.channel) else {
        tracing::info!(channel = info.channel, "updates: off in this build");
        return None;
    };
    let Some(bundle) = this_bundle() else {
        tracing::info!("updates: off, the app isn't running from a .app bundle");
        return None;
    };
    Some(Settings {
        server: server_origin(),
        channel,
        keys: keys::channel_keys(channel),
        arch: std::env::consts::ARCH.to_owned(),
        current_build: info.build,
        install_id: moduo_health::install_id(data_dir),
        bundle,
        data_dir: Some(data_dir.to_path_buf()),
    })
}

fn this_bundle() -> Option<std::path::PathBuf> {
    running_bundle(&std::env::current_exe().ok()?)
}

/// Whether this build updates itself at all (it has a channel and runs from its bundle).
pub fn available() -> bool {
    Channel::parse(build_info::current().channel).is_some() && this_bundle().is_some()
}

/// The window is ready (`App::on_ready`): start the check loop, once per run.
pub fn start(s: &mut AppState, menu: rune::AppHandle<AppState>, data_dir: &Path) {
    if s.updates.started {
        return;
    }
    s.updates.started = true;
    s.updates.menu = Some(menu);
    let Some(settings) = settings(data_dir) else {
        return;
    };
    let (ask, asked) = mpsc::unbounded_channel();
    s.updates.manual = Some(ask);
    let updater = Arc::new(Updater::new(settings, HttpTransport::new(), MacPlatform));
    let post = s.io.poster(&s.updates.inbox);
    s.io.detach(run(updater, asked, move |trigger, outcome| {
        post.post(Checked(trigger, outcome))
    }));
}

/// Check for Updates….
pub fn check_now(s: &mut AppState) {
    match &s.updates.manual {
        Some(ask) => {
            let _ = ask.send(());
        }
        None => tracing::info!("updates: Check for Updates… with no updater running"),
    }
}

/// Restart (the toast) and Restart to Update: the swap and relaunch are ND-7's.
pub fn restart(s: &mut AppState) {
    match &s.updates.staged {
        Some(staged) => tracing::info!(
            build = staged.build,
            path = %staged.app.display(),
            "updates: Restart asked; applying arrives with ND-7"
        ),
        None => tracing::info!("updates: Restart asked with nothing staged"),
    }
}

/// The app menu's custom items: About, Check for Updates… and, once an update is staged,
/// Restart to Update (disabled until ND-7 applies updates).
pub fn menu(staged: bool) -> Vec<rune::MenuItem<AppState>> {
    let mut items = vec![
        about::menu_item(),
        rune::MenuItem::new("Check for Updates…", |s: &mut AppState, _| check_now(s))
            .id("check-for-updates")
            .enabled(available()),
    ];
    if staged {
        items.push(
            rune::MenuItem::new("Restart to Update", |s: &mut AppState, _| restart(s))
                .id("restart-to-update")
                .enabled(false),
        );
    }
    items
}

fn product() -> &'static str {
    identity::current().product_name
}

/// `AppSpec::poll`: shows what the checks came to; true when something changed.
pub fn poll(s: &mut AppState) -> bool {
    let arrived = s.updates.inbox.drain();
    let changed = !arrived.is_empty();
    for Checked(trigger, outcome) in arrived {
        answer(s, trigger, outcome);
    }
    changed
}

/// Shows what one check came to: the toast and the app menu (`poll` calls it per outcome).
pub fn answer(s: &mut AppState, trigger: Trigger, outcome: Outcome) {
    let manual = trigger == Trigger::Manual;
    match outcome {
        Outcome::Staged(staged) => {
            let fresh = s.updates.staged.as_ref().map(|old| old.build) != Some(staged.build);
            let version = staged.version.clone();
            s.updates.staged = Some(staged);
            if fresh {
                refresh_menu(s);
            }
            if fresh || manual {
                s.toasts.show(
                    Toast::new(format!("{} {version} is ready", product()))
                        .id(READY_TOAST_ID)
                        .action("Restart", restart)
                        .duration(READY_TOAST),
                );
            }
        }
        Outcome::Rejected { build, why } => {
            crate::health::update_rejected(build, &why.to_string());
            up_to_date(s, manual);
        }
        Outcome::UpToDate | Outcome::NotApplied { .. } => up_to_date(s, manual),
        // The spec groups a server that's down with being offline: silent, retried hourly.
        Outcome::Offline | Outcome::Unavailable(_) => {
            if let Outcome::Unavailable(why) = &outcome {
                tracing::warn!("updates: check failed: {why}");
            }
            if manual {
                s.toasts
                    .show(Toast::new("Can't check for updates while offline"));
            }
        }
    }
}

fn up_to_date(s: &mut AppState, manual: bool) {
    if manual {
        s.toasts
            .show(Toast::new(format!("{} is up to date", product())));
    }
}

fn refresh_menu(s: &AppState) {
    let Some(handle) = &s.updates.menu else {
        return;
    };
    if let Err(err) = handle.set_menu(menu(s.updates.staged.is_some())) {
        tracing::warn!("updates: app menu not updated: {err:?}");
    }
}
