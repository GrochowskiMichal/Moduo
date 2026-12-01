//! NT-8 review: sign-out's view of the Tasks copy consults the running stores (`store.ts` passes
//! the store's waiting entries and handled ids to the wipe): an entry the store sent is not kept
//! for the next sign-in, one it queued but hasn't written yet is kept and counted. With no store
//! running, the copy alone answers.
//!
//! The trap: a sign-out keeps exactly what still waits, wherever it waits.

use moduo_app::session::DeviceData;
use moduo_app::tasks_data::{LiveOutboxes, TasksData};
use moduo_tasks_store::device_copy::{CopyWrite, DeviceCopies, OutboxRow};

fn folder(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "moduo-tasks-data-review-{name}-{}",
        std::process::id()
    ));
    let _ = std::fs::remove_dir_all(&dir);
    dir
}

fn row(id: &str) -> OutboxRow {
    OutboxRow {
        id: id.into(),
        json: "{}".into(),
    }
}

fn seed(dir: &std::path::Path, ids: &[&str]) {
    futures::executor::block_on(DeviceCopies::open(dir.to_path_buf()).write(
        "u-me",
        "ws-1",
        CopyWrite {
            outbox: Some(ids.iter().map(|id| row(id)).collect()),
            ..CopyWrite::default()
        },
    ))
    .unwrap();
}

fn kept(dir: &std::path::Path) -> Vec<String> {
    futures::executor::block_on(DeviceCopies::open(dir.to_path_buf()).read("u-me", "ws-1"))
        .unwrap()
        .map(|c| c.outbox.into_iter().map(|r| r.id).collect())
        .unwrap_or_default()
}

#[test]
fn a_sign_out_drops_what_the_running_store_sent_and_keeps_what_it_queued() {
    let dir = folder("live");
    // The copy still lists op-1 (sent since) and op-2; op-3 is queued, not written yet.
    seed(&dir, &["op-1", "op-2"]);
    let live = LiveOutboxes::default();
    live.publish(
        "u-me",
        "ws-1",
        vec![row("op-2"), row("op-3")],
        vec!["op-1".into()],
    );
    let data = TasksData::with_live(DeviceCopies::open(dir.clone()), live);
    assert_eq!(data.waiting("u-me"), 2);
    assert_eq!(data.waiting("someone-else"), 0);
    data.wipe("u-me", true);
    assert_eq!(kept(&dir), ["op-2", "op-3"]);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn a_store_that_queued_before_any_copy_was_written_still_keeps_it() {
    let dir = folder("no-copy");
    let live = LiveOutboxes::default();
    live.publish("u-me", "ws-1", vec![row("op-9")], vec![]);
    let data = TasksData::with_live(DeviceCopies::open(dir.clone()), live);
    assert_eq!(data.waiting("u-me"), 1);
    data.wipe("u-me", true);
    assert_eq!(kept(&dir), ["op-9"]);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn a_stopped_store_no_longer_counts_and_the_copy_alone_answers() {
    let dir = folder("stopped");
    seed(&dir, &["op-1"]);
    let live = LiveOutboxes::default();
    live.publish("u-me", "ws-1", vec![row("op-1"), row("op-2")], vec![]);
    live.stopped("u-me", "ws-1");
    let data = TasksData::with_live(DeviceCopies::open(dir.clone()), live);
    assert_eq!(data.waiting("u-me"), 1);
    data.wipe("u-me", true);
    assert_eq!(kept(&dir), ["op-1"]);
    let _ = std::fs::remove_dir_all(dir);
}
