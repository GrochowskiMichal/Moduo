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

/// Extensions the web build emits or serves as files.
const FILE_EXTENSIONS: &[&str] = &[
    "js", "mjs", "cjs", "css", "map", "json", "webmanifest", "html", "htm", "txt", "xml",
    "ico", "png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "woff", "woff2", "ttf", "otf",
    "eot", "wasm", "mp3", "mp4", "webm", "wav", "ogg", "pdf", "md",
];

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
        let decoded = percent_decode(uri_path)?;
        let path = decoded.strip_prefix('/').unwrap_or(&decoded);
        let path = path.strip_suffix('/').unwrap_or(path);
        if path.is_empty() {
            return Some(AssetPath::entrypoint());
        }
        let unsafe_segment = path.split('/').any(|s| s.is_empty() || s == "." || s == "..");
        if unsafe_segment || path.contains(['\\', '\0', ':']) {
            return None;
        }
        Some(AssetPath(path.to_string()))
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

    /// True when the last segment ends in a web file extension (`app.1a2b.js`,
    /// `manifest.webmanifest`), so it names a file rather than a client-side
    /// route (`tasks`, `notes/today`). Only known extensions count: a route
    /// whose last segment has a dot (`/book/jane.doe`) still gets `index.html`,
    /// as it did under Tauri's own handler. A leading dot alone (`.well-known`)
    /// is not an extension.
    pub fn has_extension(&self) -> bool {
        let name = self.0.rsplit('/').next().unwrap_or_default();
        match name.rfind('.') {
            Some(i) if i > 0 => FILE_EXTENSIONS.contains(&name[i + 1..].to_ascii_lowercase().as_str()),
            _ => false,
        }
    }

    /// The file under `root`.
    pub fn under(&self, root: &Path) -> PathBuf {
        self.0.split('/').fold(root.to_path_buf(), |dir, segment| dir.join(segment))
    }
}

/// Decode `%XX` escapes; `None` for a bad escape or a non-UTF-8 result.
fn percent_decode(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = bytes.get(i + 1..i + 3).filter(|h| h.iter().all(u8::is_ascii_hexdigit))?;
            out.push(u8::from_str_radix(std::str::from_utf8(hex).ok()?, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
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
    let serve = |source: &Source| match source {
        Source::Ota { root, .. } => {
            let file = path.under(root);
            lookup.file_exists(&file).then_some(Resolution::Ota(file))
        }
        Source::Embedded => lookup.embedded_has(path).then(|| Resolution::Embedded(path.clone())),
    };
    if let Some(found) = serve(&routes.active) {
        return found;
    }
    if !path.has_extension() {
        return resolve(routes, &AssetPath::entrypoint(), lookup);
    }
    if path.is_entrypoint() {
        return Resolution::NotFound;
    }
    routes.fallback.as_ref().and_then(serve).unwrap_or(Resolution::NotFound)
}

#[cfg(test)]
#[path = "resolver.test.rs"]
mod tests;
