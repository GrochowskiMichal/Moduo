//! Which file answers a `tauri://localhost/<path>` request. Pure: the protocol
//! handler (`host.rs`) reads what this decides.
//!
//! Shape after Macro's `bundle_routes.rs` / `asset_service.rs`: one snapshot of
//! `{ active, fallback }`. `fallback` is the generation that was active before a
//! live switch, kept so an open document's lazy chunks (hashed files) still load
//! until it reloads.

use std::path::{Path, PathBuf};

/// Where a generation of UI files comes from.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Source {
    /// The files built into the app, served through `AppHandle::asset_resolver()`.
    Embedded,
    /// An OTA bundle; `root` is its `site/` directory.
    Ota { build: u64, root: PathBuf },
}

/// The routing snapshot the protocol handler reads on every request.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Routes {
    pub active: Source,
    pub fallback: Option<Source>,
}

impl Routes {
    /// Serve the built-in files, with no fallback.
    pub fn embedded() -> Routes {
        Routes { active: Source::Embedded, fallback: None }
    }
}

/// A request path made safe to join under a bundle root: percent-decoded,
/// relative, `/`-separated, never empty.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct AssetPath(String);

impl AssetPath {
    /// Parse a request URI's path (no query or fragment).
    /// - `""` and `"/"` are `index.html`; a trailing `/` is dropped (`"/a/"` → `a`).
    /// - Percent-escapes are decoded first (`%20` → space); a bad escape or
    ///   non-UTF-8 result is `None`.
    /// - `None` for any `.` or `..` segment, an empty segment (`a//b`), a
    ///   backslash, a NUL, or a `:` (no drive letters or schemes).
    pub fn parse(uri_path: &str) -> Option<AssetPath> {
        todo!()
    }

    /// `index.html`, the document every route loads.
    pub fn entrypoint() -> AssetPath {
        AssetPath("index.html".to_string())
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    pub fn is_entrypoint(&self) -> bool {
        self.0 == "index.html"
    }

    /// True when the last segment has a file extension (`app.1a2b.js`), so it
    /// names a file rather than a client-side route (`tasks`, `notes/today`).
    /// A leading dot alone (`.well-known`) is not an extension.
    pub fn has_extension(&self) -> bool {
        todo!()
    }

    /// The file under `root`.
    pub fn under(&self, root: &Path) -> PathBuf {
        todo!()
    }
}

/// What answers a request.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Resolution {
    /// Read this file from disk.
    Ota(PathBuf),
    /// Read this key from the built-in files.
    Embedded(AssetPath),
    /// 404.
    NotFound,
}

/// What the resolver may ask about the world.
pub trait Lookup {
    /// A regular file exists at `path`.
    fn file_exists(&self, path: &Path) -> bool;
    /// The built-in files contain exactly `key` (no `index.html` fallback).
    fn embedded_has(&self, key: &AssetPath) -> bool;
}

/// Resolve `path` against `routes`:
///
/// - **Active OTA:** its own file when present. Otherwise:
///   - an extensionless path (a client-side route) gets the active `index.html`;
///   - `index.html` itself is `NotFound` (a new document must never load an
///     older generation's entry point: it would acknowledge the wrong build);
///   - any other file falls back to `fallback` (an OTA fallback's file when it
///     has it, an embedded fallback's key when the built-in files have it),
///     else `NotFound`.
/// - **Active embedded:** the built-in key when present; an extensionless path
///   gets the built-in `index.html`; any other file falls back to an OTA
///   `fallback`'s file when it has it, else `NotFound`.
pub fn resolve(routes: &Routes, path: &AssetPath, lookup: &impl Lookup) -> Resolution {
    todo!()
}

#[cfg(test)]
#[path = "resolver.test.rs"]
mod tests;
