//! The Tauri side of OTA bundles: the `tauri` scheme override, startup, the
//! routing state, `bundle_ack` and the 30-second health timer.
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
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};

use tauri::http::{header, Response, StatusCode, Uri};
use tauri::utils::config::HeaderAddition;
use tauri::{AppHandle, Manager, Runtime, UriSchemeContext, UriSchemeResponder};

use super::manifest::BuiltinManifest;
use super::resolver::{resolve, AssetPath, Lookup, Resolution, Routes, Source};
use super::startup::{self, Env};
use super::state::{self, BundleState};
use super::{keys, Channel};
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

/// Managed state behind the scheme handler and `bundle_ack`.
#[derive(Default)]
pub struct BundleHost {
    started: OnceLock<Started>,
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
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.eval("window.location.reload()");
        }
    }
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
    let endpoints = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|u| u.get("endpoints"))
        .and_then(|e| e.as_array());
    let endpoints: Vec<&str> = endpoints
        .into_iter()
        .flatten()
        .filter_map(|e| e.as_str())
        .collect();
    let Some(channel) = Channel::from_updater_endpoints(&endpoints) else {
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
    let on_disk: Vec<u64> = std::fs::read_dir(&dir)
        .map(|entries| {
            entries
                .flatten()
                .filter_map(|e| e.file_name().to_str()?.parse().ok())
                .collect()
        })
        .unwrap_or_default();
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
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(super::ACK_TIMEOUT).await;
            let _ = tauri::async_runtime::spawn_blocking(move || {
                app.state::<BundleHost>().missed_ack(&app, build);
            })
            .await;
        });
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
