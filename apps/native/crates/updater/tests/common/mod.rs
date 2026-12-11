//! What the updater's check and download tests share: signed offers made with a throwaway key,
//! a fake update server (the transport) and a fake Mac (extract, codesign). Nothing here
//! touches the network or a real app.
#![allow(dead_code)]

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine as _;
use ed25519_dalek::{Signer as _, SigningKey};
use moduo_updater::keys::{self, TrustedKey};
use moduo_updater::{
    Answer, Body, Channel, Manifest, NetError, Offer, Platform, Settings, Transport, MANIFEST_KIND,
    MANIFEST_SCHEMA,
};
use sha2::{Digest, Sha256};
use tokio::time::Instant;

pub const ORIGIN: &str = "https://updates.example";
pub const ZIP: &[u8] = b"moduo native update zip, build 200";
pub const BUNDLE_NAME: &str = "Moduo Native.app";

fn signing_key() -> SigningKey {
    SigningKey::from_bytes(&[7; 32])
}

/// The one key the tests trust (leaked: `Settings` takes the app's static key sets).
pub fn trusted() -> &'static [TrustedKey] {
    let public = signing_key().verifying_key().to_bytes();
    let id: &'static str = Box::leak(keys::key_id(&public).into_boxed_str());
    Box::leak(vec![(id, public)].into_boxed_slice())
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// A valid staging manifest for darwin/aarch64 describing `zip` at `build`.
pub fn manifest_for(build: u64, zip: &[u8]) -> Manifest {
    Manifest {
        kind: MANIFEST_KIND.to_owned(),
        schema: MANIFEST_SCHEMA,
        channel: "staging".to_owned(),
        target: "darwin".to_owned(),
        arch: "aarch64".to_owned(),
        build,
        version: format!("2026.1211.0-rc.{build}"),
        git_sha: "0123abcd".to_owned(),
        file: "Moduo-Native_aarch64.zip".to_owned(),
        size: zip.len() as u64,
        sha256: hex(&Sha256::digest(zip)),
        min_os: "13.0".to_owned(),
        key_id: trusted()[0].0.to_owned(),
    }
}

/// The server's offer of `m`, signed with the trusted key.
pub fn offer_for(m: &Manifest) -> Offer {
    let text = m.canonical();
    let signature = signing_key().sign(text.as_bytes()).to_bytes();
    Offer {
        build: m.build,
        version: m.version.clone(),
        url: format!(
            "{ORIGIN}/download/native/{}/builds/{}/{}",
            m.channel, m.build, m.file
        ),
        manifest: text,
        signature: base64::engine::general_purpose::STANDARD.encode(signature),
    }
}

/// An offer of build 200 of [`ZIP`].
pub fn good_offer() -> Offer {
    offer_for(&manifest_for(200, ZIP))
}

/// Settings for a staging app at build 100, installed at `<dir>/Moduo Native.app`.
pub fn settings(dir: &Path) -> Settings {
    let bundle = dir.join(BUNDLE_NAME);
    std::fs::create_dir_all(bundle.join("Contents/MacOS")).unwrap();
    Settings {
        server: ORIGIN.to_owned(),
        channel: Channel::Staging,
        keys: trusted(),
        arch: "aarch64".to_owned(),
        current_build: 100,
        install_id: "abc".to_owned(),
        bundle,
        data_dir: Some(dir.join("data")),
    }
}

/// Download bodies: chunks as they arrive, then the end (or an error).
pub struct Chunks(pub VecDeque<Result<Vec<u8>, NetError>>);

impl Chunks {
    pub fn of(chunks: Vec<Result<Vec<u8>, NetError>>) -> Chunks {
        Chunks(chunks.into())
    }
}

impl Body for Chunks {
    async fn chunk(&mut self) -> Result<Option<Vec<u8>>, NetError> {
        match self.0.pop_front() {
            Some(Ok(bytes)) => Ok(Some(bytes)),
            Some(Err(err)) => Err(err),
            None => Ok(None),
        }
    }
}

#[derive(Default)]
pub struct FakeServer {
    /// Answers to checks, oldest first; once empty, every check is 204.
    pub answers: Mutex<VecDeque<Result<Answer, NetError>>>,
    /// What each download sends.
    pub body: Mutex<Vec<Result<Vec<u8>, NetError>>>,
    /// The (fake) time each check was asked, and its URL.
    pub checks: Mutex<Vec<(Instant, String)>>,
    pub downloads: Mutex<Vec<String>>,
    /// How long a check takes to answer.
    pub delay: Mutex<Duration>,
    in_flight: AtomicUsize,
    pub most_at_once: AtomicUsize,
}

/// The fake update server; clones share it, so a test keeps one to look at.
#[derive(Clone, Default)]
pub struct Fake(pub Arc<FakeServer>);

impl Fake {
    pub fn answering(answers: Vec<Result<Answer, NetError>>) -> Fake {
        let fake = Fake::default();
        *fake.0.answers.lock().unwrap() = answers.into();
        fake
    }

    pub fn with_body(self, chunks: Vec<Result<Vec<u8>, NetError>>) -> Fake {
        *self.0.body.lock().unwrap() = chunks;
        self
    }

    pub fn check_count(&self) -> usize {
        self.0.checks.lock().unwrap().len()
    }

    pub fn download_count(&self) -> usize {
        self.0.downloads.lock().unwrap().len()
    }
}

impl Transport for Fake {
    type Body = Chunks;

    async fn check(&self, url: &str) -> Result<Answer, NetError> {
        let s = &self.0;
        s.checks
            .lock()
            .unwrap()
            .push((Instant::now(), url.to_owned()));
        let now = s.in_flight.fetch_add(1, Ordering::SeqCst) + 1;
        s.most_at_once.fetch_max(now, Ordering::SeqCst);
        let delay = *s.delay.lock().unwrap();
        if !delay.is_zero() {
            tokio::time::sleep(delay).await;
        }
        s.in_flight.fetch_sub(1, Ordering::SeqCst);
        let next = s.answers.lock().unwrap().pop_front();
        next.unwrap_or(Ok(Answer::NoUpdate))
    }

    async fn download(&self, url: &str) -> Result<Chunks, NetError> {
        self.0.downloads.lock().unwrap().push(url.to_owned());
        Ok(Chunks::of(self.0.body.lock().unwrap().clone()))
    }
}

/// A fake Mac: `extract` makes `<into>/Moduo Native.app` holding the zip's bytes, and the
/// signature and team answers are set per test.
#[derive(Clone)]
pub struct FakeMac {
    pub signature_ok: bool,
    /// The running app's team (None: signed ad hoc).
    pub running_team: Option<String>,
    pub staged_team: Option<String>,
    pub running_bundle: PathBuf,
}

impl FakeMac {
    pub fn signed(settings: &Settings) -> FakeMac {
        FakeMac {
            signature_ok: true,
            running_team: Some("TEAM123456".to_owned()),
            staged_team: Some("TEAM123456".to_owned()),
            running_bundle: settings.bundle.clone(),
        }
    }
}

impl Platform for FakeMac {
    fn extract(&self, zip: &Path, into: &Path) -> Result<(), String> {
        let app = into.join(BUNDLE_NAME).join("Contents");
        std::fs::create_dir_all(&app).map_err(|e| e.to_string())?;
        std::fs::copy(zip, app.join("payload")).map_err(|e| e.to_string())?;
        Ok(())
    }

    fn verify_signature(&self, _app: &Path) -> Result<(), String> {
        if self.signature_ok {
            Ok(())
        } else {
            Err("code object is not signed at all".to_owned())
        }
    }

    fn team_id(&self, app: &Path) -> Option<String> {
        if app == self.running_bundle {
            self.running_team.clone()
        } else {
            self.staged_team.clone()
        }
    }
}

/// The dot-files and folders beside the bundle, sorted (what a check left behind).
pub fn beside_bundle(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.starts_with('.'))
        .collect();
    names.sort();
    names
}
