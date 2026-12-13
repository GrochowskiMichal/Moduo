//! ND-8, AC9: what the window shows for where the app lives. A copy that can't update itself
//! shows the quiet download line when a newer build exists (no download, no error); one run
//! translocated or from the disk image asks to move to Applications, and Not now holds.

use crate::support;

use std::time::{Duration, SystemTime};

use moduo_app::window::AppState;
use moduo_app::{app_location, updates};
use moduo_updater::{move_snoozed, Location, Outcome, Trigger};
use support::{click, label, mount_state, shown};

fn newer() -> Outcome {
    Outcome::Newer {
        build: 200,
        version: "2026.1211.0-rc.200".into(),
    }
}

#[test]
fn a_newer_build_shows_the_download_line_quietly() {
    let mut s = AppState::bare();
    updates::answer(&mut s, Trigger::Scheduled, newer());
    assert!(s.toasts.is_empty(), "a scheduled check stays quiet");
    assert!(s.updates.staged.is_none(), "nothing is staged");
    assert_eq!(s.updates.newer.as_deref(), Some("2026.1211.0-rc.200"));
    let rt = mount_state(s);
    assert!(shown(&rt, "download-line"));
    assert_eq!(
        label(&rt, "download-latest").as_deref(),
        Some("Download the latest version")
    );
}

#[test]
fn no_newer_build_no_download_line() {
    let rt = mount_state(AppState::bare());
    assert!(!shown(&rt, "download-line"));
}

#[test]
fn a_manual_check_on_a_copy_that_cant_update_answers() {
    let mut s = AppState::bare();
    updates::answer(&mut s, Trigger::Manual, newer());
    assert!(!s.toasts.is_empty());
}

#[test]
fn move_is_offered_from_the_disk_image_until_not_now() {
    let dir = support::dir("move-offer");
    let mut s = AppState::bare();
    app_location::offer_move(&mut s, Location::DiskImage, &dir, SystemTime::now());
    assert!(s.updates.move_offer);
    let mut rt = mount_state(s);
    assert!(shown(&rt, "move-to-applications"));
    assert!(label(&rt, "move-to-applications")
        .unwrap_or_default()
        .ends_with("to Applications?"));
    assert_eq!(
        label(&rt, "move-to-applications-action").as_deref(),
        Some("Move")
    );
    click(&mut rt, "move-to-applications-cancel");
    assert!(!shown(&rt, "move-to-applications"));
    assert!(
        move_snoozed(&dir, SystemTime::now()),
        "Not now is remembered"
    );

    let mut again = AppState::bare();
    app_location::offer_move(&mut again, Location::Translocated, &dir, SystemTime::now());
    assert!(!again.updates.move_offer, "not asked again within 7 days");
    let later = SystemTime::now() + Duration::from_secs(8 * 24 * 60 * 60);
    app_location::offer_move(&mut again, Location::Translocated, &dir, later);
    assert!(again.updates.move_offer, "asked again after 7 days");
}

#[test]
fn an_installed_or_read_only_copy_never_offers_move() {
    let dir = support::dir("move-never");
    for location in [Location::Installed, Location::ReadOnly] {
        let mut s = AppState::bare();
        app_location::offer_move(&mut s, location, &dir, SystemTime::now());
        assert!(!s.updates.move_offer, "{location:?}");
    }
}
