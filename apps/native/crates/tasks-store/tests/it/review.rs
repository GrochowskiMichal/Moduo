//! Review tests for NT-4: a damaged file, a copy from another version, unsafe person ids.

use std::collections::HashSet;

use futures::executor::block_on;
use moduo_sync_kernel::registry::CopyStore;
use moduo_tasks_store::device_copy::{
    CopyMeta, CopyRow, CopyWrite, DeviceCopies, OutboxRow, TableWrite, COPY_VERSION,
};

fn row(id: &str) -> CopyRow {
    CopyRow {
        id: id.into(),
        stamp: Some("s".into()),
        json: "{}".into(),
    }
}

fn meta(version: i64) -> CopyMeta {
    CopyMeta {
        version,
        rest_loaded: true,
        full_read_at: None,
    }
}

fn table(name: &str, ids: &[&str], cursor: &str) -> (String, TableWrite) {
    (
        name.into(),
        TableWrite {
            replace: false,
            upserts: ids.iter().map(|i| row(i)).collect(),
            deletes: vec![],
            cursor: Some(Some(cursor.into())),
        },
    )
}

fn old_copy(copies: &DeviceCopies) {
    block_on(copies.write(
        "u1",
        "w1",
        CopyWrite {
            tables: vec![
                table("tasks", &["a"], "c1"),
                table("projects", &["p"], "c2"),
            ],
            meta: Some(meta(COPY_VERSION - 1)),
            outbox: Some(vec![OutboxRow {
                id: "e1".into(),
                json: "{}".into(),
            }]),
        },
    ))
    .unwrap();
}

fn current_write_of_tasks() -> CopyWrite {
    CopyWrite {
        tables: vec![table("tasks", &["b"], "c3")],
        meta: Some(meta(COPY_VERSION)),
        outbox: None,
    }
}

fn copies() -> (tempfile::TempDir, DeviceCopies) {
    let dir = tempfile::tempdir().unwrap();
    let copies = DeviceCopies::open(dir.path().to_path_buf());
    (dir, copies)
}

#[test]
fn a_damaged_file_of_another_person_does_not_stop_clearing() {
    let (dir, copies) = copies();
    block_on(copies.write("u1", "w1", current_write_of_tasks())).unwrap();
    let bad = dir.path().join("people").join("bad");
    std::fs::create_dir_all(&bad).unwrap();
    std::fs::write(bad.join("tasks.db"), vec![7u8; 4096]).unwrap();
    block_on(CopyStore::<OutboxRow>::clear(&copies)).unwrap();
    assert_eq!(block_on(copies.read("u1", "w1")).unwrap(), None);
    let _ = block_on(CopyStore::<OutboxRow>::keep_only_waiting(
        &copies,
        "u1:w1",
        &[],
        &HashSet::new(),
    ))
    .unwrap();
}

#[test]
fn a_damaged_own_file_reopens_empty() {
    let dir = tempfile::tempdir().unwrap();
    let path = DeviceCopies::file_of(dir.path(), "u1").unwrap();
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, vec![7u8; 4096]).unwrap();
    let copies = DeviceCopies::open(dir.path().to_path_buf());
    assert_eq!(block_on(copies.read("u1", "w1")).unwrap(), None);
    block_on(copies.write("u1", "w1", current_write_of_tasks())).unwrap();
    assert!(block_on(copies.read("u1", "w1")).unwrap().is_some());
}

#[test]
fn another_version_is_dropped_after_a_read_then_a_write() {
    let (_dir, copies) = copies();
    old_copy(&copies);
    let first = block_on(copies.read("u1", "w1")).unwrap().unwrap();
    assert!(first.tables.is_empty());
    assert_eq!(first.outbox.len(), 1);
    block_on(copies.write("u1", "w1", current_write_of_tasks())).unwrap();
    let copy = block_on(copies.read("u1", "w1")).unwrap().unwrap();
    assert!(!copy.tables.contains_key("projects"));
    let tasks = &copy.tables["tasks"];
    assert_eq!(
        tasks.rows.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(),
        ["b"]
    );
    assert_eq!(tasks.cursor.as_deref(), Some("c3"));
    assert_eq!(copy.outbox.len(), 1);
}

#[test]
fn another_version_is_dropped_by_a_current_write() {
    let (_dir, copies) = copies();
    old_copy(&copies);
    block_on(copies.write("u1", "w1", current_write_of_tasks())).unwrap();
    let copy = block_on(copies.read("u1", "w1")).unwrap().unwrap();
    assert!(!copy.tables.contains_key("projects"));
    assert_eq!(copy.tables["tasks"].rows.len(), 1);
    assert_eq!(copy.outbox.len(), 1);
}

#[test]
fn unsafe_person_ids_get_no_file() {
    let (dir, copies) = copies();
    for id in [".", "..", "a/b", "a:b", "", "a\\b"] {
        assert!(
            block_on(copies.write(id, "w1", current_write_of_tasks())).is_err(),
            "{id:?}"
        );
        assert!(
            block_on(copies.read(id, "w1")).is_err()
                || block_on(copies.read(id, "w1")).unwrap().is_none()
        );
    }
    let mut found = vec![];
    let mut stack = vec![dir.path().to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in std::fs::read_dir(&d).unwrap() {
            let p = e.unwrap().path();
            if p.is_dir() {
                stack.push(p)
            } else {
                found.push(p)
            }
        }
    }
    assert!(found.is_empty(), "{found:?}");
}
