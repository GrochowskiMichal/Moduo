//! Checking an update offer before it is downloaded, and the download before it is applied
//! (specs/native-distribution.md, AC4). Pure: the network is ND-6's.
//!
//! The update server (ND-4) answers `GET /native/<channel>/<target>/<arch>?build=&install=`
//! with 204 or `{status:"update", build, version, manifest, signature, url}`.

use std::collections::BTreeSet;
use std::fmt;

use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::keys;
use crate::manifest::Manifest;
use crate::Channel;

/// The largest update zip the app accepts.
pub const MAX_FILE_BYTES: u64 = 512 * 1024 * 1024;

/// An `update` answer from the update server.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Offer {
    pub build: u64,
    pub version: String,
    /// Where the zip downloads from.
    pub url: String,
    /// `manifest-<arch>.json`'s exact text, as signed.
    pub manifest: String,
    /// Standard base64 of the ed25519 signature over `manifest`.
    pub signature: String,
}

/// Why an offer or a download is refused.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The channel's key set is empty: nothing can verify.
    NoKey,
    /// No key in the channel's set signed the manifest's exact bytes.
    BadSignature,
    /// The signed text isn't a canonical native manifest, or names a key other than its signer.
    BadManifest,
    WrongChannel,
    WrongTarget,
    WrongArch,
    /// The offer's build or version differ from the signed manifest's.
    OfferMismatch,
    /// This install rolled the build back before.
    MarkedBad,
    /// Not newer than the running build (never a downgrade).
    NotNewer,
    /// The URL isn't exactly the update server's `/download/native/<channel>/builds/<build>/<file>`.
    BadUrl,
    /// The file, or the manifest's size, is over [`MAX_FILE_BYTES`].
    TooLarge,
    SizeMismatch,
    ChecksumMismatch,
}

impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Debug::fmt(self, f)
    }
}

impl std::error::Error for Refusal {}

/// What an offer is checked against.
pub struct Context<'a> {
    pub channel: Channel,
    /// The channel's trusted keys: `keys::channel_keys` in the app, injected in tests.
    pub keys: &'a [(&'a str, [u8; 32])],
    pub target: &'a str,
    pub arch: &'a str,
    /// The build this app runs now.
    pub current_build: u64,
    /// Builds this install rolled back.
    pub bad: &'a BTreeSet<u64>,
    /// The origin the check was sent to (`https://updates.moduo.app`); the zip must come from it.
    pub server_origin: &'a str,
}

/// Check an offer before downloading, refusing in this order: the channel has no key
/// (`NoKey`); no key in its set signed `offer.manifest`'s exact bytes (`BadSignature`); the
/// text isn't a canonical manifest naming its signer's key id (`BadManifest`); its channel,
/// target, arch (`WrongChannel`, `WrongTarget`, `WrongArch`); the offer's build and version
/// equal the manifest's (`OfferMismatch`); the build isn't one this install rolled back
/// (`MarkedBad`) and is newer than the running one (`NotNewer`); the URL is exactly the
/// server's own path for it (`BadUrl`); the file it names is within [`MAX_FILE_BYTES`]
/// (`TooLarge`, so nothing that big is downloaded). Returns the verified manifest. The
/// download must still stop at `manifest.size` bytes and pass [`verify_download`].
///
/// The signature is checked before the manifest is parsed, so nothing unsigned is read.
pub fn verify_offer(ctx: &Context<'_>, offer: &Offer) -> Result<Manifest, Refusal> {
    if ctx.keys.is_empty() {
        return Err(Refusal::NoKey);
    }
    let (signer, _) = ctx
        .keys
        .iter()
        .find(|(_, public)| {
            keys::verify(
                public,
                offer.manifest.as_bytes(),
                offer.signature.as_bytes(),
            )
        })
        .ok_or(Refusal::BadSignature)?;
    let manifest = Manifest::parse(offer.manifest.as_bytes()).ok_or(Refusal::BadManifest)?;
    if manifest.key_id != *signer {
        return Err(Refusal::BadManifest);
    }
    if manifest.channel != ctx.channel.as_str() {
        return Err(Refusal::WrongChannel);
    }
    if manifest.target != ctx.target {
        return Err(Refusal::WrongTarget);
    }
    if manifest.arch != ctx.arch {
        return Err(Refusal::WrongArch);
    }
    if (manifest.build, manifest.version.as_str()) != (offer.build, offer.version.as_str()) {
        return Err(Refusal::OfferMismatch);
    }
    if ctx.bad.contains(&manifest.build) {
        return Err(Refusal::MarkedBad);
    }
    if manifest.build <= ctx.current_build {
        return Err(Refusal::NotNewer);
    }
    if offer.url != download_url(ctx.server_origin, ctx.channel, &manifest) {
        return Err(Refusal::BadUrl);
    }
    if manifest.size > MAX_FILE_BYTES {
        return Err(Refusal::TooLarge);
    }
    Ok(manifest)
}

/// Where the update server serves a build's file.
fn download_url(origin: &str, channel: Channel, m: &Manifest) -> String {
    format!(
        "{origin}/download/native/{}/builds/{}/{}",
        channel.as_str(),
        m.build,
        m.file
    )
}

/// Check a downloaded file against its verified manifest: size first (`TooLarge` above
/// [`MAX_FILE_BYTES`], else `SizeMismatch`), then sha256 (`ChecksumMismatch`).
pub fn verify_file(bytes: &[u8], manifest: &Manifest) -> Result<(), Refusal> {
    verify_download(bytes.len() as u64, &Sha256::digest(bytes).into(), manifest)
}

/// [`verify_file`] for a file hashed while it streamed to disk: its size and sha256.
/// The manifest's hex must be lowercase.
pub fn verify_download(size: u64, sha256: &[u8; 32], manifest: &Manifest) -> Result<(), Refusal> {
    if size > MAX_FILE_BYTES || manifest.size > MAX_FILE_BYTES {
        return Err(Refusal::TooLarge);
    }
    if size != manifest.size {
        return Err(Refusal::SizeMismatch);
    }
    let digest: String = sha256.iter().map(|b| format!("{b:02x}")).collect();
    if digest != manifest.sha256 {
        return Err(Refusal::ChecksumMismatch);
    }
    Ok(())
}
