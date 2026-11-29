//! NT-8 · AC19 (its part): sign-out's view of the Tasks copy (`TasksData`, NF-31's `DeviceData`):
//! it counts what waits, a sign-out drops the rows and keeps what waits, and account deletion
//! drops everything.
//!
//! The trap: a sign-out must never take a capture made offline with it.

use moduo_app::session::DeviceData;
use moduo_app::tasks_data::TasksData;
use moduo_tasks_store::device_copy::{
    CopyMeta, CopyRow, CopyWrite, DeviceCopies, OutboxRow, TableWrite, COPY_VERSION,
};

fn folder(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("moduo-tasks-data-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    dir
}

fn seeded(copies: &DeviceCopies) {
    futures::executor::block_on(copies.write(
        "u-me",
        "ws-1",
        CopyWrite {
            tables: vec![(
                "tasks".into(),
                TableWrite {
                    upserts: vec![CopyRow {
                        id: "a".into(),
                        stamp: None,
                        json: "{}".into(),
                    }],
                    ..TableWrite::default()
                },
            )],
            meta: Some(CopyMeta {
                version: COPY_VERSION,
                rest_loaded: true,
                full_read_at: None,
            }),
            outbox: Some(vec![OutboxRow {
                id: "op-1".into(),
                json: "{}".into(),
            }]),
        },
    ))
    .unwrap();
}

#[test]
fn a_sign_out_keeps_what_waits_and_drops_the_rows() {
    let dir = folder("keep");
    let data = TasksData::new(DeviceCopies::open(dir.clone()));
    let copies = DeviceCopies::open(dir.clone());
    seeded(&copies);
    drop(copies);
    assert_eq!(data.waiting("u-me"), 1);
    assert_eq!(data.waiting("someone-else"), 0);
    data.wipe("u-me", true);
    assert_eq!(data.waiting("u-me"), 1);
    let copy = futures::executor::block_on(DeviceCopies::open(dir.clone()).read("u-me", "ws-1"))
        .unwrap()
        .unwrap();
    assert!(copy.tables.values().all(|t| t.rows.is_empty()));
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn account_deletion_drops_what_waits_too() {
    let dir = folder("drop");
    let data = TasksData::new(DeviceCopies::open(dir.clone()));
    let copies = DeviceCopies::open(dir.clone());
    seeded(&copies);
    drop(copies);
    data.wipe("u-me", false);
    assert_eq!(data.waiting("u-me"), 0);
    let _ = std::fs::remove_dir_all(dir);
}
