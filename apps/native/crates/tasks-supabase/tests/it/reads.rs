//! NT-5: the Tasks reads, against the fake server (NF-25). Moved from tasks-store with the reads (NB-1). Ported one to one from
//! `apps/app/src/lib/runtime.web.test.ts` (17 cases; the 11 that cover reads, run through the read
//! path) and `apps/app/src/lib/runtime.web.tasks.509-1.variant.test.ts` (3 cases, all writes: none
//! here), plus the brief's own cases for keyset paging, the two-stream cursor and the grant feed.
//!
//! Not ported (writes, NT-11): `patchTask sends only changed columns` (5), `creating a task` (1)
//! and the three 509-1 cases (`updateTask` and `upsertTask`).
//!
//! The trap: a delta never shows rows you lost access to, and a read capped without a sign is
//! silent loss. Every read here is filtered by workspace, paged by key, and reads one past its cap.

use std::sync::Arc;

use jiff::tz::TimeZone;
use moduo_auth::{Auth, FixedClock, MemoryStore, Session, SessionStore, User};
use moduo_contracts::model::{Task, TaskQueueEntry};
use moduo_contracts::task_rows::{task_queue_row_to_model, task_row_to_model};
use moduo_supabase::testing::{Fake, Seen};
use moduo_supabase::{Client, Error};
use moduo_tasks_store::reads::{sort_queue_entries, Part, ReadInput, SyncTable};
use moduo_tasks_supabase::reads::{
    access_changes, is_missing_column, is_missing_function, is_missing_table, read, read_raw,
    search_tasks, sync_ids,
};
use serde_json::{json, Value};

async fn signed_in(fake: &Fake) -> Client {
    let store = Arc::new(MemoryStore::default());
    store
        .save(&Session {
            access_token: "at-1".into(),
            refresh_token: "rt-1".into(),
            expires_at: 2_000_000_000,
            user: User {
                id: "u-1".into(),
                email: None,
            },
        })
        .unwrap();
    let auth = Arc::new(Auth::new(
        &fake.url,
        "pub-key",
        store,
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    auth.restore().await.unwrap();
    Client::new(&fake.url, "pub-key", auth)
}

/// A request's query, decoded, in order.
fn params(seen: &Seen) -> Vec<(String, String)> {
    url::form_urlencoded::parse(seen.query.as_bytes())
        .into_owned()
        .collect()
}

fn param(seen: &Seen, key: &str) -> Option<String> {
    params(seen)
        .into_iter()
        .find(|(k, _)| k == key)
        .map(|(_, v)| v)
}

fn has_param(seen: &Seen, key: &str, value: &str) -> bool {
    params(seen).iter().any(|(k, v)| k == key && v == value)
}

fn requests(fake: &Fake, path: &str) -> Vec<Seen> {
    fake.all().into_iter().filter(|s| s.path == path).collect()
}

fn page(rows: &[Value]) -> String {
    serde_json::to_string(rows).unwrap()
}

/// A stamp for row n: ten rows per second, so pages share stamps across their edges.
fn stamp(n: usize) -> String {
    format!(
        "2026-11-28T10:{:02}:{:02}.000000+00:00",
        n / 600,
        (n / 10) % 60
    )
}

fn utc_task(raw: &Value) -> Result<Task, moduo_contracts::task_rows::RowError> {
    task_row_to_model(raw, &TimeZone::UTC)
}

fn refused(code: &str, message: &str) -> Error {
    Error::Refused {
        status: 400,
        code: Some(code.into()),
        message: message.into(),
        details: None,
        hint: None,
    }
}

// ── runtime.web.test.ts: the mapper boundary ────────────────────────────────

fn valid_task() -> Value {
    json!({
        "id": "t1",
        "workspace_id": "w1",
        "bucket_id": "b1",
        "title": "Ok",
        "status": "todo",
        "created_at": "2026-08-17T00:00:00Z",
        "updated_at": "2026-08-17T00:00:00Z",
    })
}

#[tokio::test]
async fn maps_a_valid_fixture_identically() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/tasks", 200, &page(&[valid_task()]));
    let c = signed_in(&fake).await;
    let out = read(&c, &ReadInput::new("w1", SyncTable::Tasks), utc_task)
        .await
        .unwrap();
    assert_eq!(out.rows.len(), 1);
    assert_eq!(out.rows[0].title, "Ok");
}

#[tokio::test]
async fn skips_a_malformed_rpc_row_fixture_in_list_reads() {
    let fake = Fake::start().await;
    fake.answer(
        "/rest/v1/tasks",
        200,
        &page(&[valid_task(), json!({"status": "nope"})]),
    );
    let c = signed_in(&fake).await;
    let out = read(&c, &ReadInput::new("w1", SyncTable::Tasks), utc_task)
        .await
        .unwrap();
    assert_eq!(out.rows.len(), 1);
}

// ── runtime.web.test.ts: reading a task row ─────────────────────────────────

fn task_row(over: Value) -> Value {
    let mut row = json!({
        "id": "t1",
        "workspace_id": "w1",
        "bucket_id": "b1",
        "status": "todo",
        "created_at": "2026-10-01T00:00:00Z",
        "updated_at": "2026-10-01T00:00:00Z",
    });
    for (k, v) in over.as_object().unwrap() {
        row[k] = v.clone();
    }
    row
}

async fn read_one_task(row: Value) -> Task {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/tasks", 200, &page(&[row]));
    let c = signed_in(&fake).await;
    let mut out = read(&c, &ReadInput::new("w1", SyncTable::Tasks), utc_task)
        .await
        .unwrap();
    assert_eq!(out.rows.len(), 1, "the row reads");
    out.rows.remove(0)
}

#[tokio::test]
async fn maps_creator_and_assignee_separately() {
    let t = read_one_task(task_row(
        json!({"owner_id": "u1", "assignee_id": "u2", "creator_unknown": false}),
    ))
    .await;
    assert_eq!(t.creator_id, "u1");
    assert_eq!(t.assignee_id.as_deref(), Some("u2"));
    assert!(!t.creator_unknown);
}

#[tokio::test]
async fn unassigned_is_a_null_assignee() {
    let t = read_one_task(task_row(
        json!({"owner_id": "u1", "assignee_id": null, "creator_unknown": false}),
    ))
    .await;
    assert_eq!(t.assignee_id, None);
}

#[tokio::test]
async fn a_row_from_before_the_migration_shows_owner_id_as_the_assignee_and_claims_no_creator() {
    let t = read_one_task(task_row(json!({"owner_id": "u2"}))).await;
    assert_eq!(t.assignee_id.as_deref(), Some("u2"));
    assert!(t.creator_unknown);
}

#[tokio::test]
async fn keeps_the_servers_unknown_creator_flag() {
    let t = read_one_task(task_row(
        json!({"owner_id": "u2", "assignee_id": "u2", "creator_unknown": true}),
    ))
    .await;
    assert!(t.creator_unknown);
}

// ── runtime.web.test.ts: deploy-gap detection ───────────────────────────────

#[test]
fn recognises_postgrests_missing_column_and_missing_function_answers() {
    assert!(is_missing_column(
        Some(&refused(
            "PGRST204",
            "Could not find the 'assignee_id' column of 'tasks' in the schema cache"
        )),
        "assignee_id"
    ));
    assert!(!is_missing_column(
        Some(&refused("PGRST204", "… 'title' column …")),
        "assignee_id"
    ));
    assert!(!is_missing_column(
        Some(&refused("23505", "assignee_id")),
        "assignee_id"
    ));
    assert!(is_missing_function(
        Some(&refused(
            "PGRST202",
            "Could not find the function public.tasks_op_assign(p_assignee_id, …) in the schema cache"
        )),
        "tasks_op_assign"
    ));
    assert!(!is_missing_function(
        Some(&refused("42501", "tasks_op_assign")),
        "tasks_op_assign"
    ));
    assert!(!is_missing_function(None, "tasks_op_assign"));
}

// ── runtime.web.test.ts: personal queue rows (TV-D2) ────────────────────────

fn queue_row(over: Value) -> Value {
    let mut row = json!({
        "id": "q1",
        "workspace_id": "w1",
        "user_id": "u1",
        "task_id": "t1",
        "position": "000000mh34",
        "queued_at": "2026-10-08T10:00:00Z",
        "updated_at": "2026-10-08T10:00:00Z",
    });
    for (k, v) in over.as_object().unwrap() {
        if v.is_null() {
            row.as_object_mut().unwrap().remove(k);
        } else {
            row[k] = v.clone();
        }
    }
    row
}

#[tokio::test]
async fn maps_a_task_queue_row() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/task_queue", 200, &page(&[queue_row(json!({}))]));
    let c = signed_in(&fake).await;
    let out = read(
        &c,
        &ReadInput::new("w1", SyncTable::Queue),
        task_queue_row_to_model,
    )
    .await
    .unwrap();
    assert_eq!(
        out.rows,
        vec![TaskQueueEntry {
            id: "q1".into(),
            workspace_id: "w1".into(),
            user_id: "u1".into(),
            task_id: "t1".into(),
            position: "000000mh34".into(),
            queued_at: "2026-10-08T10:00:00Z".into(),
            updated_at: "2026-10-08T10:00:00Z".into(),
        }]
    );
}

#[tokio::test]
async fn refuses_a_row_without_a_task_or_a_position() {
    // `task_id: undefined` is a row without the column (null here removes it).
    assert!(task_queue_row_to_model(&queue_row(json!({"task_id": null}))).is_err());
    assert!(task_queue_row_to_model(&queue_row(json!({"position": ""}))).is_err());
    let fake = Fake::start().await;
    fake.answer(
        "/rest/v1/task_queue",
        200,
        &page(&[
            queue_row(json!({"task_id": null})),
            queue_row(json!({"position": ""})),
        ]),
    );
    let c = signed_in(&fake).await;
    let out = read(
        &c,
        &ReadInput::new("w1", SyncTable::Queue),
        task_queue_row_to_model,
    )
    .await
    .unwrap();
    assert!(out.rows.is_empty(), "a read drops both");
}

#[test]
fn orders_by_person_then_position_bytewise_then_id() {
    let e = |id: &str, user: &str, position: &str| {
        task_queue_row_to_model(&queue_row(
            json!({"id": id, "user_id": user, "position": position}),
        ))
        .unwrap()
    };
    let sorted = sort_queue_entries(vec![
        e("a", "u2", "000000mh34"),
        // A subdivided key sorts right after its prefix, as in the database.
        e("b", "u1", "000000mh34i"),
        e("c", "u1", "000000mh34"),
        e("d", "u1", "0000018y68"),
        e("e", "u1", "000000mh34"),
    ]);
    let ids: Vec<&str> = sorted.iter().map(|x| x.id.as_str()).collect();
    assert_eq!(ids, ["c", "e", "b", "d", "a"]);
}

#[test]
fn recognises_a_queue_table_that_isnt_there_yet() {
    assert!(is_missing_table(
        Some(&refused(
            "PGRST205",
            "Could not find the table 'public.task_queue' in the schema cache"
        )),
        "task_queue"
    ));
    assert!(is_missing_table(
        Some(&refused(
            "42P01",
            r#"relation "public.task_queue" does not exist"#
        )),
        "task_queue"
    ));
    assert!(!is_missing_table(
        Some(&refused("42501", "task_queue")),
        "task_queue"
    ));
    assert!(!is_missing_table(None, "task_queue"));
}

// ── The brief's cases ───────────────────────────────────────────────────────

fn tag(n: usize) -> Value {
    json!({
        "id": format!("g{n:05}"),
        "workspace_id": "w1",
        "name": format!("tag {n}"),
        "updated_at": stamp(n),
        "deleted_at": null,
    })
}

#[tokio::test]
async fn a_delta_pages_by_stamp_then_id_and_reads_one_row_past_the_cap() {
    let fake = Fake::start().await;
    // tags: cap 1000, so a delta reads max(1000, 5000) = 5000, and asks for one row more.
    let all: Vec<Value> = (0..5001).map(tag).collect();
    for chunk in all.chunks(1000) {
        fake.answer("/rest/v1/tags", 200, &page(chunk));
    }
    let c = signed_in(&fake).await;
    let since = "2026-11-28T09:59:00+00:00";
    let out = read_raw(&c, &ReadInput::new("w1", SyncTable::Tags).since(since))
        .await
        .unwrap();
    let seen = requests(&fake, "/rest/v1/tags");
    assert_eq!(seen.len(), 6, "five full pages and one row past the cap");
    let limits: Vec<String> = seen.iter().map(|s| param(s, "limit").unwrap()).collect();
    assert_eq!(limits, ["1000", "1000", "1000", "1000", "1000", "1"]);
    for s in &seen {
        assert!(has_param(s, "workspace_id", "eq.w1"));
        assert!(has_param(s, "updated_at", &format!("gte.{since}")));
        assert_eq!(param(s, "order").as_deref(), Some("updated_at.asc,id.asc"));
        assert_eq!(
            param(s, "deleted_at"),
            None,
            "a delta reads deleted rows too"
        );
    }
    assert_eq!(param(&seen[0], "or"), None, "the first page has no keyset");
    let last = &all[999];
    assert_eq!(
        param(&seen[1], "or").unwrap(),
        format!(
            "(updated_at.gt.\"{at}\",and(updated_at.eq.\"{at}\",id.gt.{id}))",
            at = last["updated_at"].as_str().unwrap(),
            id = last["id"].as_str().unwrap()
        ),
        "the next page starts after the last (stamp, id) read"
    );
    assert_eq!(out.rows.len(), 5000, "never more than the cap");
    let cut = out.truncated.expect("the cap is shown");
    assert_eq!(cut.scope, "tags");
    assert_eq!(cut.shown, 5000);
    assert_eq!(cut.total, None);
    assert_eq!(
        out.max_updated_at.as_deref(),
        Some(stamp(4999).as_str()),
        "the newest stamp among the rows kept"
    );
}

#[tokio::test]
async fn a_delta_lists_soft_deleted_rows_apart_and_counts_their_stamps() {
    let fake = Fake::start().await;
    let mut gone = tag(2);
    gone["deleted_at"] = json!("2026-11-28T11:00:00+00:00");
    gone["updated_at"] = json!("2026-11-28T11:00:00+00:00");
    fake.answer("/rest/v1/tags", 200, &page(&[tag(1), gone]));
    let c = signed_in(&fake).await;
    let out = read_raw(
        &c,
        &ReadInput::new("w1", SyncTable::Tags).since("2026-11-28T09:00:00+00:00"),
    )
    .await
    .unwrap();
    assert_eq!(out.rows.len(), 1);
    assert_eq!(out.deleted, ["g00002"]);
    assert_eq!(
        out.max_updated_at.as_deref(),
        Some("2026-11-28T11:00:00+00:00")
    );
    assert!(out.truncated.is_none());
}

#[tokio::test]
async fn a_first_load_pages_live_rows_by_id() {
    let fake = Fake::start().await;
    let all: Vec<Value> = (0..1500).map(tag).collect();
    fake.answer("/rest/v1/sections", 200, &page(&all[..1000]));
    fake.answer("/rest/v1/sections", 200, &page(&all[1000..]));
    let c = signed_in(&fake).await;
    let out = read_raw(&c, &ReadInput::new("w1", SyncTable::Sections))
        .await
        .unwrap();
    assert_eq!(out.rows.len(), 1500);
    assert!(out.truncated.is_none());
    let seen = requests(&fake, "/rest/v1/sections");
    assert_eq!(seen.len(), 2);
    assert!(has_param(&seen[0], "deleted_at", "is.null"));
    assert_eq!(param(&seen[0], "order").as_deref(), Some("id.asc"));
    assert_eq!(param(&seen[0], "limit").as_deref(), Some("1000"));
    assert_eq!(param(&seen[0], "id"), None);
    assert!(has_param(&seen[1], "id", "gt.g00999"));
    // sections: cap 10000, so a full page again
    assert_eq!(param(&seen[1], "limit").as_deref(), Some("1000"));
}

#[tokio::test]
async fn tasks_load_open_first_then_the_rest_under_the_closed_cap() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/tasks", 200, "[]");
    let c = signed_in(&fake).await;
    read_raw(&c, &ReadInput::new("w1", SyncTable::Tasks).part(Part::Open))
        .await
        .unwrap();
    let open = fake.last("/rest/v1/tasks").unwrap();
    assert!(has_param(&open, "status_category", "in.(todo,in_progress)"));
    assert!(has_param(&open, "deleted_at", "is.null"));
    read_raw(&c, &ReadInput::new("w1", SyncTable::Tasks).part(Part::Rest))
        .await
        .unwrap();
    let rest = fake.last("/rest/v1/tasks").unwrap();
    assert_eq!(
        param(&rest, "or").as_deref(),
        Some("(status_category.is.null,status_category.not.in.(todo,in_progress))")
    );
    // A delta ignores the part.
    read_raw(
        &c,
        &ReadInput::new("w1", SyncTable::Tasks)
            .part(Part::Open)
            .since("2026-11-28T10:00:00+00:00"),
    )
    .await
    .unwrap();
    let delta = fake.last("/rest/v1/tasks").unwrap();
    assert_eq!(param(&delta, "status_category"), None);
    assert_eq!(param(&delta, "or"), None);
}

#[tokio::test]
async fn rows_and_tombstones_share_one_cursor_that_stops_at_the_earlier_cut() {
    let fake = Fake::start().await;
    // task_queue: rows cut at 5000 (their last stamp late), tombstones cut at 5000 (earlier).
    let rows: Vec<Value> = (0..5001)
        .map(|n| {
            json!({
                "id": format!("q{n:05}"), "workspace_id": "w1", "user_id": "u1",
                "task_id": format!("t{n}"), "position": "a", "queued_at": stamp(n),
                "updated_at": stamp(n + 3000),
            })
        })
        .collect();
    let graves: Vec<Value> = (0..5001)
        .map(|n| json!({"row_id": format!("x{n:05}"), "deleted_at": stamp(n)}))
        .collect();
    for chunk in rows.chunks(1000) {
        fake.answer("/rest/v1/task_queue", 200, &page(chunk));
    }
    for chunk in graves.chunks(1000) {
        fake.answer("/rest/v1/sync_tombstones", 200, &page(chunk));
    }
    let c = signed_in(&fake).await;
    let since = "2026-11-28T09:00:00+00:00";
    let out = read(
        &c,
        &ReadInput::new("w1", SyncTable::Queue).since(since),
        task_queue_row_to_model,
    )
    .await
    .unwrap();
    assert_eq!(out.rows.len(), 5000);
    assert_eq!(out.deleted.len(), 5000);
    assert_eq!(
        out.max_updated_at.as_deref(),
        Some(stamp(4999).as_str()),
        "the earlier of the two cuts"
    );
    assert_eq!(out.truncated.unwrap().scope, "queued tasks");
    let q = requests(&fake, "/rest/v1/task_queue");
    assert_eq!(
        param(&q[0], "deleted_at"),
        None,
        "a tombstoned table has no deleted_at"
    );
    assert!(has_param(&q[0], "updated_at", &format!("gte.{since}")));
    let g = requests(&fake, "/rest/v1/sync_tombstones");
    assert_eq!(g.len(), 6);
    assert!(has_param(&g[0], "table_name", "eq.task_queue"));
    assert!(has_param(&g[0], "workspace_id", "eq.w1"));
    assert!(has_param(&g[0], "deleted_at", &format!("gte.{since}")));
    assert_eq!(param(&g[0], "select").as_deref(), Some("row_id,deleted_at"));
    assert_eq!(
        param(&g[0], "order").as_deref(),
        Some("deleted_at.asc,row_id.asc")
    );
    assert!(param(&g[1], "or").unwrap().contains("row_id.gt.x00999"));
}

#[tokio::test]
async fn a_tombstone_of_a_row_that_is_live_again_is_not_a_delete() {
    let fake = Fake::start().await;
    let row = json!({"id": "l1", "workspace_id": "w1", "tag_id": "g1", "task_id": "t1",
        "created_at": "2026-11-28T10:00:00+00:00", "updated_at": "2026-11-28T10:00:00+00:00"});
    fake.answer("/rest/v1/tag_links", 200, &page(&[row]));
    fake.answer(
        "/rest/v1/sync_tombstones",
        200,
        &page(&[
            json!({"row_id": "l1", "deleted_at": "2026-11-28T09:00:00+00:00"}),
            json!({"row_id": "l2", "deleted_at": "2026-11-28T11:00:00+00:00"}),
        ]),
    );
    let c = signed_in(&fake).await;
    let out = read_raw(
        &c,
        &ReadInput::new("w1", SyncTable::TagLinks).since("2026-11-28T08:00:00+00:00"),
    )
    .await
    .unwrap();
    assert_eq!(out.rows.len(), 1);
    assert_eq!(out.deleted, ["l2"]);
    assert_eq!(
        out.max_updated_at.as_deref(),
        Some("2026-11-28T11:00:00+00:00")
    );
    assert!(out.truncated.is_none());
}

#[tokio::test]
async fn rows_found_by_the_access_check_are_read_by_id_in_chunks_live_only() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/buckets", 200, "[]");
    let c = signed_in(&fake).await;
    let ids: Vec<String> = (0..151).map(|n| format!("b{n}")).collect();
    read_raw(
        &c,
        &ReadInput::new("w1", SyncTable::Buckets)
            .since("2026-11-28T10:00:00+00:00")
            .ids(ids),
    )
    .await
    .unwrap();
    let seen = requests(&fake, "/rest/v1/buckets");
    assert_eq!(seen.len(), 2, "150 ids a read");
    let first = param(&seen[0], "id").unwrap();
    assert!(first.starts_with("in.(b0,b1,"));
    assert_eq!(first.matches(',').count(), 149);
    assert_eq!(param(&seen[1], "id").as_deref(), Some("in.(b150)"));
    for s in &seen {
        assert!(has_param(s, "deleted_at", "is.null"));
        assert!(has_param(s, "workspace_id", "eq.w1"));
        assert_eq!(param(s, "limit").as_deref(), Some("1000"));
        assert_eq!(param(s, "updated_at"), None);
    }
}

#[tokio::test]
async fn the_id_list_reads_every_live_id_and_says_whether_it_is_complete() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/comments", 200, r#"[{"id":"c1"},{"id":"c2"}]"#);
    let c = signed_in(&fake).await;
    let out = sync_ids(&c, "w1", SyncTable::Comments).await.unwrap();
    assert_eq!(out.ids, ["c1", "c2"]);
    assert!(out.complete);
    let s = fake.last("/rest/v1/comments").unwrap();
    assert_eq!(param(&s, "select").as_deref(), Some("id"));
    assert!(has_param(&s, "deleted_at", "is.null"));
    assert!(has_param(&s, "entity_type", "eq.task"));
    assert!(has_param(&s, "workspace_id", "eq.w1"));
    assert_eq!(param(&s, "order").as_deref(), Some("id.asc"));

    fake.answer("/rest/v1/task_relations", 200, r#"[{"id":"r1"}]"#);
    sync_ids(&c, "w1", SyncTable::Relations).await.unwrap();
    let s = fake.last("/rest/v1/task_relations").unwrap();
    assert_eq!(
        param(&s, "deleted_at"),
        None,
        "a hard-delete table has no deleted_at"
    );
}

#[tokio::test]
async fn comments_and_attachments_read_their_marks_only() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/comments", 200, "[]");
    fake.answer("/rest/v1/attachments", 200, "[]");
    let c = signed_in(&fake).await;
    read_raw(&c, &ReadInput::new("w1", SyncTable::Comments))
        .await
        .unwrap();
    read_raw(&c, &ReadInput::new("w1", SyncTable::Attachments))
        .await
        .unwrap();
    let s = fake.last("/rest/v1/comments").unwrap();
    assert_eq!(
        param(&s, "select").as_deref(),
        Some("id,entity_id,updated_at,deleted_at")
    );
    assert!(has_param(&s, "entity_type", "eq.task"));
    let s = fake.last("/rest/v1/attachments").unwrap();
    assert_eq!(
        param(&s, "select").as_deref(),
        Some("id,entity_id,status,updated_at,deleted_at")
    );
    assert!(has_param(&s, "entity_type", "eq.task"));
    assert!(has_param(&s, "status", "eq.ready"));
}

#[test]
fn nineteen_tables_with_the_web_clients_names_and_caps() {
    let all: Vec<(&str, usize)> = SyncTable::ALL
        .iter()
        .map(|t| (t.source().table, t.source().cap))
        .collect();
    assert_eq!(
        all,
        [
            ("tasks", 5000),
            ("buckets", 500),
            ("project_statuses", 10000),
            ("task_completions", 20000),
            ("tags", 1000),
            ("comments", 20000),
            ("task_queue", 5000),
            ("tag_links", 10000),
            ("task_relations", 10000),
            ("areas", 500),
            ("sections", 10000),
            ("teams", 500),
            ("team_members", 5000),
            ("task_sessions", 20000),
            ("task_reminders", 10000),
            ("task_waiting", 10000),
            ("task_views", 2000),
            ("agent_sessions", 10000),
            ("attachments", 20000),
        ]
    );
    let tombstoned: Vec<&str> = SyncTable::ALL
        .iter()
        .filter(|t| t.source().tombstones)
        .map(|t| t.source().table)
        .collect();
    assert_eq!(tombstoned, ["task_queue", "tag_links", "task_relations"]);
}

#[tokio::test]
async fn the_first_grant_feed_read_takes_only_the_newest_stamp() {
    let fake = Fake::start().await;
    fake.answer(
        "/rest/v1/access_changes",
        200,
        r#"[{"changed_at":"2026-11-28T10:00:00+00:00"}]"#,
    );
    let c = signed_in(&fake).await;
    let out = access_changes(&c, "w1", None).await.unwrap();
    assert!(out.changes.is_empty());
    assert_eq!(
        out.max_changed_at.as_deref(),
        Some("2026-11-28T10:00:00+00:00")
    );
    assert!(out.supported);
    let s = fake.last("/rest/v1/access_changes").unwrap();
    assert_eq!(param(&s, "select").as_deref(), Some("changed_at"));
    assert_eq!(param(&s, "order").as_deref(), Some("changed_at.desc"));
    assert_eq!(param(&s, "limit").as_deref(), Some("1"));
    assert!(has_param(&s, "workspace_id", "eq.w1"));

    fake.answer("/rest/v1/access_changes", 200, "[]");
    let out = access_changes(&c, "w1", None).await.unwrap();
    assert_eq!(out.max_changed_at, None, "an empty feed has no stamp");
}

#[tokio::test]
async fn the_grant_feed_pages_by_stamp_then_id_and_skips_unreadable_rows() {
    let fake = Fake::start().await;
    fake.answer(
        "/rest/v1/access_changes",
        200,
        r#"[
          {"id":"a1","resource_type":"project","resource_id":"p1","changed_at":"2026-11-28T10:00:00+00:00"},
          {"id":"a2","resource_type":null,"resource_id":"p2","changed_at":"2026-11-28T10:30:00+00:00"},
          {"id":"a3","resource_type":"task","resource_id":"t1","changed_at":"2026-11-28T11:00:00+00:00"}
        ]"#,
    );
    let c = signed_in(&fake).await;
    let since = "2026-11-28T09:00:00+00:00";
    let out = access_changes(&c, "w1", Some(since)).await.unwrap();
    let ids: Vec<&str> = out.changes.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(ids, ["a1", "a3"]);
    assert_eq!(out.changes[1].resource_id, "t1");
    assert_eq!(
        out.max_changed_at.as_deref(),
        Some("2026-11-28T11:00:00+00:00")
    );
    let s = fake.last("/rest/v1/access_changes").unwrap();
    assert_eq!(
        param(&s, "select").as_deref(),
        Some("id,resource_type,resource_id,changed_at")
    );
    assert!(has_param(&s, "changed_at", &format!("gte.{since}")));
    assert_eq!(param(&s, "order").as_deref(), Some("changed_at.asc,id.asc"));
    assert_eq!(param(&s, "limit").as_deref(), Some("1000"));
}

#[tokio::test]
async fn server_search_sends_the_words_and_reads_ids_in_either_shape() {
    let fake = Fake::start().await;
    fake.answer(
        "/rest/v1/rpc/tasks_search",
        200,
        r#"["t1", {"id":"t2"}, {"id":3}, null]"#,
    );
    let c = signed_in(&fake).await;
    let out = search_tasks(&c, "w1", "plan rev", 200).await.unwrap();
    assert_eq!(out.ids, ["t1", "t2"]);
    assert!(out.supported);
    let s = fake.last("/rest/v1/rpc/tasks_search").unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(&s.body).unwrap(),
        json!({"p_workspace_id": "w1", "p_query": "plan rev", "p_limit": 200})
    );
}

#[tokio::test]
async fn a_failed_read_is_an_error_and_never_retried() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/tags", 503, r#"{"message":"down"}"#);
    let c = signed_in(&fake).await;
    let err = read_raw(&c, &ReadInput::new("w1", SyncTable::Tags))
        .await
        .unwrap_err();
    assert!(matches!(err, Error::Refused { status: 503, .. }));
    assert_eq!(fake.count("/rest/v1/tags"), 1);
}
