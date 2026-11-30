//! The signed OTA manifest and the built-in UI's own manifest.

use serde::{Deserialize, Serialize};

/// The `kind` every OTA manifest carries, so no other signed JSON passes as one.
pub const MANIFEST_KIND: &str = "moduo-ota-bundle";
/// The manifest schema this shell understands.
pub const MANIFEST_SCHEMA: u32 = 1;

/// `manifest.json` of an OTA bundle, signed per channel (SF-4 writes it):
/// `{kind, schema, channel, build, version, gitSha, minNativeApi, zipSha256, zipSize}`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub kind: String,
    pub schema: u32,
    pub channel: String,
    /// Epoch seconds at bundle build; monotonic per channel.
    pub build: u64,
    /// The UI version shown in About (the web release's version).
    pub version: String,
    pub git_sha: String,
    /// The lowest `NATIVE_API` the bundle runs on.
    pub min_native_api: u32,
    pub zip_sha256: String,
    pub zip_size: u64,
}

impl Manifest {
    /// Parse a manifest. `None` when the JSON doesn't parse, a field is missing,
    /// `kind` isn't [`MANIFEST_KIND`] or `schema` isn't [`MANIFEST_SCHEMA`].
    pub fn parse(bytes: &[u8]) -> Option<Manifest> {
        let m: Manifest = serde_json::from_slice(bytes).ok()?;
        (m.kind == MANIFEST_KIND && m.schema == MANIFEST_SCHEMA).then_some(m)
    }
}

/// The built-in UI's `bundle-manifest.json` (unsigned: it ships inside the
/// signed app). Only `build` matters to startup.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuiltinManifest {
    pub build: u64,
    #[serde(default)]
    pub version: String,
}

impl BuiltinManifest {
    /// The built-in UI's build number; 0 when the manifest is missing or
    /// doesn't parse (a build from before SF-4), so any valid OTA bundle is newer.
    pub fn build_of(bytes: Option<&[u8]>) -> u64 {
        bytes
            .and_then(|b| serde_json::from_slice::<BuiltinManifest>(b).ok())
            .map_or(0, |m| m.build)
    }
}

#[cfg(test)]
#[path = "manifest.test.rs"]
mod tests;
