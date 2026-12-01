use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

use base64::Engine as _;
use ed25519_dalek::{Signer, SigningKey};

use super::{inspect_dir, revert_after_missed_ack, select, Env, Inspection, Rejection};
use crate::bundle::completion::{BundleFile, CompletionRecord};
use crate::bundle::state::BundleState;
use crate::bundle::Channel;

const BUILTIN: u64 = 50;
const NATIVE: u32 = 1;

fn ok(build: u64) -> Result<Inspection, Rejection> {
    Ok(Inspection { build, min_native_api: 1, version: format!("v{build}") })
}

fn world(entries: &[(u64, Result<Inspection, Rejection>)]) -> HashMap<u64, Result<Inspection, Rejection>> {
    entries.iter().cloned().collect()
}

fn run(
    state: &BundleState,
    bad: &[u64],
    on_disk: &[u64],
    dirs: &HashMap<u64, Result<Inspection, Rejection>>,
    builtin: u64,
) -> super::StartupOutcome {
    let inspect = |b: u64| dirs.get(&b).cloned().unwrap_or(Err(Rejection::Missing));
    let env = Env { builtin_build: builtin, native_api: NATIVE, inspect: &inspect };
    let bad: BTreeSet<u64> = bad.iter().copied().collect();
    select(state, &bad, on_disk, &env)
}

fn acked(builds: &[u64]) -> BTreeSet<u64> {
    builds.iter().copied().collect()
}

#[test]
fn a_fresh_install_serves_the_built_in_ui() {
    let out = run(&BundleState::default(), &[], &[], &HashMap::new(), BUILTIN);
    assert_eq!(out.serve, None);
    assert!(!out.probation);
    assert!(out.remove.is_empty());
    assert!(out.rejections.is_empty());
    assert_eq!(out.state, BundleState::default());
}

#[test]
fn prefers_a_newer_verified_pending_bundle() {
    let state = BundleState { active: Some(100), pending: Some(200), acked: acked(&[100]), ..Default::default() };
    let out = run(&state, &[], &[30, 100, 200], &world(&[(100, ok(100)), (200, ok(200))]), BUILTIN);
    assert_eq!(out.serve, Some(200));
    assert!(out.probation);
    assert_eq!(out.state.active, Some(200));
    assert_eq!(out.state.previous, Some(100));
    assert_eq!(out.state.pending, None);
    assert_eq!(out.state.unacked_launches, 1);
    assert_eq!(out.remove, vec![30]);
}

#[test]
fn refuses_an_incomplete_pending_bundle() {
    let state = BundleState { active: Some(100), pending: Some(200), acked: acked(&[100]), ..Default::default() };
    let out = run(
        &state,
        &[],
        &[100, 200],
        &world(&[(100, ok(100)), (200, Err(Rejection::FilesMissing))]),
        BUILTIN,
    );
    assert_eq!(out.serve, Some(100));
    assert!(!out.probation);
    assert_eq!(out.state.pending, None);
    assert_eq!(out.rejections, vec![(200, Rejection::FilesMissing)]);
    assert_eq!(out.remove, vec![200]);
}

#[test]
fn refuses_a_pending_bundle_not_newer_than_built_in_or_active() {
    let state = BundleState { pending: Some(120), ..Default::default() };
    let out = run(&state, &[], &[120], &world(&[(120, ok(120))]), 150);
    assert_eq!(out.serve, None);
    assert_eq!(out.rejections, vec![(120, Rejection::NotNewer)]);
    assert_eq!(out.remove, vec![120]);

    let state = BundleState { active: Some(200), pending: Some(150), acked: acked(&[200]), ..Default::default() };
    let out = run(&state, &[], &[150, 200], &world(&[(150, ok(150)), (200, ok(200))]), BUILTIN);
    assert_eq!(out.serve, Some(200));
    assert_eq!(out.rejections, vec![(150, Rejection::NotNewer)]);
    assert_eq!(out.remove, vec![150]);
}

#[test]
fn refuses_a_bundle_needing_a_newer_shell() {
    let state = BundleState { active: Some(100), pending: Some(200), acked: acked(&[100]), ..Default::default() };
    let needs_two = Ok(Inspection { build: 200, min_native_api: 2, version: "v200".into() });
    let out = run(&state, &[], &[100, 200], &world(&[(100, ok(100)), (200, needs_two)]), BUILTIN);
    assert_eq!(out.serve, Some(100));
    assert_eq!(out.rejections, vec![(200, Rejection::NeedsNewerNative)]);
}

#[test]
fn a_bad_build_stays_bad() {
    let state = BundleState { pending: Some(200), ..Default::default() };
    let out = run(&state, &[200], &[200], &world(&[(200, ok(200))]), BUILTIN);
    assert_eq!(out.serve, None);
    assert_eq!(out.rejections, vec![(200, Rejection::MarkedBad)]);
    assert!(out.bad.contains(&200));

    // Even an acknowledged active build is dropped once it is bad.
    let state = BundleState { active: Some(200), previous: Some(100), acked: acked(&[100, 200]), ..Default::default() };
    let out = run(&state, &[200], &[100, 200], &world(&[(100, ok(100)), (200, ok(200))]), BUILTIN);
    assert_eq!(out.serve, Some(100));
    assert_eq!(out.rejections, vec![(200, Rejection::MarkedBad)]);
    assert_eq!(out.remove, vec![200]);
}

#[test]
fn a_newer_built_in_ui_wins_after_a_shell_update() {
    let state = BundleState { active: Some(100), acked: acked(&[100]), ..Default::default() };
    let out = run(&state, &[], &[100], &world(&[(100, ok(100))]), 120);
    assert_eq!(out.serve, None);
    assert_eq!(out.state.active, None);
    assert_eq!(out.rejections, vec![(100, Rejection::NotNewer)]);
    assert_eq!(out.remove, vec![100]);
    // Not a health failure.
    assert!(out.bad.is_empty());
}

#[test]
fn an_active_bundle_with_missing_files_falls_back() {
    let state = BundleState { active: Some(200), previous: Some(100), acked: acked(&[100, 200]), ..Default::default() };
    let dirs = world(&[(100, ok(100)), (200, Err(Rejection::FilesMissing))]);
    let out = run(&state, &[], &[100, 200], &dirs, BUILTIN);
    assert_eq!(out.serve, Some(100));
    assert_eq!(out.state.previous, None);
    assert!(!out.probation);

    let state = BundleState { active: Some(200), acked: acked(&[200]), ..Default::default() };
    let out = run(&state, &[], &[200], &dirs, BUILTIN);
    assert_eq!(out.serve, None);
    assert_eq!(out.rejections, vec![(200, Rejection::FilesMissing)]);
}

#[test]
fn one_unacknowledged_launch_is_retried_on_probation() {
    let state = BundleState { active: Some(200), previous: Some(100), acked: acked(&[100]), unacked_launches: 1, ..Default::default() };
    let out = run(&state, &[], &[100, 200], &world(&[(100, ok(100)), (200, ok(200))]), BUILTIN);
    assert_eq!(out.serve, Some(200));
    assert!(out.probation);
    assert_eq!(out.state.unacked_launches, 2);
    assert!(out.bad.is_empty());
}

#[test]
fn reverts_after_two_unacknowledged_launches() {
    let state = BundleState { active: Some(200), previous: Some(100), acked: acked(&[100]), unacked_launches: 2, ..Default::default() };
    let out = run(&state, &[], &[100, 200], &world(&[(100, ok(100)), (200, ok(200))]), BUILTIN);
    assert_eq!(out.serve, Some(100));
    assert!(!out.probation);
    assert_eq!(out.state.active, Some(100));
    assert_eq!(out.state.previous, None);
    assert_eq!(out.state.unacked_launches, 0);
    assert_eq!(out.bad, acked(&[200]));
    assert_eq!(out.rejections, vec![(200, Rejection::Unacknowledged)]);
    assert_eq!(out.remove, vec![200]);

    // No previous: the built-in UI.
    let state = BundleState { active: Some(200), unacked_launches: 2, ..Default::default() };
    let out = run(&state, &[], &[200], &world(&[(200, ok(200))]), BUILTIN);
    assert_eq!(out.serve, None);
    assert_eq!(out.bad, acked(&[200]));
}

#[test]
fn an_acknowledged_build_is_trusted_and_acks_are_pruned() {
    let state = BundleState { active: Some(200), acked: acked(&[10, 200]), unacked_launches: 0, ..Default::default() };
    let out = run(&state, &[], &[10, 200], &world(&[(200, ok(200))]), BUILTIN);
    assert_eq!(out.serve, Some(200));
    assert!(!out.probation);
    assert_eq!(out.state.unacked_launches, 0);
    assert_eq!(out.state.acked, acked(&[200]));
    assert_eq!(out.remove, vec![10]);
}

fn revert(state: &BundleState, build: u64, dirs: &HashMap<u64, Result<Inspection, Rejection>>) -> Option<super::Revert> {
    let inspect = |b: u64| dirs.get(&b).cloned().unwrap_or(Err(Rejection::Missing));
    let env = Env { builtin_build: BUILTIN, native_api: NATIVE, inspect: &inspect };
    revert_after_missed_ack(state, &BTreeSet::new(), build, &env)
}

#[test]
fn a_missed_ack_reverts_to_the_previous_build_or_built_in() {
    let dirs = world(&[(100, ok(100)), (200, ok(200))]);
    let state = BundleState { active: Some(200), previous: Some(100), acked: acked(&[100]), unacked_launches: 1, ..Default::default() };
    let r = revert(&state, 200, &dirs).expect("reverts");
    assert_eq!(r.serve, Some(100));
    assert_eq!(r.state.active, Some(100));
    assert_eq!(r.state.previous, None);
    assert_eq!(r.state.unacked_launches, 0);
    assert_eq!(r.bad, acked(&[200]));

    let broken_previous = world(&[(100, Err(Rejection::FilesMissing)), (200, ok(200))]);
    let r = revert(&state, 200, &broken_previous).expect("reverts");
    assert_eq!(r.serve, None);
    assert_eq!(r.state.active, None);
}

#[test]
fn a_missed_ack_timer_is_a_no_op_once_acked_or_switched() {
    let dirs = world(&[(100, ok(100)), (200, ok(200))]);
    let acked_meanwhile = BundleState { active: Some(200), acked: acked(&[200]), ..Default::default() };
    assert_eq!(revert(&acked_meanwhile, 200, &dirs), None);
    let switched = BundleState { active: Some(300), ..Default::default() };
    assert_eq!(revert(&switched, 200, &dirs), None);
}

// ── inspect_dir over a real directory ────────────────────────────────────────

fn temp_dir() -> PathBuf {
    std::env::temp_dir().join(format!("moduo-ota-inspect-{}", uuid::Uuid::new_v4()))
}

fn manifest_json(channel: &str, build: u64) -> String {
    format!(
        r#"{{"kind":"moduo-ota-bundle","schema":1,"channel":"{channel}","build":{build},"version":"1.4.0","gitSha":"abc1234","minNativeApi":1,"zipSha256":"00","zipSize":1}}"#
    )
}

/// Writes `<root>/<build>/` as SF-5 will: manifest, signature, site files, completion record.
fn write_bundle(root: &Path, build: u64, channel: &str, key: &SigningKey) -> PathBuf {
    let dir = root.join(build.to_string());
    fs::create_dir_all(dir.join("site/assets")).unwrap();
    let manifest = manifest_json(channel, build);
    fs::write(dir.join("manifest.json"), &manifest).unwrap();
    let sig = base64::engine::general_purpose::STANDARD.encode(key.sign(manifest.as_bytes()).to_bytes());
    fs::write(dir.join("manifest.sig"), sig).unwrap();
    fs::write(dir.join("site/index.html"), b"<html></html>").unwrap();
    fs::write(dir.join("site/assets/main.js"), b"1").unwrap();
    let record = CompletionRecord {
        build,
        files: vec![
            BundleFile { path: "index.html".into(), size: 13 },
            BundleFile { path: "assets/main.js".into(), size: 1 },
        ],
    };
    fs::write(dir.join("complete.json"), record.render()).unwrap();
    dir
}

#[test]
fn inspects_a_valid_bundle() {
    let root = temp_dir();
    let key = SigningKey::from_bytes(&[7; 32]);
    let public = key.verifying_key().to_bytes();
    let dir = write_bundle(&root, 200, "staging", &key);
    assert_eq!(
        inspect_dir(&dir, 200, Channel::Staging, Some(&public)),
        Ok(Inspection { build: 200, min_native_api: 1, version: "1.4.0".into() })
    );
    fs::remove_dir_all(root).ok();
}

#[test]
fn inspect_refuses_what_it_cannot_trust() {
    let root = temp_dir();
    let key = SigningKey::from_bytes(&[7; 32]);
    let public = key.verifying_key().to_bytes();
    let other = SigningKey::from_bytes(&[9; 32]).verifying_key().to_bytes();
    let dir = write_bundle(&root, 200, "staging", &key);

    assert_eq!(inspect_dir(&root.join("999"), 999, Channel::Staging, Some(&public)), Err(Rejection::Missing));
    assert_eq!(inspect_dir(&dir, 200, Channel::Staging, None), Err(Rejection::SignatureInvalid));
    assert_eq!(inspect_dir(&dir, 200, Channel::Staging, Some(&other)), Err(Rejection::SignatureInvalid));
    assert_eq!(inspect_dir(&dir, 201, Channel::Staging, Some(&public)), Err(Rejection::BuildMismatch));

    // A production bundle, properly signed with this key, is still the wrong channel.
    let prod = write_bundle(&root.join("p"), 300, "production", &key);
    assert_eq!(inspect_dir(&prod, 300, Channel::Staging, Some(&public)), Err(Rejection::WrongChannel));

    // A manifest changed after signing.
    let tampered = write_bundle(&root.join("t"), 400, "staging", &key);
    fs::write(tampered.join("manifest.json"), manifest_json("staging", 400).replace("1.4.0", "6.6.6")).unwrap();
    assert_eq!(inspect_dir(&tampered, 400, Channel::Staging, Some(&public)), Err(Rejection::SignatureInvalid));

    let garbage = write_bundle(&root.join("g"), 500, "staging", &key);
    fs::write(garbage.join("manifest.json"), b"nope").unwrap();
    assert_eq!(inspect_dir(&garbage, 500, Channel::Staging, Some(&public)), Err(Rejection::ManifestInvalid));
    fs::remove_dir_all(root).ok();
}

#[test]
fn inspect_refuses_an_incomplete_extraction() {
    let root = temp_dir();
    let key = SigningKey::from_bytes(&[7; 32]);
    let public = key.verifying_key().to_bytes();

    let no_record = write_bundle(&root, 200, "staging", &key);
    fs::remove_file(no_record.join("complete.json")).unwrap();
    assert_eq!(inspect_dir(&no_record, 200, Channel::Staging, Some(&public)), Err(Rejection::ExtractionIncomplete));

    let other_build = write_bundle(&root, 300, "staging", &key);
    let record = CompletionRecord { build: 299, files: vec![BundleFile { path: "index.html".into(), size: 13 }] };
    fs::write(other_build.join("complete.json"), record.render()).unwrap();
    assert_eq!(inspect_dir(&other_build, 300, Channel::Staging, Some(&public)), Err(Rejection::ExtractionIncomplete));

    let purged = write_bundle(&root, 400, "staging", &key);
    fs::remove_file(purged.join("site/assets/main.js")).unwrap();
    assert_eq!(inspect_dir(&purged, 400, Channel::Staging, Some(&public)), Err(Rejection::FilesMissing));
    fs::remove_dir_all(root).ok();
}
