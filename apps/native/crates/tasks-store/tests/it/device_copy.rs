//! The device copy on SQLite (NT-4), ported from the web copy's contract:
//! `apps/app/src/lib/sync/cache.ts` (one record per person and workspace, `ownedCopies`'s cut-down
//! to the queue), `apps/app/src/lib/sync/store.ts` (`hydrate`: a copy from another version keeps
//! only its outbox; `schedulePersist`: throttled, not debounced) and `store.test.ts` ("an older
//! build's copy is read again, but what waited in it is still sent"). The trap: the file holds
//! customer data, so each person has their own file and a sign-out leaves only what waits to sync.

use std::collections::HashSet;

use futures::executor::block_on;
use moduo_sync_kernel::registry::CopyStore;
use moduo_tasks_store::device_copy::{
    CopyMeta, CopyRow, CopyWrite, DeviceCopies, OutboxRow, TableWrite, Throttle, COPY_VERSION,
};

fn row(id: &str, stamp: &str, json: &str) -> CopyRow {
    CopyRow {
        id: id.into(),
        stamp: Some(stamp.into()),
        json: json.into(),
    }
}

fn entry(id: &str) -> OutboxRow {
    OutboxRow {
        id: id.into(),
        json: format!("{{\"id\":\"{id}\"}}"),
    }
}

fn meta(version: i64) -> CopyMeta {
    CopyMeta {
        version,
        rest_loaded: true,
        full_read_at: Some(1_700_000_000_000),
    }
}

fn first_write(version: i64) -> CopyWrite {
    CopyWrite {
        tables: vec![(
            "tasks".into(),
            TableWrite {
                replace: true,
                upserts: vec![
                    row("a", "s1", r#"{"title":"A"}"#),
                    row("b", "s2", r#"{"title":"B"}"#),
                ],
                deletes: vec![],
                cursor: Some(Some("s2".into())),
            },
        )],
        meta: Some(meta(version)),
        outbox: Some(vec![entry("e1")]),
    }
}

fn copies() -> (tempfile::TempDir, DeviceCopies) {
    let dir = tempfile::tempdir().unwrap();
    let copies = DeviceCopies::open(dir.path().to_path_buf());
    (dir, copies)
}

#[test]
fn a_copy_round_trips() {
    let (_dir, copies) = copies();
    block_on(copies.write("u1", "w1", first_write(COPY_VERSION))).unwrap();
    // Changed rows only: one upsert and one delete, the rest stays.
    block_on(copies.write(
        "u1",
        "w1",
        CopyWrite {
            tables: vec![(
                "tasks".into(),
                TableWrite {
                    replace: false,
                    upserts: vec![row("c", "s3", r#"{"title":"C"}"#)],
                    deletes: vec!["a".into()],
                    cursor: Some(Some("s3".into())),
                },
            )],
            meta: None,
            outbox: None,
        },
    ))
    .unwrap();
    let copy = block_on(copies.read("u1", "w1")).unwrap().unwrap();
    assert_eq!(copy.meta, meta(COPY_VERSION));
    let tasks = &copy.tables["tasks"];
    let mut ids: Vec<_> = tasks.rows.iter().map(|r| r.id.as_str()).collect();
    ids.sort();
    assert_eq!(ids, ["b", "c"]);
    assert_eq!(tasks.cursor.as_deref(), Some("s3"));
    assert_eq!(copy.outbox, vec![entry("e1")]);
    // Survives a reopen (the file, not memory).
    drop(copies);
    let again = DeviceCopies::open(_dir.path().to_path_buf());
    let copy = block_on(again.read("u1", "w1")).unwrap().unwrap();
    assert_eq!(copy.tables["tasks"].rows.len(), 2);
    assert_eq!(block_on(again.read("u1", "w2")).unwrap(), None);
}

#[test]
fn an_older_version_keeps_only_the_queue() {
    let (_dir, copies) = copies();
    block_on(copies.write("u1", "w1", first_write(COPY_VERSION - 1))).unwrap();
    let copy = block_on(copies.read("u1", "w1")).unwrap().unwrap();
    assert!(
        copy.tables.is_empty(),
        "an older build's rows are read again"
    );
    assert!(!copy.meta.rest_loaded);
    assert_eq!(copy.meta.full_read_at, None);
    assert_eq!(
        copy.outbox,
        vec![entry("e1")],
        "what waited in it is still sent"
    );
}

#[test]
fn a_wipe_keeps_waiting_writes() {
    let (_dir, copies) = copies();
    block_on(copies.write("u1", "w1", first_write(COPY_VERSION))).unwrap();
    block_on(copies.write("u1", "w2", first_write(COPY_VERSION))).unwrap();
    let keys = block_on(CopyStore::<OutboxRow>::keys(&copies)).unwrap();
    assert_eq!(keys, ["u1:w1", "u1:w2"]);

    // w1: the stored entry, one still in memory, one already sent (handled).
    let handled: HashSet<String> = ["e1".to_string()].into();
    let kept =
        block_on(copies.keep_only_waiting("u1:w1", &[entry("e2"), entry("e3")], &handled)).unwrap();
    assert_eq!(kept, Some(2));
    let copy = block_on(copies.read("u1", "w1")).unwrap().unwrap();
    assert!(copy.tables.is_empty());
    assert_eq!(copy.outbox, vec![entry("e2"), entry("e3")]);

    // w2: nothing waits once e1 is handled: the caller deletes it.
    assert_eq!(
        block_on(copies.keep_only_waiting("u1:w2", &[], &handled)).unwrap(),
        Some(0)
    );
    block_on(CopyStore::<OutboxRow>::delete_where(&copies, &|k| {
        k == "u1:w2"
    }))
    .unwrap();
    assert_eq!(block_on(copies.read("u1", "w2")).unwrap(), None);
    assert_eq!(
        block_on(CopyStore::<OutboxRow>::keys(&copies)).unwrap(),
        ["u1:w1"]
    );

    block_on(CopyStore::<OutboxRow>::clear(&copies)).unwrap();
    assert!(block_on(CopyStore::<OutboxRow>::keys(&copies))
        .unwrap()
        .is_empty());
}

#[test]
fn two_people_on_one_device_have_separate_files() {
    let (dir, copies) = copies();
    block_on(copies.write("u1", "w1", first_write(COPY_VERSION))).unwrap();
    assert_eq!(block_on(copies.read("u2", "w1")).unwrap(), None);
    block_on(copies.write(
        "u2",
        "w1",
        CopyWrite {
            outbox: Some(vec![entry("x")]),
            ..first_write(COPY_VERSION)
        },
    ))
    .unwrap();
    assert!(dir.path().join("people/u1/tasks.db").is_file());
    assert!(dir.path().join("people/u2/tasks.db").is_file());
    assert_eq!(
        block_on(copies.read("u1", "w1")).unwrap().unwrap().outbox,
        vec![entry("e1")]
    );
    assert_eq!(
        block_on(copies.read("u2", "w1")).unwrap().unwrap().outbox,
        vec![entry("x")]
    );
    let keys = block_on(CopyStore::<OutboxRow>::keys(&copies)).unwrap();
    assert_eq!(keys, ["u1:w1", "u2:w1"]);
    // An id that could leave the data folder gets no file.
    assert!(block_on(copies.write("../u1", "w1", first_write(COPY_VERSION))).is_err());
}

#[test]
fn a_crash_between_writes_leaves_the_last_complete_copy() {
    let (_dir, copies) = copies();
    block_on(copies.write("u1", "w1", first_write(COPY_VERSION))).unwrap();
    // A write that fails part way (its second table can't be named) lands nothing of itself.
    let broken = CopyWrite {
        tables: vec![
            (
                "tasks".into(),
                TableWrite {
                    replace: true,
                    upserts: vec![row("z", "s9", "{}")],
                    deletes: vec![],
                    cursor: Some(Some("s9".into())),
                },
            ),
            ("bad name;".into(), TableWrite::default()),
        ],
        meta: Some(meta(COPY_VERSION)),
        outbox: Some(vec![]),
    };
    assert!(block_on(copies.write("u1", "w1", broken)).is_err());
    let copy = block_on(copies.read("u1", "w1")).unwrap().unwrap();
    let mut ids: Vec<_> = copy.tables["tasks"]
        .rows
        .iter()
        .map(|r| r.id.clone())
        .collect();
    ids.sort();
    assert_eq!(ids, ["a", "b"]);
    assert_eq!(copy.tables["tasks"].cursor.as_deref(), Some("s2"));
    assert_eq!(copy.outbox, vec![entry("e1")]);
}

#[test]
fn writes_are_throttled_not_delayed_forever() {
    let mut throttle = Throttle::new(800);
    assert_eq!(throttle.due_at(), None);
    // A change every 100 ms for 5 s: the first write is due 800 ms after the first change,
    // not put off by the ones after it (a debounce would never fire).
    let mut fired = vec![];
    for now in (0..5_000).step_by(100) {
        if throttle.take_due(now) {
            fired.push(now);
        }
        throttle.changed(now);
        if now < 800 {
            assert_eq!(throttle.due_at(), Some(800));
        }
    }
    assert_eq!(fired.first(), Some(&800));
    assert!(fired.len() >= 5, "kept writing: {fired:?}");
    // Nothing changed since the last write: nothing is due.
    assert!(throttle.take_due(10_000));
    assert!(!throttle.take_due(20_000));
}
