//! The Tauri side of OTA bundles: the `tauri` scheme override, startup, the
//! routing state, `bundle_ack` and the 30-second health timer (SF-3), and the
//! check, download and live apply behind `bundle_check`, `bundle_apply` and
//! `bundle_status` (SF-5).
//!
//! Tauri creates the config's windows *before* `setup()` runs, so the first
//! `tauri://localhost/` request can arrive before setup. [`BundleHost`] is
//! therefore managed on the builder (`.manage(BundleHost::default())`) and
//! starts itself on first use, from whichever comes first: a request or setup.
//! Startup does file I/O, so it never runs on the main thread: the protocol
//! handler answers from a blocking task, and setup starts it from one too.
//!
//! What the handler must keep from Tauri's own (`tauri::protocol::tauri`, which
//! is private): the `Content-Type` (the built-in asset's MIME type; for OTA
//! files, `tauri::utils::mime_type::MimeType::parse`), the built-in asset's
//! `Content-Security-Policy` header when it has one, and
//! `Access-Control-Allow-Origin` set to the window origin (`tauri://localhost`,
//! or `http(s)://tauri.localhost` on Windows), and the headers configured in
//! `app.security.headers`. It never serves outside a bundle's `site/` directory:
//! [`super::resolver::AssetPath`] refuses escapes, and a file reached through a
//! symlink that leaves `site/` is refused too.

use std::collections::{BTreeSet, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::Duration;

use serde::Serialize;
use tauri::http::{header, Response, StatusCode, Uri};
use tauri::utils::config::HeaderAddition;
use tauri::{AppHandle, Manager, Runtime, UriSchemeContext, UriSchemeResponder};

use super::manifest::{BuiltinManifest, Manifest};
use super::resolver::{resolve, AssetPath, Lookup, Resolution, Routes, Source};
use super::startup::{self, Env};
use super::state::{self, BundleState};
use super::verify::{self, Answer, Context, Offer};
use super::{install, keys, Channel};
use crate::native_api::NATIVE_API;

/// The window origin, as Tauri's own handler sends it: `tauri://localhost`, or
/// `http(s)://tauri.localhost` where the webview maps the scheme to http(s).
fn origin(uri: &Uri) -> &'static str {
    match uri.scheme_str() {
        Some("https") => "https://tauri.localhost",
        Some("http") => "http://tauri.localhost",
        _ => "tauri://localhost",
    }
}

/// Managed state behind the scheme handler and the `bundle_*` commands.
#[derive(Default)]
pub struct BundleHost {
    started: OnceLock<Started>,
    /// A `bundle_check` is running; a second one answers `none`.
    checking: AtomicBool,
}

/// How long a bundle check may take.
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
/// How long downloading a bundle's zip may take.
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(5 * 60);

/// `bundle_check`'s answer to the page (`apps/app/src/features/updater/use-bundle-updater.ts`).
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(
    tag = "status",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum BundleCheckResult {
    /// Nothing new, OTA is off, or another check is running.
    None,
    /// A verified build is installed and waits for an apply moment.
    Ready { build: u64, version: String },
    /// The running build was revoked: the next apply goes back to the built-in UI.
    Clear,
    /// A newer bundle needs a newer shell: the native updater offers it.
    NativeUpdateRequired { min_native_api: u32 },
    /// The check failed or the offer was refused (logged); nothing changed.
    Error { message: String },
}

/// `bundle_apply`'s answer: whether the served UI changed and the page reloads.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ApplyResult {
    pub applied: bool,
}

/// A build and the UI version its manifest names.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct BuildInfo {
    pub build: u64,
    pub version: String,
}

/// `bundle_status`: what About shows.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BundleStatus {
    pub shell_version: String,
    pub builtin_build: u64,
    pub active: Option<BuildInfo>,
    pub pending: Option<BuildInfo>,
}

struct Started {
    /// The channel and its directory; `None` serves the built-in UI only.
    ota: Option<(Channel, PathBuf)>,
    builtin_build: u64,
    /// The built-in asset keys; empty in a dev build (nothing embedded).
    embedded: HashSet<String>,
    live: Mutex<Live>,
}

struct Live {
    routes: Routes,
    state: BundleState,
    bad: BTreeSet<u64>,
}

impl Lookup for HashSet<String> {
    fn file_exists(&self, path: &Path) -> bool {
        path.is_file()
    }
    fn embedded_has(&self, key: &AssetPath) -> bool {
        self.is_empty() || self.contains(key.as_str())
    }
}

impl Started {
    fn live(&self) -> MutexGuard<'_, Live> {
        self.live.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl BundleHost {
    /// Run startup once: find the channel from the updater endpoints
    /// (`Channel::from_updater_endpoints`; none means built-in only), load the
    /// state and bad builds from `<app data>/moduo/ota/<channel>/`, read the
    /// built-in build from the embedded `bundle-manifest.json`, `select`, persist
    /// the outcome, delete the removed build directories, publish the routes,
    /// and start the ack timer when on probation. Later calls do nothing.
    /// Never panics and never fails the launch: any error serves the built-in UI.
    pub fn ensure_started<R: Runtime>(&self, app: &AppHandle<R>) {
        self.started(app);
    }

    /// `bundle_ack(build)` from the page: record it when `build` is the active
    /// OTA build (persisting the state) and stop its timer. True when recorded.
    pub fn ack<R: Runtime>(&self, app: &AppHandle<R>, build: u64) -> bool {
        let started = self.started(app);
        let Some((_, dir)) = &started.ota else {
            return false;
        };
        let mut live = started.live();
        if !live.state.ack(build) {
            return false;
        }
        if let Err(e) = state::save_state(dir, &live.state) {
            eprintln!("[bundle] saving the ack of {build} failed: {e}");
        }
        true
    }

    fn started<R: Runtime>(&self, app: &AppHandle<R>) -> &Started {
        self.started.get_or_init(|| start(app))
    }

    /// The ack timer fired for `build`: revert when it is still active and unacknowledged.
    fn missed_ack<R: Runtime>(&self, app: &AppHandle<R>, build: u64) {
        let Some(started) = self.started.get() else {
            return;
        };
        let Some((channel, dir)) = &started.ota else {
            return;
        };
        let inspect = |b: u64| inspect(dir, b, *channel);
        let env = Env {
            builtin_build: started.builtin_build,
            native_api: NATIVE_API,
            inspect: &inspect,
        };
        // Inspecting stats every file of the previous build: do it without the lock,
        // then apply only if nothing changed meanwhile (an ack that just landed).
        let (state, bad) = {
            let live = started.live();
            (live.state.clone(), live.bad.clone())
        };
        let Some(revert) = startup::revert_after_missed_ack(&state, &bad, build, &env) else {
            return;
        };
        let mut live = started.live();
        if live.state != state || live.bad != bad {
            return;
        }
        eprintln!("[bundle] build {build} never acknowledged; reverting");
        persist(dir, &revert.state, &revert.bad);
        // No fallback: the page reloads at once, and the bad build must not answer
        // any request again.
        live.routes = Routes { active: source(dir, revert.serve), fallback: None };
        live.state = revert.state;
        live.bad = revert.bad;
        drop(live);
        reload_main(app);
    }

    /// `bundle_check`: ask the update server about this install's channel and
    /// act on the answer (see `verify.rs` for the answers):
    /// - no channel or no key for it, or another check running: `None`, with no network;
    /// - `clear`: the active OTA build is marked bad (left at the next apply
    ///   moment) and the answer is `Clear`; with no OTA build active, `None`;
    /// - an `update` is verified, downloaded, checked and installed as the
    ///   pending build (`Ready`); one already pending and intact is `Ready` at once.
    ///
    /// Every refusal or failure is logged and answered `Error`; an interrupted
    /// install leaves nothing behind (`install::install`).
    pub async fn check<R: Runtime>(&self, app: &AppHandle<R>) -> BundleCheckResult {
        let Some(_one) = OneCheck::take(&self.checking) else {
            return BundleCheckResult::None;
        };
        let started = self.started(app);
        let Some((channel, dir)) = &started.ota else {
            return BundleCheckResult::None;
        };
        let Some(key) = keys::public_key(*channel) else {
            return BundleCheckResult::None;
        };
        match check_with(app, started, *channel, dir, &key).await {
            Ok(result) => result,
            Err(message) => {
                eprintln!("[bundle] check failed: {message}");
                BundleCheckResult::Error { message }
            }
        }
    }

    /// `bundle_apply`: with a pending build or a bad (revoked) active one, run
    /// `startup::select` over the live state, persist it, and when the served
    /// build changes, switch the routes (the old generation stays the fallback,
    /// so an open document's lazy chunks still load), start the ack timer on
    /// probation and reload the page. True when the page reloads. Build
    /// directories are left for the next launch to clean up.
    pub fn apply<R: Runtime>(&self, app: &AppHandle<R>) -> bool {
        let started = self.started(app);
        let Some((channel, dir)) = &started.ota else {
            return false;
        };
        let (state, bad) = {
            let live = started.live();
            (live.state.clone(), live.bad.clone())
        };
        if state.pending.is_none() && !state.active.is_some_and(|a| bad.contains(&a)) {
            return false;
        }
        let inspect = |b: u64| inspect(dir, b, *channel);
        let env = Env {
            builtin_build: started.builtin_build,
            native_api: NATIVE_API,
            inspect: &inspect,
        };
        let mut out = startup::select(&state, &bad, &builds_on_disk(dir), &env);
        for (build, why) in &out.rejections {
            eprintln!("[bundle] build {build} not applied: {why:?}");
        }
        if out.serve == state.active {
            // No launch happened: an unacknowledged build keeps its launch count.
            out.state.unacked_launches = state.unacked_launches;
        }
        let mut live = started.live();
        // A check or an ack landed while the directories were inspected: the next moment applies.
        if live.state != state || live.bad != bad || !persist(dir, &out.state, &out.bad) {
            return false;
        }
        live.state = out.state;
        live.bad = out.bad;
        let serve = source(dir, out.serve);
        if serve == live.routes.active {
            return false;
        }
        let old = std::mem::replace(&mut live.routes.active, serve);
        // The open document's lazy chunks come from the old build until it reloads, unless
        // that build is bad (revoked or failed its health check): a bad build never answers.
        let old_is_bad = matches!(&old, Source::Ota { build, .. } if live.bad.contains(build));
        live.routes.fallback = (!old_is_bad).then_some(old);
        drop(live);
        if let (true, Some(build)) = (out.probation, out.serve) {
            start_ack_timer(app, build);
        }
        reload_main(app);
        true
    }

    /// `bundle_status`: the shell's version, the built-in build, and the active
    /// and pending OTA builds with the versions their manifests name.
    pub fn status<R: Runtime>(&self, app: &AppHandle<R>) -> BundleStatus {
        let started = self.started(app);
        let (active, pending) = {
            let live = started.live();
            (live.state.active, live.state.pending)
        };
        let describe = |build: Option<u64>| {
            let (channel, dir) = started.ota.as_ref()?;
            let found = inspect(dir, build?, *channel).ok()?;
            Some(BuildInfo {
                build: found.build,
                version: found.version,
            })
        };
        BundleStatus {
            shell_version: app.package_info().version.to_string(),
            builtin_build: started.builtin_build,
            active: describe(active),
            pending: describe(pending),
        }
    }
}

/// Holds [`BundleHost::checking`] for one check and releases it when dropped.
struct OneCheck<'a>(&'a AtomicBool);

impl<'a> OneCheck<'a> {
    fn take(flag: &'a AtomicBool) -> Option<OneCheck<'a>> {
        flag.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| OneCheck(flag))
    }
}

impl Drop for OneCheck<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

async fn check_with<R: Runtime>(
    app: &AppHandle<R>,
    started: &Started,
    channel: Channel,
    dir: &Path,
    key: &[u8; 32],
) -> Result<BundleCheckResult, String> {
    let (current, pending, bad) = {
        let live = started.live();
        (
            live.state.active.unwrap_or(started.builtin_build),
            live.state.pending,
            live.bad.clone(),
        )
    };
    let install_id = app
        .path()
        .app_data_dir()
        .map(|data| crate::install_id::load_or_create(&data.join("moduo")))
        .unwrap_or_default();
    let origins = check_origins(&updater_endpoints(app), channel);
    let (origin, answer) = ask(&origins, channel, current, &install_id).await?;
    let offer = match answer {
        Answer::None => return Ok(BundleCheckResult::None),
        Answer::NativeUpdateRequired { min_native_api } => {
            return Ok(BundleCheckResult::NativeUpdateRequired { min_native_api })
        }
        Answer::Clear => return revoke_active(started, dir),
        Answer::Update(offer) => offer,
    };
    let ctx = Context {
        channel,
        key: Some(key),
        current_build: current,
        native_api: NATIVE_API,
        bad: &bad,
        server_origin: &origin,
    };
    let manifest = verify::verify_offer(&offer, &ctx)
        .map_err(|why| format!("offer of build {} refused: {why:?}", offer.build))?;
    let build = manifest.build;
    let ready = BundleCheckResult::Ready {
        build,
        version: manifest.version.clone(),
    };
    let channel_dir = dir.to_path_buf();
    if pending == Some(build)
        && blocking(move || inspect(&channel_dir, build, channel).is_ok()).await?
    {
        return Ok(ready);
    }
    let zip = download(&offer.url, &install_id, manifest.zip_size).await?;
    verify::verify_zip(&zip, &manifest)
        .map_err(|why| format!("zip of build {build} refused: {why:?}"))?;
    let channel_dir = dir.to_path_buf();
    blocking(move || install_checked(&channel_dir, channel, &manifest, &offer, &zip)).await??;
    let mut live = started.live();
    let mut state = live.state.clone();
    state.pending = Some(build);
    if !persist(dir, &state, &live.bad) {
        return Err(format!("saving pending build {build} failed"));
    }
    live.state = state;
    Ok(ready)
}

/// The server revoked the running build: mark the active OTA build bad, so the
/// next apply (or launch) leaves it. With no OTA build active there is nothing to do.
fn revoke_active(started: &Started, dir: &Path) -> Result<BundleCheckResult, String> {
    let mut live = started.live();
    let Some(active) = live.state.active else {
        return Ok(BundleCheckResult::None);
    };
    let mut bad = live.bad.clone();
    bad.insert(active);
    if !persist(dir, &live.state, &bad) {
        return Err(format!("saving revoked build {active} failed"));
    }
    eprintln!("[bundle] build {active} was revoked; leaving it at the next apply");
    live.bad = bad;
    Ok(BundleCheckResult::Clear)
}

/// Unpack a verified zip as `<dir>/<build>/` and check startup would serve it;
/// a build that doesn't inspect clean is removed again.
fn install_checked(
    dir: &Path,
    channel: Channel,
    manifest: &Manifest,
    offer: &Offer,
    zip: &[u8],
) -> Result<(), String> {
    let build = manifest.build;
    let build_dir = install::install(dir, manifest, &offer.manifest, &offer.signature, zip)
        .map_err(|e| format!("installing build {build} failed: {e:?}"))?;
    if let Err(why) = inspect(dir, build, channel) {
        let _ = std::fs::remove_dir_all(&build_dir);
        return Err(format!("installed build {build} doesn't inspect: {why:?}"));
    }
    Ok(())
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())
}

/// One client for checks and downloads: no redirects (the zip must come from
/// the origin that was asked), timeouts set per request.
fn http_client() -> Result<reqwest::Client, String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client.clone());
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("bundle_http_client_failed:{e}"))?;
    Ok(CLIENT.get_or_init(|| client).clone())
}

/// The origins of the updater endpoints that name `/desktop/<channel>/`, in order.
fn check_origins(endpoints: &[String], channel: Channel) -> Vec<String> {
    let marker = format!("/desktop/{}/", channel.as_str());
    let mut origins: Vec<String> = Vec::new();
    for endpoint in endpoints.iter().filter(|e| e.contains(&marker)) {
        let Ok(url) = url::Url::parse(endpoint) else {
            continue;
        };
        let origin = url.origin().ascii_serialization();
        if origin != "null" && !origins.contains(&origin) {
            origins.push(origin);
        }
    }
    origins
}

/// Send the check to each origin in turn, moving on only when one can't be
/// reached. Returns the origin that answered and its answer.
async fn ask(
    origins: &[String],
    channel: Channel,
    current: u64,
    install_id: &str,
) -> Result<(String, Answer), String> {
    let client = http_client()?;
    let target = match std::env::consts::OS {
        "macos" => "darwin",
        os => os,
    };
    let path = format!(
        "/desktop/{}/bundle/{target}/{}",
        channel.as_str(),
        std::env::consts::ARCH
    );
    let query = [
        ("build", current.to_string()),
        ("native_api", NATIVE_API.to_string()),
        ("install", install_id.to_string()),
    ];
    let mut unreachable = String::from("no updater endpoint names this channel");
    for origin in origins {
        let sent = client
            .get(format!("{origin}{path}"))
            .query(&query)
            .header(crate::install_id::HEADER, install_id)
            .timeout(CHECK_TIMEOUT)
            .send()
            .await;
        let response = match sent {
            Ok(response) => response,
            Err(e) => {
                unreachable = format!("{origin} unreachable: {e}");
                continue;
            }
        };
        let status = response.status().as_u16();
        let body = match response.bytes().await {
            Ok(body) => body,
            Err(e) => {
                unreachable = format!("{origin} unreachable: {e}");
                continue;
            }
        };
        let answer = verify::parse_answer(status, &body)
            .map_err(|why| format!("{origin} answered {status}: {why:?}"))?;
        return Ok((origin.clone(), answer));
    }
    Err(unreachable)
}

/// Download a zip, stopping as soon as it grows past what its manifest says
/// (or [`verify::MAX_ZIP_BYTES`]).
async fn download(url: &str, install_id: &str, zip_size: u64) -> Result<Vec<u8>, String> {
    let limit = zip_size.min(verify::MAX_ZIP_BYTES);
    let mut response = http_client()?
        .get(url)
        .header(crate::install_id::HEADER, install_id)
        .timeout(DOWNLOAD_TIMEOUT)
        .send()
        .await
        .map_err(|e| format!("downloading {url} failed: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("downloading {url} answered {}", response.status()));
    }
    if response.content_length().is_some_and(|n| n > limit) {
        return Err(format!("{url} is larger than its manifest says"));
    }
    let mut zip = Vec::with_capacity(usize::try_from(limit).unwrap_or(0));
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("downloading {url} failed: {e}"))?
    {
        if (zip.len() + chunk.len()) as u64 > limit {
            return Err(format!("{url} is larger than its manifest says"));
        }
        zip.extend_from_slice(&chunk);
    }
    Ok(zip)
}

fn inspect(
    dir: &Path,
    build: u64,
    channel: Channel,
) -> Result<startup::Inspection, startup::Rejection> {
    startup::inspect_dir(
        &dir.join(build.to_string()),
        build,
        channel,
        keys::public_key(channel).as_ref(),
    )
}

fn source(dir: &Path, build: Option<u64>) -> Source {
    match build {
        Some(build) => Source::Ota {
            build,
            root: dir.join(build.to_string()).join(super::SITE_DIR),
        },
        None => Source::Embedded,
    }
}

/// The build directories in the channel directory (names that are build numbers).
fn builds_on_disk(dir: &Path) -> Vec<u64> {
    std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .flatten()
                .filter_map(|e| e.file_name().to_str()?.parse().ok())
                .collect()
        })
        .unwrap_or_default()
}

/// The native updater's endpoints from `tauri.conf.json`: they name the channel
/// (`Channel::from_updater_endpoints`) and the update server's origins.
fn updater_endpoints<R: Runtime>(app: &AppHandle<R>) -> Vec<String> {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|u| u.get("endpoints"))
        .and_then(|e| e.as_array())
        .into_iter()
        .flatten()
        .filter_map(|e| e.as_str().map(str::to_string))
        .collect()
}

/// Give `build`, just served on probation, [`super::ACK_TIMEOUT`] to call `bundle_ack`.
fn start_ack_timer<R: Runtime>(app: &AppHandle<R>, build: u64) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(super::ACK_TIMEOUT).await;
        let _ = tauri::async_runtime::spawn_blocking(move || {
            app.state::<BundleHost>().missed_ack(&app, build);
        })
        .await;
    });
}

/// Reload the main window's page. `eval` keeps the webview, and with it the
/// WKWebView cookie store.
fn reload_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.eval("window.location.reload()");
    }
}

fn persist(dir: &Path, state: &BundleState, bad: &BTreeSet<u64>) -> bool {
    match state::save_bad(dir, bad).and_then(|()| state::save_state(dir, state)) {
        Ok(()) => true,
        Err(e) => {
            eprintln!("[bundle] saving the bundle state failed: {e}");
            false
        }
    }
}

fn start<R: Runtime>(app: &AppHandle<R>) -> Started {
    let resolver = app.asset_resolver();
    let builtin = resolver
        .get(super::BUILTIN_MANIFEST_ASSET.to_string())
        .map(|a| a.bytes);
    let mut started = Started {
        ota: None,
        builtin_build: BuiltinManifest::build_of(builtin.as_deref()),
        embedded: resolver
            .iter()
            .map(|(key, _)| key.trim_start_matches('/').to_string())
            .collect(),
        live: Mutex::new(Live {
            routes: Routes::embedded(),
            state: BundleState::default(),
            bad: BTreeSet::new(),
        }),
    };
    let Some(channel) = Channel::from_updater_endpoints(&updater_endpoints(app)) else {
        return started;
    };
    let dir = match app.path().app_data_dir() {
        Ok(data) => data.join("moduo").join("ota").join(channel.as_str()),
        Err(e) => {
            eprintln!("[bundle] no app data folder, serving the built-in UI: {e}");
            return started;
        }
    };

    let (state, bad) = (state::load_state(&dir), state::load_bad(&dir));
    let on_disk = builds_on_disk(&dir);
    let inspect = |b: u64| inspect(&dir, b, channel);
    let env = Env {
        builtin_build: started.builtin_build,
        native_api: NATIVE_API,
        inspect: &inspect,
    };
    let out = startup::select(&state, &bad, &on_disk, &env);
    for (build, why) in &out.rejections {
        eprintln!("[bundle] build {build} not served: {why:?}");
    }
    let changed = out.state != state || out.bad != bad;
    if changed && !persist(&dir, &out.state, &out.bad) {
        return started;
    }
    for build in &out.remove {
        let _ = std::fs::remove_dir_all(dir.join(build.to_string()));
    }
    if let (true, Some(build)) = (out.probation, out.serve) {
        start_ack_timer(app, build);
    }
    started.live = Mutex::new(Live {
        routes: Routes {
            active: source(&dir, out.serve),
            fallback: None,
        },
        state: out.state,
        bad: out.bad,
    });
    started.ota = Some((channel, dir));
    started
}

/// The `tauri` scheme handler, registered with
/// `Builder::register_asynchronous_uri_scheme_protocol("tauri", protocol)`.
pub fn protocol<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: tauri::http::Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let app = ctx.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        responder.respond(serve(&app, request.uri()));
    });
}

fn serve<R: Runtime>(app: &AppHandle<R>, uri: &Uri) -> Response<Vec<u8>> {
    let started = app.state::<BundleHost>().inner().started(app);
    let routes = started.live().routes.clone();
    let resolution = match AssetPath::parse(uri.path()) {
        Some(path) => resolve(&routes, &path, &started.embedded),
        None => Resolution::NotFound,
    };
    let (bytes, mime, csp) = match resolution {
        Resolution::NotFound => return status(StatusCode::NOT_FOUND),
        Resolution::Ota(file) if !inside_a_site(&file, &routes) => {
            eprintln!("[bundle] refused {}: it leaves the bundle", file.display());
            return status(StatusCode::NOT_FOUND);
        }
        Resolution::Ota(file) => match std::fs::read(&file) {
            Ok(bytes) => {
                let mime =
                    tauri::utils::mime_type::MimeType::parse(&bytes, &file.to_string_lossy());
                // The desktop runs `csp: null` (desktop-release.md), so this is None today;
                // if a policy is ever configured, OTA documents get it too (without the
                // build-time hashes Tauri injects into the built-in HTML).
                let csp = mime
                    .starts_with("text/html")
                    .then(|| app.config().app.security.csp.as_ref().map(|c| c.to_string()))
                    .flatten();
                (bytes, mime, csp)
            }
            Err(e) => {
                eprintln!("[bundle] reading {} failed: {e}", file.display());
                return status(StatusCode::INTERNAL_SERVER_ERROR);
            }
        },
        Resolution::Embedded(key) => match app.asset_resolver().get(key.as_str().to_string()) {
            Some(asset) => (asset.bytes, asset.mime_type, asset.csp_header),
            None => return status(StatusCode::NOT_FOUND),
        },
    };
    let mut response = Response::builder()
        .add_configured_headers(app.config().app.security.headers.as_ref())
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin(uri));
    if let Some(csp) = csp {
        response = response.header(header::CONTENT_SECURITY_POLICY, csp);
    }
    response
        .body(bytes)
        .unwrap_or_else(|_| status(StatusCode::INTERNAL_SERVER_ERROR))
}

/// True when `file`, with every symlink resolved, is still inside the `site/`
/// directory of the routes' OTA source it was resolved under.
fn inside_a_site(file: &Path, routes: &Routes) -> bool {
    [Some(&routes.active), routes.fallback.as_ref()]
        .into_iter()
        .flatten()
        .filter_map(|source| match source {
            Source::Ota { root, .. } if file.starts_with(root) => Some(root),
            _ => None,
        })
        .any(|root| match (std::fs::canonicalize(file), std::fs::canonicalize(root)) {
            (Ok(file), Ok(root)) => file.starts_with(root),
            _ => false,
        })
}

fn status(code: StatusCode) -> Response<Vec<u8>> {
    let mut response = Response::new(Vec::new());
    *response.status_mut() = code;
    response
}
