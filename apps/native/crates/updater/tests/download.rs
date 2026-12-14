//! ND-6, AC7: a download that breaks off, runs long or doesn't match its manifest is deleted
//! and never reaches the staging folder; a good one is extracted beside the app, checked by
//! codesign and the team id, and staged. A refused build is reported once, never retried.
//! The Mac is faked, except in the macOS-only tests of the real `ditto` and `codesign`.

mod common;

use common::{
    beside_bundle, good_offer, manifest_for, offer_for, settings, Fake, FakeMac, BUNDLE_NAME, ZIP,
};
use moduo_updater::{
    download, parse_team_id, running_bundle, Answer, DownloadError, NetError, Outcome, Refusal,
    Rejection, Staged, Updater,
};

fn ok(bytes: &[u8]) -> Result<Vec<u8>, NetError> {
    Ok(bytes.to_vec())
}

#[tokio::test]
async fn a_partial_or_wrong_download_is_deleted() {
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join(".Moduo Native.app.download-200");
    let m = manifest_for(200, ZIP);
    let (head, tail) = ZIP.split_at(10);

    // Broken off mid-way (offline, disk gone): the partial file goes.
    let cut = common::Chunks::of(vec![ok(head), Err(NetError::Offline)]);
    assert_eq!(
        download(cut, &m, &dest).await,
        Err(DownloadError::Net(NetError::Offline))
    );
    assert!(!dest.exists());

    // Ended early: too short.
    let short = common::Chunks::of(vec![ok(head)]);
    assert_eq!(
        download(short, &m, &dest).await,
        Err(DownloadError::Refused(Refusal::SizeMismatch))
    );
    assert!(!dest.exists());

    // Runs past the manifest's size: stopped there, deleted.
    let long = common::Chunks::of(vec![ok(ZIP), ok(b"and more")]);
    assert_eq!(
        download(long, &m, &dest).await,
        Err(DownloadError::Refused(Refusal::SizeMismatch))
    );
    assert!(!dest.exists());

    // The right size, the wrong bytes.
    let wrong = vec![b'x'; ZIP.len()];
    let bad = common::Chunks::of(vec![Ok(wrong)]);
    assert_eq!(
        download(bad, &m, &dest).await,
        Err(DownloadError::Refused(Refusal::ChecksumMismatch))
    );
    assert!(!dest.exists());

    // Whole and matching: kept, byte for byte.
    let good = common::Chunks::of(vec![ok(head), ok(tail)]);
    assert_eq!(download(good, &m, &dest).await, Ok(()));
    assert_eq!(std::fs::read(&dest).unwrap(), ZIP);
}

#[tokio::test]
async fn a_wrong_download_is_rejected_once_and_leaves_nothing_beside_the_app() {
    let dir = tempfile::tempdir().unwrap();
    let s = settings(dir.path());
    let mac = FakeMac::signed(&s);
    let fake = Fake::answering(vec![
        Ok(Answer::Offer(good_offer())),
        Ok(Answer::Offer(good_offer())),
    ])
    .with_body(vec![Ok(vec![b'x'; ZIP.len()])]);
    let updater = Updater::new(s, fake.clone(), mac);

    assert_eq!(
        updater.check().await,
        Outcome::Rejected {
            build: 200,
            why: Rejection::Download(Refusal::ChecksumMismatch)
        }
    );
    assert!(beside_bundle(dir.path()).is_empty());
    // Offered again: no second download, no second report.
    assert_eq!(updater.check().await, Outcome::UpToDate);
    assert_eq!(fake.download_count(), 1);

    // Remembered in the data folder: the next launch doesn't report it again either.
    let s = settings(dir.path());
    let mac = FakeMac::signed(&s);
    let fake = Fake::answering(vec![Ok(Answer::Offer(good_offer()))]);
    let next_launch = Updater::new(s, fake.clone(), mac);
    assert_eq!(next_launch.check().await, Outcome::UpToDate);
    assert_eq!(fake.download_count(), 0);
}

#[tokio::test]
async fn a_refused_offer_is_never_downloaded() {
    let dir = tempfile::tempdir().unwrap();
    let s = settings(dir.path());
    let mac = FakeMac::signed(&s);
    let mut offer = good_offer();
    let mut sig: Vec<char> = offer.signature.chars().collect();
    sig[0] = if sig[0] == 'A' { 'B' } else { 'A' };
    offer.signature = sig.into_iter().collect();
    let fake = Fake::answering(vec![
        Ok(Answer::Offer(offer.clone())),
        Ok(Answer::Offer(offer)),
    ]);
    let updater = Updater::new(s, fake.clone(), mac);

    assert_eq!(
        updater.check().await,
        Outcome::Rejected {
            build: 200,
            why: Rejection::Offer(Refusal::BadSignature)
        }
    );
    assert_eq!(updater.check().await, Outcome::UpToDate);
    assert_eq!(fake.download_count(), 0);
}

#[tokio::test]
async fn a_verified_update_is_staged_beside_the_app() {
    let dir = tempfile::tempdir().unwrap();
    let s = settings(dir.path());
    let mac = FakeMac::signed(&s);
    let fake = Fake::answering(vec![
        Ok(Answer::Offer(good_offer())),
        Ok(Answer::Offer(good_offer())),
    ])
    .with_body(vec![ok(ZIP)]);
    let updater = Updater::new(s, fake.clone(), mac);

    let staging = dir.path().join(".Moduo Native.app.update-200");
    let staged = Staged {
        build: 200,
        version: "2026.1211.0-rc.200".to_owned(),
        app: staging.join(BUNDLE_NAME),
        dir: staging.clone(),
    };
    assert_eq!(updater.check().await, Outcome::Staged(staged.clone()));
    // Only the staging folder is left: the zip is gone and the running app untouched.
    assert_eq!(
        beside_bundle(dir.path()),
        vec![".Moduo Native.app.update-200"]
    );
    assert_eq!(
        std::fs::read(staged.app.join("Contents/payload")).unwrap(),
        ZIP
    );
    assert!(!dir
        .path()
        .join(BUNDLE_NAME)
        .join("Contents/payload")
        .exists());
    // Offered again while staged: not downloaded again.
    assert_eq!(updater.check().await, Outcome::Staged(staged));
    assert_eq!(fake.download_count(), 1);
}

#[tokio::test]
async fn a_newer_offer_replaces_the_staged_one() {
    let dir = tempfile::tempdir().unwrap();
    let s = settings(dir.path());
    let mac = FakeMac::signed(&s);
    let newer: &[u8] = b"moduo native update zip, build 300";
    let fake = Fake::answering(vec![
        Ok(Answer::Offer(good_offer())),
        Ok(Answer::Offer(offer_for(&manifest_for(300, newer)))),
    ])
    .with_body(vec![ok(ZIP)]);
    let updater = Updater::new(s, fake.clone(), mac);
    assert!(matches!(updater.check().await, Outcome::Staged(_)));
    *fake.0.body.lock().unwrap() = vec![ok(newer)];
    assert!(matches!(
        updater.check().await,
        Outcome::Staged(Staged { build: 300, .. })
    ));
    assert_eq!(
        beside_bundle(dir.path()),
        vec![".Moduo Native.app.update-300"]
    );
}

#[tokio::test]
async fn an_app_codesign_or_our_team_refuses_is_thrown_away() {
    for (signature_ok, staged_team, why) in [
        (false, Some("TEAM123456"), Rejection::Signature),
        (true, Some("OTHERTEAM1"), Rejection::Team),
        (true, None, Rejection::Team),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let s = settings(dir.path());
        let mut mac = FakeMac::signed(&s);
        mac.signature_ok = signature_ok;
        mac.staged_team = staged_team.map(str::to_owned);
        let fake = Fake::answering(vec![Ok(Answer::Offer(good_offer()))]).with_body(vec![ok(ZIP)]);
        let updater = Updater::new(s, fake, mac);
        assert_eq!(updater.check().await, Outcome::Rejected { build: 200, why });
        assert!(beside_bundle(dir.path()).is_empty());
    }
}

#[tokio::test]
async fn an_ad_hoc_app_checks_but_never_stages() {
    let dir = tempfile::tempdir().unwrap();
    let s = settings(dir.path());
    let mut mac = FakeMac::signed(&s);
    mac.running_team = None;
    let fake = Fake::answering(vec![
        Ok(Answer::Offer(good_offer())),
        Ok(Answer::Offer(good_offer())),
    ])
    .with_body(vec![ok(ZIP)]);
    let updater = Updater::new(s, fake.clone(), mac);
    assert_eq!(updater.check().await, Outcome::NotApplied { build: 200 });
    assert!(beside_bundle(dir.path()).is_empty());
    // Not fetched again every hour.
    assert_eq!(updater.check().await, Outcome::UpToDate);
    assert_eq!(fake.download_count(), 1);
}

#[test]
fn the_team_id_comes_from_codesign() {
    let signed = "Executable=/Applications/Moduo Native.app/Contents/MacOS/moduo-app\nIdentifier=com.moduo.native\nTeamIdentifier=ABCDE12345\nSealed Resources version=2\n";
    assert_eq!(parse_team_id(signed), Some("ABCDE12345".to_owned()));
    let ad_hoc = "Identifier=moduo-app\nSignature=adhoc\nTeamIdentifier=not set\n";
    assert_eq!(parse_team_id(ad_hoc), None);
    assert_eq!(parse_team_id("code object is not signed at all"), None);
}

#[test]
fn the_running_bundle_is_the_app_around_the_binary() {
    use std::path::{Path, PathBuf};
    assert_eq!(
        running_bundle(Path::new(
            "/Applications/Moduo Native.app/Contents/MacOS/moduo-app"
        )),
        Some(PathBuf::from("/Applications/Moduo Native.app"))
    );
    assert_eq!(
        running_bundle(Path::new("/repo/apps/native/target/debug/moduo-app")),
        None
    );
}

#[cfg(target_os = "macos")]
#[test]
fn the_real_mac_extracts_with_ditto_and_codesign_refuses_an_unsigned_app() {
    use moduo_updater::{MacPlatform, Platform};
    use std::process::Command;
    let dir = tempfile::tempdir().unwrap();
    let app = dir.path().join("src").join(BUNDLE_NAME);
    std::fs::create_dir_all(app.join("Contents/MacOS")).unwrap();
    std::fs::write(app.join("Contents/MacOS/moduo-app"), "#!/bin/sh\n").unwrap();
    let zip = dir.path().join("update.zip");
    let made = Command::new("/usr/bin/ditto")
        .args(["-c", "-k", "--keepParent"])
        .arg(&app)
        .arg(&zip)
        .status()
        .unwrap();
    assert!(made.success());

    let into = dir.path().join(".Moduo Native.app.update-200");
    std::fs::create_dir_all(&into).unwrap();
    MacPlatform.extract(&zip, &into).unwrap();
    let extracted = into.join(BUNDLE_NAME);
    assert!(extracted.join("Contents/MacOS/moduo-app").is_file());
    assert!(MacPlatform.verify_signature(&extracted).is_err());
    assert_eq!(MacPlatform.team_id(&extracted), None);
}
