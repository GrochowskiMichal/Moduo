//! NT-11: the Tasks op calls, against the fake server. Ported one to one from
//! \`apps/app/src/lib/runtime.web.upserts.test.ts\` (4), the write cases of
//! \`apps/app/src/lib/runtime.web.test.ts\` (\`patchTask sends only changed columns\` 5, \`creating a
//! task\` 1) and \`apps/app/src/lib/runtime.web.tasks.509-1.variant.test.ts\` (3), plus the brief's
//! own: "each op posts the web client's argument names", and the minimum-build gate.
//!
//! Not ported: the 7 cases of \`apps/app/src/lib/runtime.web.single-ops.test.ts\`. They cover
//! \`preferences.setDomain\` (\`prefs_op_set\`) and \`notesV2.move\` (\`notes_op_move\`), which are not
//! Tasks ops; each arrives with its own module's block.
//!
//! The trap: argument names are \`p_*\` and a wrong one is a call the server can't match. Each name
//! here is copied from \`runtime.web.tasks.ts\`, never guessed.

use crate::support;

use std::collections::BTreeSet;
use std::sync::Arc;

use jiff::tz::TimeZone;
use moduo_auth::{Auth, FixedClock, MemoryStore, Session, SessionStore, User};
use moduo_contracts::model::{Bucket, Tag, Task};
use moduo_contracts::task_rows::{editable_task_fields, task_patch_to_columns, TaskFieldPatch};
use moduo_contracts::vocab::{EnergyLevel, PriorityLevel, TaskStatusCategory};
use moduo_supabase::testing::Fake;
use moduo_supabase::{Client, Error};
use moduo_tasks_core::{make_task, NewTask};
use moduo_tasks_store::ops::{CatchUpItem, StatusPatch};
use moduo_tasks_supabase::ops::TaskOps;
use serde_json::{json, Map, Value};
use support::{project, queue_row, relation, tag_link, task, with, ME, WS};

const AT: &str = "2026-10-01T00:00:00.000Z";
const OWNER: &str = "u-owner";
const INBOX: &str = "inbox-1";

async fn signed_in(fake: &Fake) -> Client {
    let store = Arc::new(MemoryStore::default());
    store
        .save(&Session {
            access_token: "at-1".into(),
            refresh_token: "rt-1".into(),
            expires_at: 2_000_000_000,
            user: User {
                id: ME.into(),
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

fn ops(client: &Client) -> TaskOps<'_> {
    TaskOps::new(client, ME, TimeZone::UTC)
}

fn body(fake: &Fake, path: &str) -> Value {
    serde_json::from_str(&fake.last(path).expect("a request").body).unwrap()
}

/// The writes (POST, PATCH, DELETE) that reached a table.
fn writes(fake: &Fake, table: &str) -> Vec<(String, Value)> {
    let path = format!("/rest/v1/{table}");
    fake.all()
        .into_iter()
        .filter(|s| s.path == path && s.method != "GET")
        .map(|s| {
            let body = serde_json::from_str(&s.body).unwrap_or(Value::Null);
            (s.method, body)
        })
        .collect()
}

fn keys(v: &Value) -> BTreeSet<String> {
    v.as_object()
        .map(|o| o.keys().cloned().collect())
        .unwrap_or_default()
}

fn names(list: &[&str]) -> BTreeSet<String> {
    list.iter().map(|s| s.to_string()).collect()
}

fn rows(list: &[Value]) -> String {
    serde_json::to_string(list).unwrap()
}

fn inbox_row() -> Value {
    with(
        project(INBOX),
        json!({ "name": "Inbox", "is_system": true, "position": "a0" }),
    )
}

fn tag_row(id: &str, owner: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "owner_id": owner, "name": "old", "color": null,
        "created_at": AT, "updated_at": AT, "deleted_at": null,
    })
}

fn status(id: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "project_id": null, "category": "todo", "name": id,
        "position": 1, "hidden": false, "created_at": AT, "updated_at": AT, "deleted_at": null,
    })
}

fn bucket_model(id: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: WS.into(),
        owner_id: String::new(),
        name: "Renamed".into(),
        is_system: false,
        group: Some("Work".into()),
        position: "b2".into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: AT.into(),
        updated_at: AT.into(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn tag_model(owner: &str) -> Tag {
    Tag {
        id: "tag-1".into(),
        workspace_id: WS.into(),
        owner_id: owner.into(),
        name: "urgent".into(),
        color: Some("red".into()),
        created_at: AT.into(),
        updated_at: AT.into(),
        deleted_at: None,
    }
}

fn obj(v: Value) -> Map<String, Value> {
    match v {
        Value::Object(m) => m,
        _ => Map::new(),
    }
}

// ── runtime.web.upserts.test.ts: upsertBucket ─────────────────────────────────

#[tokio::test]
async fn re_saves_an_existing_project_with_an_update_of_its_editable_fields_only() {
    let fake = Fake::start().await;
    let existing = with(project("b-1"), json!({ "owner_id": null, "name": "Old" }));
    fake.answer(
        "/rest/v1/buckets",
        200,
        &rows(std::slice::from_ref(&existing)),
    );
    fake.answer(
        "/rest/v1/buckets",
        200,
        &rows(&[with(existing, json!({ "name": "Renamed" }))]),
    );
    let client = signed_in(&fake).await;
    let saved = ops(&client)
        .upsert_bucket(&bucket_model("b-1"))
        .await
        .unwrap();

    let w = writes(&fake, "buckets");
    assert_eq!(
        w.iter().map(|(m, _)| m.as_str()).collect::<Vec<_>>(),
        ["PATCH"]
    );
    assert_eq!(
        keys(&w[0].1),
        names(&[
            "deleted_at",
            "group_label",
            "name",
            "position",
            "updated_at"
        ])
    );
    assert_eq!(saved.name, "Renamed");
    assert_eq!(saved.owner_id, "");
}

#[tokio::test]
async fn creates_a_new_project_with_an_insert_that_carries_its_owner_and_workspace() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/buckets", 200, "[]");
    fake.answer("/rest/v1/buckets", 200, &rows(&[project("b-new")]));
    let client = signed_in(&fake).await;
    ops(&client).upsert_bucket(&bucket_model("")).await.unwrap();

    let w = writes(&fake, "buckets");
    assert_eq!(
        w.iter().map(|(m, _)| m.as_str()).collect::<Vec<_>>(),
        ["POST"]
    );
    let sent = &w[0].1;
    assert_eq!(sent["workspace_id"], WS);
    assert_eq!(sent["owner_id"], ME);
    assert_eq!(sent["is_system"], false);
    assert_eq!(sent["name"], "Renamed");
}

// ── runtime.web.upserts.test.ts: upsertTag ────────────────────────────────────

#[tokio::test]
async fn re_saves_an_existing_tag_with_an_update_of_its_editable_fields_only() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/tags", 200, &rows(&[tag_row("tag-1", OWNER)]));
    fake.answer("/rest/v1/tags", 200, &rows(&[tag_row("tag-1", OWNER)]));
    let client = signed_in(&fake).await;
    ops(&client).upsert_tag(&tag_model(OWNER)).await.unwrap();

    let w = writes(&fake, "tags");
    assert_eq!(
        w.iter().map(|(m, _)| m.as_str()).collect::<Vec<_>>(),
        ["PATCH"]
    );
    assert_eq!(
        keys(&w[0].1),
        names(&["color", "deleted_at", "name", "updated_at"])
    );
}

#[tokio::test]
async fn creates_a_new_tag_with_an_insert_that_carries_its_owner_and_workspace() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/tags", 200, "[]");
    fake.answer("/rest/v1/tags", 200, &rows(&[tag_row("tag-1", ME)]));
    let client = signed_in(&fake).await;
    ops(&client).upsert_tag(&tag_model("")).await.unwrap();

    let w = writes(&fake, "tags");
    assert_eq!(
        w.iter().map(|(m, _)| m.as_str()).collect::<Vec<_>>(),
        ["POST"]
    );
    let sent = &w[0].1;
    assert_eq!(sent["workspace_id"], WS);
    assert_eq!(sent["owner_id"], ME);
    assert_eq!(sent["name"], "urgent");
}

// ── runtime.web.test.ts: patchTask sends only changed columns ─────────────────

const NOW: &str = "2026-10-08T12:00:00.000Z";

#[test]
fn maps_exactly_the_patched_fields_plus_updated_at() {
    let p = TaskFieldPatch {
        priority: Some(Some(PriorityLevel::High)),
        ..Default::default()
    };
    assert_eq!(
        task_patch_to_columns(&p, NOW),
        obj(json!({ "priority": "high", "updated_at": NOW }))
    );
    let p = TaskFieldPatch {
        title: Some("Renamed".into()),
        due_date: Some(None),
        bucket_id: Some("b2".into()),
        parent_id: Some(None),
        ..Default::default()
    };
    assert_eq!(
        task_patch_to_columns(&p, NOW),
        obj(json!({
            "title": "Renamed", "due_date": null, "bucket_id": "b2", "parent_id": null,
            "updated_at": NOW,
        }))
    );
}

#[test]
fn skips_undefined_keys_instead_of_nulling_the_column() {
    let p = TaskFieldPatch {
        title: Some("A".into()),
        priority: None,
        ..Default::default()
    };
    assert_eq!(
        task_patch_to_columns(&p, NOW),
        obj(json!({ "title": "A", "updated_at": NOW }))
    );
}

#[test]
fn never_sends_the_creator_the_assignee_the_id_or_the_workspace() {
    let t = Task {
        id: "t1".into(),
        workspace_id: "w1".into(),
        creator_id: "u1".into(),
        assignee_id: Some("u2".into()),
        energy_level: Some(EnergyLevel::Low),
        created_at: NOW.into(),
        updated_at: NOW.into(),
        ..Task::default()
    };
    let cols = task_patch_to_columns(&editable_task_fields(&t), NOW);
    assert_eq!(cols["energy_level"], "low");
    for k in [
        "id",
        "workspace_id",
        "creator_id",
        "owner_id",
        "assignee_id",
        "created_at",
    ] {
        assert!(!cols.contains_key(k), "{k} is sent");
    }
}

#[test]
fn never_sends_the_time_total() {
    let t = Task {
        title: "Renamed".into(),
        time_spent_seconds: 999,
        ..Task::default()
    };
    let cols = task_patch_to_columns(&editable_task_fields(&t), NOW);
    assert_eq!(cols["title"], "Renamed");
    assert!(!cols.contains_key("time_spent_seconds"));
}

#[test]
fn keeps_description_not_null_an_emptied_one_is_the_empty_string() {
    let p = TaskFieldPatch {
        description: Some(String::new()),
        ..Default::default()
    };
    assert_eq!(
        task_patch_to_columns(&p, NOW),
        obj(json!({ "description": "", "updated_at": NOW }))
    );
}

// ── runtime.web.test.ts: creating a task ──────────────────────────────────────

#[test]
fn make_task_leaves_the_assignee_unchosen_unless_told() {
    let fields = NewTask {
        workspace_id: "w".into(),
        bucket_id: "b".into(),
        title: "x".into(),
        position: "a".into(),
        ..Default::default()
    };
    assert_eq!(
        make_task(fields.clone(), &TimeZone::UTC).assignee_id,
        Some(String::new())
    );
    let unassigned = NewTask {
        assignee_id: Some(None),
        ..fields
    };
    assert_eq!(make_task(unassigned, &TimeZone::UTC).assignee_id, None);
}

// ── runtime.web.tasks.509-1.variant.test.ts ───────────────────────────────────

const FAILED: &str = r#"{"message":"TypeError: Failed to fetch","code":""}"#;

#[tokio::test]
async fn moving_a_task_to_a_project_never_sends_it_to_the_inbox_because_the_project_read_failed() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/buckets", 503, FAILED);
    fake.answer("/rest/v1/rpc/tasks_op_update", 200, "[]");
    let client = signed_in(&fake).await;
    let patch = TaskFieldPatch {
        bucket_id: Some("project-1".into()),
        ..Default::default()
    };
    let err = ops(&client)
        .update_task(WS, "t-1", &patch)
        .await
        .unwrap_err();
    assert!(err.to_string().contains("Failed to fetch"), "{err}");
    assert_eq!(fake.count("/rest/v1/rpc/tasks_op_update"), 0);
}

#[tokio::test]
async fn a_project_that_really_isnt_there_still_files_into_the_inbox() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/buckets", 200, "[]");
    fake.answer("/rest/v1/buckets", 200, &rows(&[inbox_row()]));
    fake.answer("/rest/v1/rpc/tasks_op_update", 200, "[]");
    let client = signed_in(&fake).await;
    let patch = TaskFieldPatch {
        bucket_id: Some("project-1".into()),
        ..Default::default()
    };
    // The stand-in op answers no rows.
    let _ = ops(&client).update_task(WS, "t-1", &patch).await;
    let sent: Vec<Value> = fake
        .all()
        .into_iter()
        .filter(|s| s.path == "/rest/v1/rpc/tasks_op_update")
        .map(|s| serde_json::from_str::<Value>(&s.body).unwrap()["p_patch"]["bucket_id"].clone())
        .collect();
    assert_eq!(sent, [json!(INBOX)]);
}

#[tokio::test]
async fn re_saving_an_existing_task_never_goes_down_the_create_path_because_its_existence_read_failed(
) {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/buckets", 200, &rows(&[inbox_row()]));
    fake.answer("/rest/v1/tasks", 503, FAILED);
    fake.answer("/rest/v1/rpc/tasks_op_create", 200, "[]");
    let client = signed_in(&fake).await;
    let t = Task {
        id: "t-7".into(),
        workspace_id: WS.into(),
        title: "Edited title".into(),
        ..Task::default()
    };
    let err = ops(&client).upsert_task(&t).await.unwrap_err();
    assert!(err.to_string().contains("Failed to fetch"), "{err}");
    assert_eq!(fake.count("/rest/v1/rpc/tasks_op_create"), 0);
}

// ── The brief's own ───────────────────────────────────────────────────────────

/// Each op's path, the argument names the web client sends, and its answer.
#[tokio::test]
async fn each_op_posts_the_web_clients_argument_names() {
    let fake = Fake::start().await;
    let one_task = rows(&[task("t-1")]);
    let queue = rows(&[queue_row("q-1", "t-1", AT)]);
    let statuses = rows(&[status("s-1")]);
    for (f, answer) in [
        ("tasks_op_create", one_task.as_str()),
        ("tasks_op_update", &one_task),
        ("tasks_op_set_status", &one_task),
        ("tasks_op_assign", &one_task),
        ("tasks_op_claim", &one_task),
        ("tasks_op_reschedule", &one_task),
        ("tasks_op_unschedule", &one_task),
        ("tasks_op_skip_occurrence", &one_task),
        ("tasks_op_move_occurrence", &one_task),
        ("tasks_op_catch_up", &one_task),
        ("tasks_op_queue_add", &queue),
        ("tasks_op_queue_remove", &queue),
        ("tasks_op_queue_reorder", &queue),
        ("tasks_op_queue_move_to_end", &queue),
        ("project_statuses_op_create", &statuses),
        ("project_statuses_op_update", &statuses),
        (
            "project_statuses_op_delete",
            r#"{"moved":2,"moved_to":"s-2","moved_to_name":"Next"}"#,
        ),
        (
            "tasks_op_history",
            r#"[{"kind":"done","at":"2026-10-01","cycle":"c","by":"u","my_seconds":30}]"#,
        ),
    ] {
        fake.answer(&format!("/rest/v1/rpc/{f}"), 200, answer);
    }
    let client = signed_in(&fake).await;
    let o = ops(&client);
    let expect = |f: &str, args: &[&str]| {
        let sent = body(&fake, &format!("/rest/v1/rpc/{f}"));
        assert_eq!(keys(&sent), names(args), "{f}");
        sent
    };

    let mut t = task("t-1");
    t["bucket_id"] = json!("b-1");
    let model = moduo_contracts::task_rows::task_row_to_model(&t, &TimeZone::UTC).unwrap();
    assert_eq!(o.create_task(&model).await.unwrap().id, "t-1");
    let sent = expect("tasks_op_create", &["p_workspace_id", "p_task"]);
    assert_eq!(sent["p_task"]["id"], "t-1");

    let patch = TaskFieldPatch {
        title: Some("New".into()),
        ..Default::default()
    };
    assert_eq!(o.op_update_task(WS, "t-1", &patch).await.unwrap().len(), 1);
    let sent = expect(
        "tasks_op_update",
        &["p_workspace_id", "p_task_id", "p_patch"],
    );
    assert_eq!(sent["p_patch"], json!({ "title": "New" }));
    o.delete_task(WS, "t-1").await.unwrap();
    let sent = expect(
        "tasks_op_update",
        &["p_workspace_id", "p_task_id", "p_patch"],
    );
    assert_eq!(keys(&sent["p_patch"]), names(&["deleted_at"]));

    o.set_status(WS, "t-1", "done", None, None).await.unwrap();
    let sent = expect(
        "tasks_op_set_status",
        &[
            "p_workspace_id",
            "p_task_id",
            "p_status",
            "p_recurrence",
            "p_position",
        ],
    );
    assert_eq!(sent["p_recurrence"], Value::Null);
    o.assign(WS, "t-1", None).await.unwrap();
    let sent = expect(
        "tasks_op_assign",
        &["p_workspace_id", "p_task_id", "p_assignee_id"],
    );
    assert_eq!(sent["p_assignee_id"], Value::Null);
    o.claim(WS, "t-1").await.unwrap();
    expect("tasks_op_claim", &["p_workspace_id", "p_task_id"]);
    o.reschedule(WS, "t-1", AT, None).await.unwrap();
    expect(
        "tasks_op_reschedule",
        &["p_workspace_id", "p_task_id", "p_scheduled_at", "p_days"],
    );
    o.unschedule(WS, "t-1").await.unwrap();
    expect("tasks_op_unschedule", &["p_workspace_id", "p_task_id"]);
    o.skip_occurrence(WS, "t-1", AT, &json!({ "freq": "daily" }), true)
        .await
        .unwrap();
    expect(
        "tasks_op_skip_occurrence",
        &[
            "p_workspace_id",
            "p_task_id",
            "p_scheduled_at",
            "p_recurrence",
            "p_release_commit",
        ],
    );
    o.move_occurrence(WS, "t-1", Some("2026-10-02"), None)
        .await
        .unwrap();
    expect(
        "tasks_op_move_occurrence",
        &["p_workspace_id", "p_task_id", "p_due_on", "p_starts_at"],
    );
    let item = CatchUpItem {
        task_id: "t-1".into(),
        kind: "advance".into(),
        status: None,
        scheduled_at: None,
        recurrence: None,
        clear_commit: false,
    };
    assert_eq!(o.catch_up(WS, &[item]).await.unwrap().len(), 1);
    let sent = expect("tasks_op_catch_up", &["p_workspace_id", "p_items"]);
    assert_eq!(
        keys(&sent["p_items"][0]),
        names(&["task_id", "kind", "status", "scheduled_at", "clear_commit"])
    );
    let cycles = o.history(WS, "t-1").await.unwrap();
    assert_eq!(cycles.len(), 1);
    assert_eq!(cycles[0].my_seconds, 30.0);
    expect("tasks_op_history", &["p_workspace_id", "p_task_id"]);

    assert_eq!(o.queue_add(WS, "t-1", None).await.unwrap().len(), 1);
    let sent = expect(
        "tasks_op_queue_add",
        &["p_workspace_id", "p_task_id", "p_at"],
    );
    assert_eq!(sent["p_at"], "end");
    o.queue_remove(WS, "t-1").await.unwrap();
    expect("tasks_op_queue_remove", &["p_workspace_id", "p_task_id"]);
    o.queue_reorder(WS, "t-1", None).await.unwrap();
    expect(
        "tasks_op_queue_reorder",
        &["p_workspace_id", "p_task_id", "p_after_task_id"],
    );
    o.queue_move_to_end(WS, "t-1").await.unwrap();
    expect(
        "tasks_op_queue_move_to_end",
        &["p_workspace_id", "p_task_id"],
    );

    let created = o
        .create_status(WS, None, TaskStatusCategory::Todo, "Next")
        .await
        .unwrap();
    assert_eq!(created[0].id, "s-1");
    expect(
        "project_statuses_op_create",
        &["p_workspace_id", "p_project_id", "p_category", "p_name"],
    );
    let patch = StatusPatch {
        hidden: Some(true),
        ..Default::default()
    };
    o.update_status(WS, "s-1", &patch).await.unwrap();
    let sent = expect(
        "project_statuses_op_update",
        &["p_workspace_id", "p_status_id", "p_patch"],
    );
    assert_eq!(sent["p_patch"], json!({ "hidden": true }));
    let gone = o.delete_status(WS, "s-1").await.unwrap();
    assert_eq!(
        (
            gone.moved,
            gone.moved_to.as_deref(),
            gone.moved_to_name.as_deref()
        ),
        (2, Some("s-2"), Some("Next"))
    );
    expect(
        "project_statuses_op_delete",
        &["p_workspace_id", "p_status_id"],
    );
}

#[tokio::test]
async fn tags_and_relations_write_the_web_clients_columns() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/tag_links", 200, "[]");
    fake.answer(
        "/rest/v1/tag_links",
        200,
        &rows(&[tag_link("l-1", "t-1", AT)]),
    );
    fake.answer("/rest/v1/task_relations", 200, "[]");
    fake.answer(
        "/rest/v1/task_relations",
        200,
        &rows(&[relation("r-1", AT)]),
    );
    let client = signed_in(&fake).await;
    let o = ops(&client);

    let link = o.attach_tag(WS, "tag-1", "task", "t-1").await.unwrap();
    assert_eq!(link.id, "l-1");
    let w = writes(&fake, "tag_links");
    assert_eq!(
        keys(&w[0].1),
        names(&["workspace_id", "tag_id", "entity_type", "entity_id"])
    );
    let rel = o.create_task_relation(WS, "a", "b").await.unwrap();
    assert_eq!(rel.id, "r-1");
    let w = writes(&fake, "task_relations");
    assert_eq!(
        keys(&w[0].1),
        names(&["workspace_id", "blocker_task_id", "blocked_task_id"])
    );
}

#[tokio::test]
async fn a_tag_delete_the_server_filters_out_is_refused() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/tags", 200, "[]");
    let client = signed_in(&fake).await;
    let err = ops(&client).delete_tag("tag-1").await.unwrap_err();
    assert_eq!(err.to_string(), "You can't delete this tag.");
    assert_eq!(fake.count("/rest/v1/tag_links"), 0);
}

#[tokio::test]
async fn seeding_the_inbox_finds_mine_or_inserts_it() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/buckets", 200, "[]");
    fake.answer("/rest/v1/buckets", 200, &rows(&[inbox_row()]));
    let client = signed_in(&fake).await;
    let inbox = ops(&client).seed_inbox(WS).await.unwrap();
    assert_eq!(inbox.id, INBOX);
    let w = writes(&fake, "buckets");
    assert_eq!(w[0].0, "POST");
    assert_eq!(w[0].1["owner_id"], ME);
    assert_eq!(w[0].1["is_system"], true);
    assert_eq!(w[0].1["position"], "a0");
}

#[tokio::test]
async fn below_the_minimum_build_the_gate_refuses_with_its_own_message() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    client.set_min_build(Some(&moduo_supabase::testing::a_minimum_above_this_build()));
    let err = ops(&client).claim(WS, "t-1").await.unwrap_err();
    assert_eq!(err, Error::ReadOnly);
    assert_eq!(err.to_string(), Error::ReadOnly.to_string());
    assert_eq!(fake.count("/rest/v1/rpc/tasks_op_claim"), 0);
}

// ── NT-11 follow-ups (landed with NT-12) ──────────────────────────────────────

/// An op that answers no row is an unreadable answer, never a refusal the server didn't make.
#[tokio::test]
async fn an_op_that_answers_nothing_is_a_decode_error() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/rpc/tasks_op_assign", 200, "[]");
    let client = signed_in(&fake).await;
    let err = ops(&client).assign(WS, "t-1", None).await.unwrap_err();
    assert!(matches!(err, Error::Decode(_)), "{err:?}");
}

/// Re-saving an existing task resolves its project once: the edit op doesn't look it up again.
#[tokio::test]
async fn re_saving_an_existing_task_looks_its_project_up_once() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/buckets", 200, &rows(&[inbox_row()]));
    fake.answer("/rest/v1/tasks", 200, r#"[{"id":"t-1"}]"#);
    fake.answer("/rest/v1/rpc/tasks_op_update", 200, &rows(&[task("t-1")]));
    let client = signed_in(&fake).await;
    let t = Task {
        id: "t-1".into(),
        workspace_id: WS.into(),
        bucket_id: INBOX.into(),
        title: "Edited title".into(),
        ..Task::default()
    };
    ops(&client).upsert_task(&t).await.unwrap();
    assert_eq!(fake.count("/rest/v1/buckets"), 1);
    assert_eq!(fake.count("/rest/v1/rpc/tasks_op_update"), 1);
}

// ---- NT-23: work sessions and reminders (`runtime.web.structure.ts` :676-762).

#[tokio::test]
async fn session_and_reminder_ops_post_the_web_clients_arguments() {
    use moduo_contracts::vocab::TaskReminderKind;
    let fake = Fake::start().await;
    for f in [
        "tasks_op_session_add",
        "tasks_op_session_update",
        "tasks_op_session_remove",
        "tasks_op_reminder_add",
        "tasks_op_reminder_remove",
        "tasks_op_reminders_restore",
    ] {
        fake.answer(&format!("/rest/v1/rpc/{f}"), 200, "[]");
    }
    let client = signed_in(&fake).await;
    let o = ops(&client);
    let expect = |f: &str, args: &[&str]| {
        let sent = body(&fake, &format!("/rest/v1/rpc/{f}"));
        assert_eq!(keys(&sent), names(args), "{f}");
        sent
    };
    o.session_add(
        WS,
        "t-1",
        "2026-10-10T09:00:00.000Z",
        "2026-10-10T10:00:00.000Z",
    )
    .await
    .unwrap();
    let s = expect(
        "tasks_op_session_add",
        &["p_workspace_id", "p_task_id", "p_session"],
    );
    assert_eq!(
        s["p_session"],
        json!({ "starts_at": "2026-10-10T09:00:00.000Z", "ends_at": "2026-10-10T10:00:00.000Z" })
    );
    o.session_update(WS, "s-1", Some("2026-10-11T09:00:00.000Z"), None)
        .await
        .unwrap();
    let s = expect(
        "tasks_op_session_update",
        &["p_workspace_id", "p_session_id", "p_patch"],
    );
    assert_eq!(
        s["p_patch"],
        json!({ "starts_at": "2026-10-11T09:00:00.000Z" }),
        "only what changes"
    );
    o.session_remove(WS, "s-1").await.unwrap();
    expect(
        "tasks_op_session_remove",
        &["p_workspace_id", "p_session_id"],
    );
    o.reminder_add(WS, "t-1", TaskReminderKind::DayBefore, None)
        .await
        .unwrap();
    let r = expect(
        "tasks_op_reminder_add",
        &["p_workspace_id", "p_task_id", "p_kind", "p_at"],
    );
    assert_eq!(
        (r["p_kind"].clone(), r["p_at"].clone()),
        (json!("day_before"), Value::Null)
    );
    o.reminder_remove(WS, "r-1").await.unwrap();
    expect(
        "tasks_op_reminder_remove",
        &["p_workspace_id", "p_reminder_id"],
    );
    o.reminders_restore(WS, "t-1").await.unwrap();
    expect(
        "tasks_op_reminders_restore",
        &["p_workspace_id", "p_task_id"],
    );
}

// ── NT-48: templates, one to one from apps/app/src/lib/runtime.web.templates.test.ts (5) ──────
// The trap: argument names are p_* and copied from runtime.web.templates.ts.

#[path = "ops/templates.rs"]
mod templates;
