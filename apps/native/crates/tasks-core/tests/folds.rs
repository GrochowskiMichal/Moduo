//! NT-18: folds, ported from `folds.test.ts` (3). A fold reads back at once and is written once,
//! a moment later; no key, nothing remembered.

use moduo_tasks_core::folds::{board_fold_key, list_fold_key, FoldChoices, Folds};

fn choices(v: &[(&str, bool)]) -> FoldChoices {
    v.iter().map(|(k, b)| (k.to_string(), *b)).collect()
}

#[test]
fn keys_name_the_workspace_the_place_and_the_grouping() {
    assert_eq!(list_fold_key("w1", "all", "bucket"), "w1:all:bucket");
    assert_eq!(
        board_fold_key("w1", "view:abc", "status"),
        "w1:view:abc:board:status"
    );
}

#[test]
fn a_fold_reads_back_at_once_and_is_written_once_later() {
    let mut f = Folds::default();
    let key = list_fold_key("w1", "all", "bucket");
    f.write(Some(&key), "p1", true);
    f.write(Some(&key), "p2", false);
    assert_eq!(f.read(Some(&key)), choices(&[("p1", true), ("p2", false)]));
    assert!(f.saved().get(&key).is_none(), "nothing written yet");
    assert_eq!(
        f.flush().get(&key),
        Some(&choices(&[("p1", true), ("p2", false)]))
    );
    f.write(Some(&key), "p1", false);
    f.flush();
    assert_eq!(f.read(Some(&key)), choices(&[("p1", false), ("p2", false)]));
}

#[test]
fn no_key_nothing_remembered() {
    let mut f = Folds::default();
    assert!(!f.write(None, "p1", true));
    f.flush();
    assert_eq!(f.read(None), FoldChoices::new());
    assert!(f.saved().is_empty());
}
