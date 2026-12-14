//! The in-app update check (ND-6, specs/native-distribution.md AC7): 8 s after the window is
//! ready and then hourly, one check at a time, the app asks the update server for its channel
//! (`GET <server>/native/<channel>/darwin/<arch>?build=&install=`). A 204 is nothing new. An
//! offer is verified ([`verify_offer`]), downloaded beside the app with its size and sha256
//! checked, unpacked with `ditto` into `<bundle parent>/.<App>.app.update-<build>/`, and
//! staged only once `codesign` passes and the Apple team equals the running app's (then marked
//! [`VERIFIED`]); ND-7 applies it. A refused build is reported once and never fetched again on
//! this install, as is a build this Mac rolled back.

use std::collections::BTreeSet;
use std::fmt;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::{mpsc, Mutex};
use tokio::time::Instant;

use crate::download::{download, Body, DownloadError};
use crate::keys::TrustedKey;
use crate::launch::{only_app, rejected_builds, remember_rejected, VERIFIED};
use crate::platform::Platform;
use crate::verify::{verify_offer, Context, Offer, Refusal};
use crate::Channel;

/// The first check, after the window is ready (SF-5's timing).
pub const FIRST_CHECK: Duration = Duration::from_secs(8);
/// Then one an hour.
pub const CHECK_EVERY: Duration = Duration::from_secs(60 * 60);
/// The update server's target for this app.
pub const TARGET: &str = "darwin";
/// The update server every shipped build asks.
pub const SERVER: &str = "https://updates.moduo.app";

/// Whether an ad hoc signed app may stage an ad hoc signed update: only in an `e2e` build
/// (ND-10), never a shipped one.
pub const AD_HOC_UPDATES: bool = cfg!(feature = "e2e");

/// The server to ask: [`SERVER`], or `MODUO_UPDATE_SERVER` in a debug build or one built
/// with the `test-server` feature (never a shipped build). A `test-server` build also takes
/// the value it was compiled with, so the end-to-end run's apps ask the local server however
/// they were opened, without relying on the environment reaching every launch.
pub fn server_origin() -> String {
    #[cfg(any(debug_assertions, feature = "test-server"))]
    if let Some(value) = local_server(std::env::var("MODUO_UPDATE_SERVER").ok()) {
        return value;
    }
    #[cfg(feature = "test-server")]
    if let Some(value) = local_server(option_env!("MODUO_UPDATE_SERVER").map(str::to_owned)) {
        return value;
    }
    SERVER.to_owned()
}

#[cfg(any(debug_assertions, feature = "test-server"))]
fn local_server(value: Option<String>) -> Option<String> {
    let value = value?;
    let value = value.trim().trim_end_matches('/');
    (!value.is_empty()).then(|| value.to_owned())
}

/// The server's answer to a check.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Answer {
    /// 204: paused, outside the rollout share, or nothing newer.
    NoUpdate,
    Offer(Offer),
}

/// Why the server couldn't be asked.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum NetError {
    /// No connection, a timeout or a dropped download.
    Offline,
    /// The server answered something we can't use (an error status, an unreadable offer).
    Server(String),
}

/// The update server: HTTPS in the app ([`crate::HttpTransport`]), a fake in tests.
pub trait Transport: Send + Sync + 'static {
    type Body: Body + 'static;
    fn check(&self, url: &str) -> impl Future<Output = Result<Answer, NetError>> + Send;
    fn download(&self, url: &str) -> impl Future<Output = Result<Self::Body, NetError>> + Send;
}

/// What the updater needs to know about this app.
#[derive(Clone, Debug)]
pub struct Settings {
    /// The origin checks go to (and downloads must come from): [`server_origin`].
    pub server: String,
    pub channel: Channel,
    /// The channel's trusted keys (`keys::channel_keys`).
    pub keys: &'static [TrustedKey],
    /// `aarch64` or `x86_64`.
    pub arch: String,
    /// The build this app runs.
    pub current_build: u64,
    /// The install id (`moduo-health`'s file), for the rollout share.
    pub install_id: String,
    /// The running `.app`; updates are staged beside it, never inside it.
    pub bundle: PathBuf,
    /// Where refused builds are remembered; `None` keeps them for this run only.
    pub data_dir: Option<PathBuf>,
}

/// Why an update was thrown away.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rejection {
    /// The offer failed [`verify_offer`]: nothing was downloaded.
    Offer(Refusal),
    /// The download didn't match its manifest.
    Download(Refusal),
    /// The zip unpacked to no app, or to more than one.
    Archive,
    /// `codesign --verify --deep --strict` failed.
    Signature,
    /// Signed by another Apple team than the running app, or by none.
    Team,
}

impl Rejection {
    /// A verdict on a build whose manifest a channel key signed, so its number is real: these
    /// are remembered across launches. The others (no key, a bad signature or manifest) hold
    /// for this run only.
    pub fn is_signed_verdict(self) -> bool {
        !matches!(
            self,
            Rejection::Offer(Refusal::NoKey | Refusal::BadSignature | Refusal::BadManifest)
        )
    }
}

impl fmt::Display for Rejection {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Debug::fmt(self, f)
    }
}

/// An update unpacked, checked and waiting beside the app for ND-7 to apply.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Staged {
    pub build: u64,
    pub version: String,
    /// The new app: `<dir>/<App>.app`.
    pub app: PathBuf,
    /// The staging folder: `<bundle parent>/.<App>.app.update-<build>`.
    pub dir: PathBuf,
}

/// What one check came to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Nothing new (also an offer this install refused before).
    UpToDate,
    /// The server couldn't be reached, or the download broke off.
    Offline,
    /// The server or the disk failed in another way; the next check tries again.
    Unavailable(String),
    Staged(Staged),
    /// Thrown away; reported once (the next offers of this build are `UpToDate`).
    Rejected {
        build: u64,
        why: Rejection,
    },
    /// Verified, but this app is signed ad hoc, so it is never applied (a local bundle).
    NotApplied {
        build: u64,
    },
    /// A newer signed build exists, but this copy can't update itself (ND-8: translocated, on
    /// the disk image, or in a folder the person can't write), so nothing was downloaded.
    Newer {
        build: u64,
        version: String,
    },
}

/// What started a check.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Trigger {
    Scheduled,
    /// Check for Updates….
    Manual,
}

#[derive(Default)]
struct State {
    /// Builds not to fetch again this run: refused, or not applicable here.
    skipped: BTreeSet<u64>,
    /// Refusals of signed builds, kept in the data folder for the next launches. An unsigned
    /// offer's build number proves nothing, so it is skipped for this run only.
    remembered: BTreeSet<u64>,
    staged: Option<Staged>,
    /// The running app's team, once asked (`None` inside: ad hoc).
    running_team: Option<Option<String>>,
}

/// Checks, downloads and stages updates for one app. One check runs at a time.
pub struct Updater<T, P> {
    settings: Settings,
    transport: T,
    platform: Arc<P>,
    state: Mutex<State>,
    /// False for a copy that can't update itself: checks verify offers, never download.
    downloads: bool,
}

impl<T: Transport, P: Platform> Updater<T, P> {
    pub fn new(settings: Settings, transport: T, platform: P) -> Self {
        let remembered: BTreeSet<u64> = settings
            .data_dir
            .as_deref()
            .map(rejected_builds)
            .unwrap_or_default();
        Self {
            settings,
            transport,
            platform: Arc::new(platform),
            state: Mutex::new(State {
                skipped: remembered.clone(),
                remembered,
                ..State::default()
            }),
            downloads: true,
        }
    }

    /// Checks only (ND-8): a verified offer comes back as [`Outcome::Newer`], never downloaded.
    pub fn without_download(mut self) -> Self {
        self.downloads = false;
        self
    }

    pub fn settings(&self) -> &Settings {
        &self.settings
    }

    /// The check's URL.
    pub fn check_url(&self) -> String {
        let s = &self.settings;
        format!(
            "{}/native/{}/{TARGET}/{}?build={}&install={}",
            s.server,
            s.channel.as_str(),
            s.arch,
            s.current_build,
            s.install_id
        )
    }

    fn beside(&self, what: &str, build: u64) -> PathBuf {
        let bundle = &self.settings.bundle;
        let name = bundle
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let parent = bundle.parent().unwrap_or(Path::new("/"));
        parent.join(format!(".{name}.{what}-{build}"))
    }

    /// `<bundle parent>/.<App>.app.update-<build>`.
    pub fn staging_dir(&self, build: u64) -> PathBuf {
        self.beside("update", build)
    }

    /// Deletes downloads an earlier run left behind (it quit mid-way).
    fn clear_old_downloads(&self) {
        let bundle = &self.settings.bundle;
        let (Some(parent), Some(name)) = (bundle.parent(), bundle.file_name()) else {
            return;
        };
        let prefix = format!(".{}.download-", name.to_string_lossy());
        let Ok(entries) = std::fs::read_dir(parent) else {
            return;
        };
        for entry in entries.flatten() {
            if entry.file_name().to_string_lossy().starts_with(&prefix) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }

    /// The temp file a build downloads to, beside the app.
    pub fn download_path(&self, build: u64) -> PathBuf {
        self.beside("download", build)
    }

    /// One check, to its end; a second caller waits for the first.
    pub async fn check(&self) -> Outcome {
        let mut state = self.state.lock().await;
        let offer = match self.transport.check(&self.check_url()).await {
            Ok(Answer::NoUpdate) => return Outcome::UpToDate,
            Ok(Answer::Offer(offer)) => offer,
            Err(NetError::Offline) => return Outcome::Offline,
            Err(NetError::Server(why)) => return Outcome::Unavailable(why),
        };
        if let Some(staged) = &state.staged {
            if staged.build == offer.build && staged.app.is_dir() {
                return Outcome::Staged(staged.clone());
            }
        }
        if state.skipped.contains(&offer.build) {
            return Outcome::UpToDate;
        }
        let outcome = self.take(&offer, &mut state).await;
        match &outcome {
            Outcome::Rejected { build, why } => {
                tracing::warn!(build, %why, "update thrown away");
                state.skipped.insert(*build);
                if why.is_signed_verdict() {
                    state.remembered.insert(*build);
                    if let Some(dir) = &self.settings.data_dir {
                        remember_rejected(dir, &state.remembered);
                    }
                }
            }
            Outcome::NotApplied { build } => {
                tracing::info!(
                    build,
                    "this app is signed ad hoc: updates are checked, never applied"
                );
                state.skipped.insert(*build);
            }
            Outcome::Staged(staged) => {
                tracing::info!(build = staged.build, path = %staged.app.display(), "update staged");
                if let Some(old) = state.staged.replace(staged.clone()) {
                    if old.dir != staged.dir {
                        let _ = std::fs::remove_dir_all(&old.dir);
                    }
                }
            }
            _ => {}
        }
        outcome
    }

    /// Verifies, downloads and stages `offer`.
    async fn take(&self, offer: &Offer, state: &mut State) -> Outcome {
        let s = &self.settings;
        // Refused and rolled-back builds (ND-7) are skipped before this; a check is cheap.
        let bad = state.remembered.clone();
        let ctx = Context {
            channel: s.channel,
            keys: s.keys,
            target: TARGET,
            arch: &s.arch,
            current_build: s.current_build,
            bad: &bad,
            server_origin: &s.server,
        };
        let manifest = match verify_offer(&ctx, offer) {
            Ok(m) => m,
            Err(refusal) => {
                return Outcome::Rejected {
                    build: offer.build,
                    why: Rejection::Offer(refusal),
                }
            }
        };
        let build = manifest.build;
        if !self.downloads {
            return Outcome::Newer {
                build,
                version: manifest.version,
            };
        }
        let body = match self.transport.download(&offer.url).await {
            Ok(body) => body,
            Err(NetError::Offline) => return Outcome::Offline,
            Err(NetError::Server(why)) => return Outcome::Unavailable(why),
        };
        let zip = self.download_path(build);
        self.clear_old_downloads();
        match download(body, &manifest, &zip).await {
            Ok(()) => {}
            Err(DownloadError::Refused(refusal)) => {
                return Outcome::Rejected {
                    build,
                    why: Rejection::Download(refusal),
                }
            }
            Err(DownloadError::Net(NetError::Offline)) => return Outcome::Offline,
            Err(DownloadError::Net(NetError::Server(why)) | DownloadError::Io(why)) => {
                return Outcome::Unavailable(why)
            }
        }
        let job = Unpack {
            platform: self.platform.clone(),
            zip: zip.clone(),
            dir: self.staging_dir(build),
            build,
            bundle: s.bundle.clone(),
            running_team: state.running_team.clone(),
        };
        let joined = tokio::task::spawn_blocking(move || job.run()).await;
        let _ = std::fs::remove_file(&zip);
        let (result, running_team) = match joined {
            Ok(done) => done,
            Err(err) => return Outcome::Unavailable(err.to_string()),
        };
        state.running_team = Some(running_team);
        match result {
            Ok(app) => Outcome::Staged(Staged {
                build,
                version: manifest.version,
                app,
                dir: self.staging_dir(build),
            }),
            Err(Unpacked::Rejected(why)) => Outcome::Rejected { build, why },
            Err(Unpacked::AdHoc) => Outcome::NotApplied { build },
            Err(Unpacked::Io(why)) => Outcome::Unavailable(why),
        }
    }
}

enum Unpacked {
    Rejected(Rejection),
    AdHoc,
    Io(String),
}

/// The blocking half of staging: unpack, find the app, codesign, compare teams.
struct Unpack<P> {
    platform: Arc<P>,
    zip: PathBuf,
    dir: PathBuf,
    build: u64,
    bundle: PathBuf,
    running_team: Option<Option<String>>,
}

impl<P: Platform> Unpack<P> {
    /// The staged app, or why not (the staging folder then removed); and the running team.
    fn run(self) -> (Result<PathBuf, Unpacked>, Option<String>) {
        let running = self
            .running_team
            .clone()
            .unwrap_or_else(|| self.platform.team_id(&self.bundle));
        let result = self.stage(running.as_deref());
        if result.is_err() {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
        (result, running)
    }

    fn stage(&self, running_team: Option<&str>) -> Result<PathBuf, Unpacked> {
        let io = |e: std::io::Error| Unpacked::Io(e.to_string());
        if self.dir.exists() {
            std::fs::remove_dir_all(&self.dir).map_err(io)?;
        }
        std::fs::create_dir_all(&self.dir).map_err(io)?;
        self.platform
            .extract(&self.zip, &self.dir)
            // The zip already matched its signed sha256: a failure here is this Mac's (a full
            // disk, a process that didn't start), so it is retried, never held against the build.
            .map_err(Unpacked::Io)?;
        let app = only_app(&self.dir).ok_or(Unpacked::Rejected(Rejection::Archive))?;
        self.platform
            .verify_signature(&app)
            .map_err(|_| Unpacked::Rejected(Rejection::Signature))?;
        match running_team {
            Some(running_team) => {
                if self.platform.team_id(&app).as_deref() != Some(running_team) {
                    return Err(Unpacked::Rejected(Rejection::Team));
                }
            }
            // ND-10's ad hoc signed end-to-end builds have no team to compare; the signature
            // above still had to pass. Every other build refuses to update an ad hoc app.
            None if AD_HOC_UPDATES => {}
            None => return Err(Unpacked::AdHoc),
        }
        // Last: a folder without it was cut off, and a launch never applies it.
        std::fs::write(self.dir.join(VERIFIED), format!("{}\n", self.build)).map_err(io)?;
        Ok(app)
    }
}

/// The check loop: the first check [`FIRST_CHECK`] after it starts (the app starts it when its
/// window is ready), then every [`CHECK_EVERY`], and one whenever `manual` asks (Check for
/// Updates…), one at a time. Each outcome goes to `report`; the loop ends when `report`
/// returns false or `manual`'s sender is dropped.
pub async fn run<T: Transport, P: Platform>(
    updater: Arc<Updater<T, P>>,
    mut manual: mpsc::UnboundedReceiver<()>,
    mut report: impl FnMut(Trigger, Outcome) -> bool + Send,
) {
    let mut next = Instant::now() + FIRST_CHECK;
    loop {
        let trigger = tokio::select! {
            biased;
            asked = manual.recv() => match asked {
                Some(()) => Trigger::Manual,
                None => return,
            },
            () = tokio::time::sleep_until(next) => Trigger::Scheduled,
        };
        let outcome = updater.check().await;
        if trigger == Trigger::Scheduled {
            next = Instant::now() + CHECK_EVERY;
        }
        if !report(trigger, outcome) {
            return;
        }
    }
}
