//! The Tauri side of OTA bundles: the `tauri` scheme override, startup, the
//! routing state, `bundle_ack` and the 30-second health timer.
//!
//! Tauri creates the config's windows *before* `setup()` runs, so the first
//! `tauri://localhost/` request can arrive before setup. [`BundleHost`] is
//! therefore managed on the builder (`.manage(BundleHost::default())`) and
//! starts itself on first use, from whichever comes first: a request or setup.
//! Startup does file I/O, so it never runs on the main thread: the protocol
//! handler answers from a blocking task.
//!
//! What the handler must keep from Tauri's own (`tauri::protocol::tauri`, which
//! is private): the `Content-Type` (the built-in asset's MIME type; for OTA
//! files, `tauri::utils::mime_type::MimeType::parse`), the built-in asset's
//! `Content-Security-Policy` header when it has one, and
//! `Access-Control-Allow-Origin` set to the window origin (`tauri://localhost`,
//! or `http://tauri.localhost` on Windows). It never serves outside a bundle's
//! `site/` directory ([`super::resolver::AssetPath`]).

use tauri::{AppHandle, Runtime, UriSchemeContext, UriSchemeResponder};

/// Managed state behind the scheme handler and `bundle_ack`.
#[derive(Default)]
pub struct BundleHost {
    // Implementation-defined: started once (e.g. a `OnceLock`), then the
    // channel, its directory, the built-in build, the embedded asset keys, the
    // routing snapshot and the persisted state.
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
        todo!()
    }

    /// `bundle_ack(build)` from the page: record it when `build` is the active
    /// OTA build (persisting the state) and stop its timer. True when recorded.
    pub fn ack<R: Runtime>(&self, app: &AppHandle<R>, build: u64) -> bool {
        todo!()
    }
}

/// The `tauri` scheme handler, registered with
/// `Builder::register_asynchronous_uri_scheme_protocol("tauri", protocol)`.
pub fn protocol<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: tauri::http::Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    todo!()
}
