use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

use super::{load_bad, load_state, save_bad, save_state, BundleState};

fn temp_dir() -> PathBuf {
    std::env::temp_dir().join(format!("moduo-ota-state-{}", uuid::Uuid::new_v4()))
}

#[test]
fn state_round_trips_and_leaves_no_temp_files() {
    let dir = temp_dir();
    let state = BundleState {
        active: Some(200),
        previous: Some(100),
        pending: Some(300),
        acked: [100].into_iter().collect(),
        unacked_launches: 1,
    };
    save_state(&dir, &state).unwrap();
    assert_eq!(load_state(&dir), state);
    let names: Vec<String> = fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(names, vec![crate::bundle::STATE_FILE.to_string()]);
    fs::remove_dir_all(dir).ok();
}

#[test]
fn missing_or_corrupt_state_is_the_built_in_ui() {
    let dir = temp_dir();
    assert_eq!(load_state(&dir), BundleState::default());
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join(crate::bundle::STATE_FILE), b"{\"active\": 2").unwrap();
    assert_eq!(load_state(&dir), BundleState::default());
    fs::remove_dir_all(dir).ok();
}

#[test]
fn bad_builds_survive_a_corrupt_state() {
    let dir = temp_dir();
    let bad: BTreeSet<u64> = [200, 300].into_iter().collect();
    save_bad(&dir, &bad).unwrap();
    fs::write(dir.join(crate::bundle::STATE_FILE), b"garbage").unwrap();
    assert_eq!(load_state(&dir), BundleState::default());
    assert_eq!(load_bad(&dir), bad);
    fs::remove_dir_all(dir).ok();
}

#[test]
fn missing_bad_builds_is_empty() {
    assert!(load_bad(&temp_dir()).is_empty());
}

#[test]
fn only_the_active_build_can_be_acknowledged() {
    let mut state = BundleState { active: Some(200), unacked_launches: 1, ..Default::default() };
    assert!(!state.ack(100));
    assert!(!state.is_acked(100));
    assert_eq!(state.unacked_launches, 1);

    assert!(state.ack(200));
    assert!(state.is_acked(200));
    assert_eq!(state.unacked_launches, 0);

    let mut builtin = BundleState::default();
    assert!(!builtin.ack(0));
    assert!(builtin.acked.is_empty());
}
