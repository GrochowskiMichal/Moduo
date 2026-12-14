//! The signed manifest a native build ships with, one per arch.

use serde::{Deserialize, Serialize};

/// The `kind` every native manifest carries, so no other signed JSON (an OTA bundle's
/// `moduo-ota-bundle` manifest, say) passes as one.
pub const MANIFEST_KIND: &str = "moduo-native-app";
/// The manifest schema this app understands.
pub const MANIFEST_SCHEMA: u32 = 1;

/// `manifest-<arch>.json`, written and signed by `scripts/release/native-manifest.ts`:
/// `{kind, schema, channel, target, arch, build, version, gitSha, file, size, sha256, minOs,
/// keyId}`, in that key order and without whitespace. The field order here is that order,
/// so [`Manifest::canonical`] writes the exact bytes that were signed.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Manifest {
    pub kind: String,
    pub schema: u32,
    /// `staging` or `production`.
    pub channel: String,
    /// The update server's target (`darwin`).
    pub target: String,
    /// `aarch64` or `x86_64`.
    pub arch: String,
    /// The commit time in epoch seconds; orders updates (never a downgrade).
    pub build: u64,
    /// The version shown to people (CalVer, `-rc.<run>` on staging).
    pub version: String,
    pub git_sha: String,
    /// The update zip's file name: one plain path segment.
    pub file: String,
    /// The zip's size in bytes.
    pub size: u64,
    /// The zip's sha256, 64 lowercase hex characters.
    pub sha256: String,
    /// The lowest macOS the build runs on (`13.0`).
    pub min_os: String,
    /// The id of the key that signed this manifest (`keys::key_id`).
    pub key_id: String,
}

impl Manifest {
    /// Parse a manifest's exact bytes. `None` unless they are a manifest's canonical JSON
    /// (no other order, spacing or field), `kind` and `schema` are this app's, and every
    /// field is well formed, by the same rules as `native-manifest.ts`: a known channel, a
    /// positive build and size, a version of printable ASCII without quotes or backslashes
    /// (so neither side escapes anything), a 7-40 hex git sha, a plain file name, a lowercase
    /// hex sha256, a dotted macOS version and an 8-hex key id.
    pub fn parse(bytes: &[u8]) -> Option<Manifest> {
        let m: Manifest = serde_json::from_slice(bytes).ok()?;
        let well_formed = m.kind == MANIFEST_KIND
            && m.schema == MANIFEST_SCHEMA
            && crate::Channel::parse(&m.channel).is_some()
            && is_name(&m.target)
            && is_name(&m.arch)
            && m.build > 0
            && is_version(&m.version)
            && (7..=40).contains(&m.git_sha.len())
            && is_lower_hex(&m.git_sha, m.git_sha.len())
            && is_file_name(&m.file)
            && m.size > 0
            && is_lower_hex(&m.sha256, 64)
            && is_os_version(&m.min_os)
            && is_lower_hex(&m.key_id, 8);
        (well_formed && m.canonical().as_bytes() == bytes).then_some(m)
    }

    /// The canonical JSON: the field order above, no whitespace (what TypeScript's
    /// `canonicalNativeManifest` writes).
    pub fn canonical(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }
}

/// A target or arch: lowercase letters, digits and `_`.
fn is_name(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

/// One plain path segment, as the update server's file names are: no `/`, no leading dot.
fn is_file_name(s: &str) -> bool {
    (1..=128).contains(&s.len())
        && !s.starts_with('.')
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

/// Printable ASCII without `"` or `\\`, 1 to 64 characters.
fn is_version(s: &str) -> bool {
    (1..=64).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_graphic() && b != b'"' && b != b'\\')
}

/// `13`, `13.0` or `13.0.1`: one to three dot-separated numbers of up to 3 digits.
fn is_os_version(s: &str) -> bool {
    let parts: Vec<&str> = s.split('.').collect();
    parts.len() <= 3
        && parts
            .iter()
            .all(|p| (1..=3).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_digit()))
}

fn is_lower_hex(s: &str, len: usize) -> bool {
    s.len() == len && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}
