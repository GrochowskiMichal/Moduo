//! NT-49: Recently deleted, ported one to one from `trash.test.ts` (U6-3): a bucket deleted with
//! its tasks is one entry, everything else deleted on its own is its own, newest first, and
//! nothing past its 30 days.

use jiff::tz::TimeZone;
use jiff::Timestamp;
use moduo_contracts::vocab::LabelColor;
use moduo_tasks_core::trash::*;

const T0: &str = "2026-10-09T12:00:00.000Z";

fn now() -> Timestamp {
    T0.parse().unwrap()
}

fn days_ago(n: f64) -> String {
    let ms = now().as_millisecond() - (n * 86_400_000.0) as i64;
    Timestamp::from_millisecond(ms).unwrap().to_string()
}

fn bucket(
    id: &str,
    name: &str,
    deleted_at: String,
    color: Option<&str>,
    batch: &str,
    moved: &[&str],
) -> TrashedBucket {
    TrashedBucket {
        id: id.into(),
        name: name.into(),
        color: color.map(str::to_string),
        deleted_at: Some(deleted_at),
        batch_id: Some(batch.into()),
        moved_task_ids: moved.iter().map(|s| s.to_string()).collect(),
    }
}

fn task(
    id: &str,
    bucket_id: &str,
    deleted_at: String,
    title: Option<&str>,
    batch: Option<&str>,
) -> TrashedTask {
    TrashedTask {
        id: id.into(),
        title: title.unwrap_or(id).into(),
        bucket_id: bucket_id.into(),
        deleted_at: Some(deleted_at),
        batch_id: batch.map(str::to_string),
    }
}

fn trash() -> TasksTrash {
    TasksTrash {
        buckets: vec![
            bucket("mkt", "Marketing", days_ago(1.0), Some("teal"), "b1", &[]),
            bucket("ops", "Ops", days_ago(3.0), None, "b2", &["t9", "t10"]),
            bucket("old", "Ancient", days_ago(31.0), None, "b3", &[]),
        ],
        tasks: vec![
            task("m1", "mkt", days_ago(1.0), None, Some("b1")),
            task("m2", "mkt", days_ago(1.0), None, Some("b1")),
            task("solo", "inbox", days_ago(0.5), Some("Call Ola"), None),
            task("in-gone", "mkt", days_ago(5.0), Some("  "), None),
            task("stale", "inbox", days_ago(40.0), None, None),
        ],
    }
}

fn bucket_name(id: &str) -> Option<String> {
    (id == "inbox").then(|| "Inbox".to_string())
}

fn entries() -> Vec<TrashEntry> {
    trash_entries(Some(&trash()), bucket_name, now())
}

#[test]
fn folds_a_buckets_batch_into_one_entry_and_lists_the_rest_newest_first() {
    let e = entries();
    let ids: Vec<(TrashKind, &str)> = e.iter().map(|x| (x.kind(), x.id())).collect();
    assert_eq!(
        ids,
        vec![
            (TrashKind::Task, "solo"),
            (TrashKind::Bucket, "mkt"),
            (TrashKind::Bucket, "ops"),
            (TrashKind::Task, "in-gone"),
        ]
    );
    match &e[1] {
        TrashEntry::Bucket {
            name,
            color,
            deleted_tasks,
            ..
        } => {
            assert_eq!(
                (name.as_str(), *color, *deleted_tasks),
                ("Marketing", LabelColor::Teal, 2)
            );
        }
        other => panic!("{other:?}"),
    }
    match &e[2] {
        TrashEntry::Bucket {
            color,
            deleted_tasks,
            moved_tasks,
            ..
        } => {
            assert_eq!(
                (*deleted_tasks, *moved_tasks, *color),
                (0, 2, LabelColor::Gray)
            );
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn names_where_a_task_was_falling_back_to_a_deleted_buckets_name_and_titles_untitled_ones() {
    let e = entries();
    let find = |id: &str| e.iter().find(|x| x.id() == id).cloned().unwrap();
    assert_eq!(
        find("solo"),
        TrashEntry::Task {
            id: "solo".into(),
            title: "Call Ola".into(),
            deleted_at: days_ago(0.5),
            bucket_name: Some("Inbox".into()),
        }
    );
    match find("in-gone") {
        TrashEntry::Task {
            title, bucket_name, ..
        } => {
            assert_eq!(title, "Untitled");
            assert_eq!(bucket_name.as_deref(), Some("Marketing"));
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn leaves_out_anything_past_its_30_days_and_nothing_is_listed_before_the_read() {
    let ids: Vec<String> = entries().iter().map(|e| e.id().to_string()).collect();
    assert!(!ids.contains(&"old".to_string()));
    assert!(!ids.contains(&"stale".to_string()));
    assert!(trash_entries(None, bucket_name, now()).is_empty());
}

#[test]
fn counts_whole_days_left_0_on_the_last_day() {
    assert_eq!(trash_days_left(&days_ago(0.0), now()), 30);
    assert_eq!(trash_days_left(&days_ago(1.0), now()), 29);
    assert_eq!(trash_days_left(&days_ago(29.5), now()), 0);
    assert_eq!(trash_days_left(&days_ago(45.0), now()), 0);
}

#[test]
fn says_when_it_was_deleted() {
    let tz = TimeZone::UTC;
    assert_eq!(trash_age_label(&days_ago(0.0), now(), &tz), "Deleted today");
    assert_eq!(
        trash_age_label(&days_ago(1.0), now(), &tz),
        "Deleted yesterday"
    );
    assert_eq!(
        trash_age_label(&days_ago(3.0), now(), &tz),
        "Deleted 3 days ago"
    );
}
