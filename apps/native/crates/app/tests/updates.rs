//! ND-6: what the window shows for a check's outcome. A scheduled check with nothing new says
//! nothing; a manual one answers; a staged update is kept and announced with Restart.
//! ND-7: an app a rollback reopened says it stayed on its version, once.

use std::path::PathBuf;

use moduo_app::updates;
use moduo_app::window::AppState;
use moduo_updater::{Outcome, Refusal, Rejection, Staged, Trigger};

fn staged(build: u64) -> Staged {
    let dir = PathBuf::from(format!("/tmp/.Moduo Native.app.update-{build}"));
    Staged {
        build,
        version: "2026.1211.0-rc.9".into(),
        app: dir.join("Moduo Native.app"),
        dir,
    }
}

#[test]
fn a_scheduled_check_with_nothing_new_shows_nothing() {
    let mut s = AppState::bare();
    for outcome in [
        Outcome::UpToDate,
        Outcome::Offline,
        Outcome::Unavailable("HTTP 500".into()),
        Outcome::NotApplied { build: 200 },
        Outcome::Rejected {
            build: 200,
            why: Rejection::Download(Refusal::ChecksumMismatch),
        },
    ] {
        updates::answer(&mut s, Trigger::Scheduled, outcome);
    }
    assert!(s.toasts.is_empty());
    assert!(s.updates.staged.is_none());
}

#[test]
fn a_manual_check_always_answers() {
    for outcome in [
        Outcome::UpToDate,
        Outcome::Offline,
        Outcome::Rejected {
            build: 200,
            why: Rejection::Team,
        },
    ] {
        let mut s = AppState::bare();
        updates::answer(&mut s, Trigger::Manual, outcome);
        assert!(!s.toasts.is_empty());
    }
}

#[test]
fn a_staged_update_is_kept_and_announced() {
    let mut s = AppState::bare();
    updates::answer(&mut s, Trigger::Scheduled, Outcome::Staged(staged(200)));
    assert_eq!(s.updates.staged, Some(staged(200)));
    assert!(!s.toasts.is_empty());
}

#[test]
fn a_rolled_back_update_is_announced_once() {
    let dir = std::env::temp_dir().join(format!("moduo-rolled-back-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let dir = dir.as_path();
    let mut s = AppState::bare();
    updates::say_if_rolled_back(&mut s, dir);
    assert!(s.toasts.is_empty(), "no rollback, no toast");
    moduo_updater::note_rolled_back(dir, 200);
    updates::say_if_rolled_back(&mut s, dir);
    assert!(!s.toasts.is_empty());
    let mut again = AppState::bare();
    updates::say_if_rolled_back(&mut again, dir);
    assert!(again.toasts.is_empty(), "said once");
    assert_eq!(
        updates::rolled_back_line("Moduo Native", "2026.1211.0-rc.8"),
        "The update didn't start, so Moduo Native stayed on 2026.1211.0-rc.8."
    );
}

#[test]
fn restart_with_nothing_staged_does_nothing() {
    let mut s = AppState::bare();
    updates::restart(&mut s);
    assert!(s.toasts.is_empty());
}

/// ND-10: the supervisor runs as its own Launch Services instance; a process serial number an
/// older Launch Services adds never reaches the job's arguments.
#[test]
fn the_supervisor_ignores_a_process_serial_number() {
    use std::ffi::OsString;
    let args: Vec<OsString> = ["-psn_0_1234", "--build", "7"]
        .into_iter()
        .map(OsString::from)
        .collect();
    assert_eq!(
        updates::supervisor_args(args),
        vec![OsString::from("--build"), OsString::from("7")]
    );
}
