//! ND-8, AC9: where the app runs decides whether it updates itself. A copy run translocated or
//! from the disk image offers Move to Applications; an install folder the person can't write
//! falls back to the download line. Neither path errors, and neither ever downloads.

mod common;

use std::os::unix::fs::PermissionsExt as _;
use std::path::Path;
use std::time::{Duration, UNIX_EPOCH};

use common::{beside_bundle, good_offer, settings, Fake, FakeMac, BUNDLE_NAME};
use moduo_updater::{
    applications_dir, clear_move_snooze, download_url, locate, move_into, move_snoozed,
    snooze_move, Answer, Channel, Location, Outcome, Updater, MOVE_SNOOZE,
};

fn fake_bundle(app: &Path, marker: &str) {
    std::fs::create_dir_all(app.join("Contents/MacOS")).unwrap();
    std::fs::write(app.join("Contents/marker"), marker).unwrap();
}

fn chmod(path: &Path, mode: u32) {
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
}

#[test]
fn translocated_and_dmg_paths_are_not_updatable() {
    let translocated = Path::new(
        "/private/var/folders/xy/abc123/T/AppTranslocation/1A2B3C4D-5E6F/d/Moduo Native.app",
    );
    assert_eq!(locate(translocated), Location::Translocated);
    let dmg = Path::new("/Volumes/Moduo Native/Moduo Native.app");
    assert_eq!(locate(dmg), Location::DiskImage);
    for location in [Location::Translocated, Location::DiskImage] {
        assert!(!location.updatable(), "{location:?} never updates itself");
        assert!(
            location.offers_move(),
            "{location:?} offers Move to Applications"
        );
    }
}

#[test]
fn a_writable_install_is_updatable() {
    let dir = tempfile::tempdir().unwrap();
    let app = dir.path().join(BUNDLE_NAME);
    fake_bundle(&app, "installed");
    assert_eq!(locate(&app), Location::Installed);
    assert!(Location::Installed.updatable());
    assert!(!Location::Installed.offers_move());
}

#[test]
fn an_unwritable_folder_falls_back() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("Applications");
    let app = folder.join(BUNDLE_NAME);
    fake_bundle(&app, "admin's copy");
    chmod(&folder, 0o555);
    let located = locate(&app);
    let home = dir.path().join("home");
    let target = applications_dir(&folder, &home);
    chmod(&folder, 0o755);

    assert_eq!(located, Location::ReadOnly);
    assert!(
        !located.updatable(),
        "a folder the person can't write never updates"
    );
    assert!(
        !located.offers_move(),
        "an installed copy is not asked to move"
    );
    // Move's target: /Applications when the person can write it, else ~/Applications.
    assert_eq!(target, home.join("Applications"));
    let open = dir.path().join("open");
    std::fs::create_dir_all(&open).unwrap();
    assert_eq!(applications_dir(&open, &home), open);
    assert_eq!(
        beside_bundle(&folder),
        Vec::<String>::new(),
        "the write probe leaves nothing behind"
    );
}

#[tokio::test]
async fn a_copy_that_cant_update_checks_but_never_downloads() {
    let dir = tempfile::tempdir().unwrap();
    let s = settings(dir.path());
    let mac = FakeMac::signed(&s);
    let fake = Fake::answering(vec![Ok(Answer::Offer(good_offer()))]);
    let updater = Updater::new(s, fake.clone(), mac).without_download();
    let outcome = updater.check().await;
    assert_eq!(
        outcome,
        Outcome::Newer {
            build: 200,
            version: "2026.1211.0-rc.200".into(),
        }
    );
    assert_eq!(fake.download_count(), 0, "never downloads");
    assert_eq!(beside_bundle(dir.path()), Vec::<String>::new());
}

#[test]
fn the_download_line_links_the_channel_dmg() {
    assert_eq!(
        download_url("https://updates.moduo.app", Channel::Staging),
        "https://updates.moduo.app/download/native/staging/latest/Moduo-Native.dmg"
    );
    assert_eq!(
        download_url("https://updates.moduo.app", Channel::Production),
        "https://updates.moduo.app/download/native/production/latest/Moduo-Native.dmg"
    );
}

#[test]
fn not_now_holds_for_seven_days() {
    assert_eq!(MOVE_SNOOZE, Duration::from_secs(7 * 24 * 60 * 60));
    let dir = tempfile::tempdir().unwrap();
    let data = dir.path().join("data");
    let now = UNIX_EPOCH + Duration::from_secs(1_800_000_000);
    let day = Duration::from_secs(24 * 60 * 60);
    assert!(!move_snoozed(&data, now), "never asked: not snoozed");
    snooze_move(&data, now);
    assert!(move_snoozed(&data, now + 6 * day));
    assert!(!move_snoozed(&data, now + 7 * day + Duration::from_secs(1)));
    clear_move_snooze(&data);
    assert!(!move_snoozed(&data, now));
    // A clock set back before the answer doesn't snooze forever: it asks again.
    snooze_move(&data, now);
    assert!(!move_snoozed(&data, now - day));
}

#[test]
fn move_copies_the_app_and_replaces_an_old_copy() {
    let dir = tempfile::tempdir().unwrap();
    let from = dir.path().join("dmg").join(BUNDLE_NAME);
    fake_bundle(&from, "new");
    let apps = dir.path().join("apps");
    let old = apps.join(BUNDLE_NAME);
    fake_bundle(&old, "old");
    std::fs::write(old.join("Contents/stale"), "left from the old copy").unwrap();

    let moved = move_into(&from, &apps).unwrap();

    assert_eq!(moved, apps.join(BUNDLE_NAME));
    assert_eq!(
        std::fs::read_to_string(moved.join("Contents/marker")).unwrap(),
        "new"
    );
    assert!(
        !moved.join("Contents/stale").exists(),
        "the old copy is replaced whole"
    );
    assert!(from.join("Contents/marker").exists(), "the source stays");
    assert_eq!(beside_bundle(&apps), Vec::<String>::new(), "no leftovers");
}
