//! The completion record written beside a bundle once its archive is fully
//! extracted and verified (SF-5 writes it). It lists every file and its size,
//! so startup can tell a bundle that lost files since (an OS cleanup, a crash
//! mid-extract) from an intact one.

use std::path::Path;

use serde::{Deserialize, Serialize};

use super::startup::Rejection;

/// One extracted file, relative to the bundle's `site/` directory, `/`-separated.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct BundleFile {
    pub path: String,
    pub size: u64,
}

/// `complete.json`: `{ "build": <u64>, "files": [{ "path", "size" }, …] }`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CompletionRecord {
    pub build: u64,
    pub files: Vec<BundleFile>,
}

impl CompletionRecord {
    /// Parse a record; `None` when it is malformed or truncated.
    pub fn parse(bytes: &[u8]) -> Option<CompletionRecord> {
        serde_json::from_slice(bytes).ok()
    }

    /// The record's on-disk bytes (JSON that [`CompletionRecord::parse`] reads back).
    pub fn render(&self) -> Vec<u8> {
        serde_json::to_vec(self).unwrap_or_default()
    }

    /// Check the record against the extracted files under `site`:
    /// - `Err(Rejection::ExtractionIncomplete)` when it lists no `index.html`,
    ///   or lists a path that isn't a plain relative path (empty, absolute,
    ///   a `.` or `..` segment, a backslash or a NUL);
    /// - `Err(Rejection::FilesMissing)` when a listed file is missing, isn't a
    ///   regular file, or its size differs from the record.
    pub fn check(&self, site: &Path) -> Result<(), Rejection> {
        if !self.files.iter().any(|f| f.path == "index.html")
            || !self.files.iter().all(|f| is_plain_path(&f.path))
        {
            return Err(Rejection::ExtractionIncomplete);
        }
        for f in &self.files {
            match std::fs::symlink_metadata(site.join(&f.path)) {
                Ok(m) if m.is_file() && m.len() == f.size => {}
                _ => return Err(Rejection::FilesMissing),
            }
        }
        Ok(())
    }
}

/// A plain relative `/`-separated path: not empty, no `.` or `..` or empty
/// segment (so not absolute), no backslash and no NUL. The completion record
/// and the unpacker (`install::extract`) hold bundle paths to it.
pub fn is_plain_path(p: &str) -> bool {
    !p.contains(['\\', '\0']) && p.split('/').all(|s| !s.is_empty() && s != "." && s != "..")
}

#[cfg(test)]
#[path = "completion.test.rs"]
mod tests;
