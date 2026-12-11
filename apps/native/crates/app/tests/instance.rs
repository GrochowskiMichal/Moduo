use std::io::Read;

use moduo_app::instance::{claim, claim_after, Claim};

fn scratch(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("moduo-instance-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn a_second_launch_hands_over_to_the_first_and_exits() {
    let dir = scratch("handover");
    let Claim::First(listener) = claim(&dir).unwrap() else {
        panic!("the first launch must own the app")
    };
    assert!(matches!(claim(&dir).unwrap(), Claim::Second));
    let (mut stream, _) = listener.accept().unwrap();
    let mut message = String::new();
    stream.read_to_string(&mut message).unwrap();
    assert_eq!(message.trim(), "activate");
}

#[test]
fn a_socket_left_by_a_crash_is_taken_over() {
    let dir = scratch("stale");
    {
        let Claim::First(_listener) = claim(&dir).unwrap() else {
            panic!()
        };
        // Dropped without cleaning up, as a crash would leave it.
    }
    assert!(dir.join("instance.sock").exists());
    assert!(matches!(claim(&dir).unwrap(), Claim::First(_)));
}

#[test]
fn a_relaunch_waits_for_the_old_process() {
    let dir = scratch("relaunch");
    let Claim::First(old_owner) = claim(&dir).unwrap() else {
        panic!("the old app owns it first")
    };
    // The old process is quitting: it lets go of the lock a moment later, then exits.
    let mut old = std::process::Command::new("/bin/sleep")
        .arg("0.6")
        .spawn()
        .unwrap();
    let old_pid = old.id();
    let releaser = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(300));
        drop(old_owner);
        old.wait().unwrap();
    });
    let began = std::time::Instant::now();
    let claimed = claim_after(&dir, Some(old_pid)).unwrap();
    assert!(
        matches!(claimed, Claim::First(_)),
        "a relaunch must take over, not exit as a second launch"
    );
    assert!(began.elapsed() >= std::time::Duration::from_millis(250));
    releaser.join().unwrap();
}

#[test]
fn a_relaunch_after_a_gone_process_still_hands_over_to_a_running_app() {
    let dir = scratch("relaunch-gone");
    let Claim::First(_owner) = claim(&dir).unwrap() else {
        panic!()
    };
    let mut gone = std::process::Command::new("/usr/bin/true").spawn().unwrap();
    let gone_pid = gone.id();
    gone.wait().unwrap();
    assert!(matches!(
        claim_after(&dir, Some(gone_pid)).unwrap(),
        Claim::Second
    ));
}
