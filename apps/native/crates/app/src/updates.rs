//! The app's side of the updater (ND-6, `moduo-updater`): the check loop starts on tokio once
//! the window is ready (a release build on a channel, run from its `.app`; a `dev` build never
//! checks), its outcomes arrive in an inbox `poll` drains, and they show as toasts and the app
//! menu's items. Check for Updates… asks for a check now; a staged update offers Restart (the
//! toast) and Restart to Update (the menu). A thrown-away update is reported once as
//! `native_update_rejected`.
//!
//! Applying (ND-7, `moduo_updater::apply`): Restart opens this app again as the supervisor
//! (`--apply-update`, its own Launch Services instance) and quits normally, so the window's quit hooks (the prefs
//! flush, the clean-quit mark) run; a launch that finds a verified update hands it over before
//! its window. After a rollback the reopened app says it stayed on its version.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use moduo_config::{build_info, identity};
use moduo_ui::primitives::Toast;
use moduo_updater::{
    apply, at_launch, keys, locate, release_retained, run, running_bundle, server_origin,
    take_rolled_back, Applied, Channel, HttpTransport, Job, Launch, Location, MacPlatform,
    OpenLauncher, Outcome, Settings, Staged, Trigger, Updater, APPLY_FLAG, READY_TIMEOUT,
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
    pub(crate) menu: Option<rune::AppHandle<AppState>>,
    /// The data folder, once started (the supervisor's job names it).
    pub(crate) data_dir: Option<PathBuf>,
    started: bool,
    /// A newer build's version, on a copy that can't update itself (ND-8's download line).
    pub newer: Option<String>,
    /// "Move … to Applications?" is up (ND-8).
    pub move_offer: bool,
    /// A Move is copying.
    pub(crate) moving: bool,
    pub(crate) moved: Inbox<crate::app_location::Moved>,
}

/// What this app checks with, or `None` (with why, logged) when it doesn't check at all.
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

pub(crate) fn this_bundle() -> Option<std::path::PathBuf> {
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
    s.updates.data_dir = Some(data_dir.to_path_buf());
    say_if_rolled_back(s, data_dir);
    // This build drew its window: the old app a swap kept for it can go.
    if let Some(bundle) = this_bundle() {
        let (build, dir) = (build_info::current().build, data_dir.to_path_buf());
        let _ = std::thread::Builder::new()
            .name("moduo-update-cleanup".into())
            .spawn(move || release_retained(&bundle, build, &dir));
    }
    let Some(settings) = settings(data_dir) else {
        return;
    };
    // Where the app runs decides whether it may update itself (ND-8).
    let location = locate(&settings.bundle);
    if location != Location::Installed {
        tracing::info!(
            ?location,
            "updates: this copy can't update itself; checks only"
        );
    }
    crate::app_location::offer_move(s, location, data_dir, SystemTime::now());
    let (ask, asked) = mpsc::unbounded_channel();
    s.updates.manual = Some(ask);
    let mut updater = Updater::new(settings, HttpTransport::new(), MacPlatform);
    if !location.updatable() {
        updater = updater.without_download();
    }
    let updater = Arc::new(updater);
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

/// After a rollback reopened this app (the supervisor's note in the data folder): says it
/// stayed on its version, once.
pub fn say_if_rolled_back(s: &mut AppState, data_dir: &Path) {
    if let Some(build) = take_rolled_back(data_dir) {
        tracing::info!(build, "updates: the last update was rolled back");
        s.toasts.show(Toast::new(rolled_back_line(
            product(),
            build_info::current().version,
        )));
    }
}

/// The toast on an app a rollback reopened.
pub fn rolled_back_line(product: &str, version: &str) -> String {
    format!("The update didn't start, so {product} stayed on {version}.")
}

/// Starts the supervisor for `job` as its own app instance through Launch Services
/// (`open -n -g -j <app> --args --apply-update …`), so it outlives this process. A plain child
/// is this app's subordinate process, and macOS (loginwindow) terminates an app's subordinates
/// when it quits while frontmost, as every Restart does: the supervisor died seconds into an
/// apply, before it could roll a bad build back (found by ND-10's end-to-end run). Launch
/// Services passes no environment on, so no `RUNE_*` variable reaches it.
fn spawn_supervisor(job: &Job) -> std::io::Result<()> {
    let status = Command::new("/usr/bin/open")
        .args(["-n", "-g", "-j"])
        .arg(&job.live)
        .arg("--args")
        .arg(APPLY_FLAG)
        .args(job.to_args())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()?;
    if status.success() {
        Ok(())
    } else {
        Err(std::io::Error::other(format!(
            "open -n exited with {status}"
        )))
    }
}

/// The supervisor's arguments after [`APPLY_FLAG`], without the `-psn_…` process serial number
/// an older Launch Services may add to an app it opens.
pub fn supervisor_args(args: impl IntoIterator<Item = OsString>) -> Vec<OsString> {
    args.into_iter()
        .filter(|a| !a.to_string_lossy().starts_with("-psn_"))
        .collect()
}

/// Restart (the toast) and Restart to Update: hands the staged update to the supervisor, then
/// quits the app the usual way (never forced), which the supervisor waits for.
pub fn restart(s: &mut AppState) {
    let (Some(staged), Some(bundle), Some(data_dir)) =
        (&s.updates.staged, this_bundle(), &s.updates.data_dir)
    else {
        tracing::info!("updates: Restart asked with nothing staged");
        return;
    };
    let job = Job {
        live: bundle,
        dir: staged.dir.clone(),
        build: staged.build,
        after: Some(std::process::id()),
        data_dir: data_dir.clone(),
    };
    match spawn_supervisor(&job) {
        Ok(()) => {
            tracing::info!(build = job.build, "updates: restarting to apply");
            if let Some(handle) = &s.updates.menu {
                handle.quit();
            }
        }
        Err(err) => tracing::warn!("updates: the supervisor didn't start: {err}"),
    }
}

/// Before the window, in the launch that owns the app: cleans leftovers of earlier updates and,
/// when a verified update waits beside the app, hands it to the supervisor. True when it did:
/// this launch then quits at once.
pub fn hand_off_at_launch(data_dir: &Path) -> bool {
    if !available() {
        return false;
    }
    let Some(bundle) = this_bundle() else {
        return false;
    };
    let Launch::Apply(job) = at_launch(&bundle, build_info::current().build, data_dir) else {
        return false;
    };
    match spawn_supervisor(&job) {
        Ok(()) => {
            tracing::info!(
                build = job.build,
                "updates: applying the staged update at launch"
            );
            true
        }
        Err(err) => {
            tracing::warn!("updates: the supervisor didn't start: {err}");
            false
        }
    }
}

/// `moduo-app --apply-update <job>`: the supervisor's whole life. Its exit code: 0 applied,
/// 1 rolled back, 2 stopped before anything changed (or a restore failed).
pub fn supervise(args: impl IntoIterator<Item = OsString>) -> i32 {
    let job = match Job::from_args(supervisor_args(args)) {
        Ok(job) => job,
        Err(err) => {
            eprintln!("moduo: --apply-update: {err}");
            return 2;
        }
    };
    crate::logging::init(&job.data_dir);
    match apply(&job, &OpenLauncher, READY_TIMEOUT) {
        Ok(Applied::Ready { pid }) => {
            tracing::info!(build = job.build, pid, "update applied");
            0
        }
        Ok(Applied::RolledBack { reason }) => {
            tracing::warn!(build = job.build, "update rolled back: {reason}");
            1
        }
        Err(err) => {
            tracing::warn!(build = job.build, "update not applied: {err}");
            2
        }
    }
}

/// The app menu's custom items: About, Check for Updates… and, once an update is staged,
/// Restart to Update.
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
                .id("restart-to-update"),
        );
    }
    items
}

pub(crate) fn product() -> &'static str {
    identity::current().product_name
}

/// `AppSpec::poll`: shows what the checks came to; true when something changed.
pub fn poll(s: &mut AppState) -> bool {
    let arrived = s.updates.inbox.drain();
    let changed = !arrived.is_empty();
    for Checked(trigger, outcome) in arrived {
        answer(s, trigger, outcome);
    }
    changed | crate::app_location::poll(s)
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
        // A copy that can't update itself (ND-8): the download line, and a word when asked.
        Outcome::Newer { version, .. } => {
            if manual {
                s.toasts.show(Toast::new(format!(
                    "{} {version} is available to download",
                    product()
                )));
            }
            s.updates.newer = Some(version);
        }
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
