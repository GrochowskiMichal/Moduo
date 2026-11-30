//! Checking a bundle offer from the update server before anything is
//! downloaded or applied (SF-5, AC8). Pure: `host.rs` does the network.
//!
//! The update server (`infra/update-server`, SF-4) answers
//! `GET /desktop/<channel>/bundle/<target>/<arch>?build=&native_api=&install=` with
//! 204 (nothing), `{status:"clear"}` (the running build was revoked),
//! `{status:"native_update_required", build, minNativeApi}`, or
//! `{status:"update", build, version, minNativeApi, url, manifest, signature}`.

use std::collections::BTreeSet;

use serde::Deserialize;

use super::manifest::Manifest;
use super::Channel;

/// The largest bundle.zip the shell downloads.
pub const MAX_ZIP_BYTES: u64 = 200 * 1024 * 1024;

/// An `update` answer.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Offer {
    pub build: u64,
    pub version: String,
    pub min_native_api: u32,
    pub url: String,
    /// `manifest.json`'s exact text, as signed.
    pub manifest: String,
    /// Standard base64 of the ed25519 signature over `manifest`.
    pub signature: String,
}

/// What a bundle check answered.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Answer {
    /// 204: nothing new.
    None,
    /// The running build was revoked: go back to the built-in UI.
    Clear,
    /// A newer bundle exists, but this shell is too old for it.
    NativeUpdateRequired { min_native_api: u32 },
    Update(Offer),
}

/// Why an answer or an offer is refused.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// A status other than 200/204, or a body that isn't one of the answers.
    BadAnswer,
    /// No public key for the channel in this shell.
    NoKey,
    BadSignature,
    /// The signed manifest isn't a valid manifest.
    BadManifest,
    WrongChannel,
    /// The offer's build, version or minNativeApi differ from the signed manifest's.
    OfferMismatch,
    /// Not newer than what this install runs.
    NotNewer,
    NeedsNewerNative,
    MarkedBad,
    /// The zip URL isn't the update server's own `/download/desktop/<channel>/bundles/<build>/bundle.zip`.
    BadUrl,
    /// The zip is bigger than [`MAX_ZIP_BYTES`] or than the manifest says.
    TooLarge,
    SizeMismatch,
    ChecksumMismatch,
}

/// What an offer is checked against.
pub struct Context<'a> {
    pub channel: Channel,
    pub key: Option<&'a [u8; 32]>,
    /// The build this install runs now: the active OTA build, else the built-in one.
    pub current_build: u64,
    pub native_api: u32,
    pub bad: &'a BTreeSet<u64>,
    /// The origin the check was sent to (`https://updates.moduo.app`); the zip must come from it.
    pub server_origin: &'a str,
}

/// Read a check's HTTP status and body. 204 → `None`; 200 with a known
/// `status` → its answer; anything else → `Err(BadAnswer)`.
pub fn parse_answer(status: u16, body: &[u8]) -> Result<Answer, Refusal> {
    todo!()
}

/// Check an offer before downloading, in this order: a key exists (`NoKey`);
/// the signature verifies over `offer.manifest`'s exact bytes (`BadSignature`);
/// it parses (`BadManifest`); its channel (`WrongChannel`); the offer's
/// build, version and minNativeApi equal the manifest's (`OfferMismatch`);
/// the build isn't bad (`MarkedBad`), is newer than `current_build`
/// (`NotNewer`), and its minNativeApi is met (`NeedsNewerNative`); the URL is
/// exactly `<server_origin>/download/desktop/<channel>/bundles/<build>/bundle.zip`
/// (`BadUrl`). Returns the verified manifest.
pub fn verify_offer(offer: &Offer, ctx: &Context<'_>) -> Result<Manifest, Refusal> {
    todo!()
}

/// Check the downloaded zip against the verified manifest: size first
/// (`TooLarge` above [`MAX_ZIP_BYTES`], else `SizeMismatch`), then sha256
/// (`ChecksumMismatch`; the manifest's hex is lowercase).
pub fn verify_zip(zip: &[u8], manifest: &Manifest) -> Result<(), Refusal> {
    todo!()
}

#[cfg(test)]
#[path = "verify.test.rs"]
mod tests;
