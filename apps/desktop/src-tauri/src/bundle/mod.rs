//! Over-the-air UI bundles (specs/ship-fast.md, track B; SF-3).
//!
//! The shell overrides Tauri's own `tauri` scheme, so the UI keeps the
//! `tauri://localhost` origin (Windows: `http(s)://tauri.localhost`) and with it
//! localStorage, IndexedDB and cookies. Requests are served from the active OTA
//! bundle directory when one is active, else from the files built into the app
//! (through the public `AppHandle::asset_resolver()`; Tauri keeps its own
//! protocol handler private, and we don't fork Tauri).
//!
//! On-disk layout, in the app data folder (never the cache folder, which the OS
//! may purge):
//!
//! ```text
//! <app data>/moduo/ota/<channel>/
//!   state.json            which build is active, previous, pending, acknowledged
//!   bad-builds.json       builds that failed their health check; never served again
//!   <build>/manifest.json the signed manifest, byte for byte as published
//!   <build>/manifest.sig  base64 ed25519 signature over manifest.json
//!   <build>/complete.json completion record: every extracted file and its size
//!   <build>/site/         the UI files, served at the origin's root
//! ```
//!
//! SF-3 serves and health-checks bundles; downloading and verifying a new one is
//! SF-5, publishing is SF-4.

pub mod channel;
pub mod completion;
pub mod host;
pub mod install;
pub mod keys;
pub mod manifest;
pub mod resolver;
pub mod startup;
pub mod state;
pub mod verify;

pub use channel::Channel;

/// The served UI files inside a build directory.
pub const SITE_DIR: &str = "site";
/// The signed manifest inside a build directory.
pub const MANIFEST_FILE: &str = "manifest.json";
/// The detached signature of `manifest.json` inside a build directory.
pub const SIGNATURE_FILE: &str = "manifest.sig";
/// The completion record inside a build directory.
pub const COMPLETION_FILE: &str = "complete.json";
/// The channel's bundle state, beside the build directories.
pub const STATE_FILE: &str = "state.json";
/// The channel's bad builds, beside the build directories.
pub const BAD_BUILDS_FILE: &str = "bad-builds.json";
/// The built-in UI's own manifest, an embedded asset (`{ build, version, gitSha, minNativeApi }`).
pub const BUILTIN_MANIFEST_ASSET: &str = "bundle-manifest.json";

/// How long a newly loaded, never-acknowledged bundle has to call `bundle_ack`.
pub const ACK_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);
/// Launches in a row a never-acknowledged bundle may fail before it is marked bad.
pub const MAX_UNACKED_LAUNCHES: u32 = 2;
