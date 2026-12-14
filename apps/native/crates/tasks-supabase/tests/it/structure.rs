//! NT-34 contract: the structure reads and ops (areas, projects, deleting, Recently deleted), one to
//! one from `apps/app/src/lib/runtime.web.structure.test.ts` (all 15), against the fake server.
//!
//! The trap: argument names are `p_*` and copied from `runtime.web.structure.ts`; a project op never
//! sends an owner, a workspace or an Inbox flag, and the server stamps the archive time.

use std::sync::Arc;

use moduo_auth::{Auth, FixedClock, MemoryStore, Session, SessionStore, User};
use moduo_contracts::model::{Area, Bucket};
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;
use moduo_tasks_store::structure::{
    project_fields_to_op, ProjectDeleted, ProjectFields, TrashEntity,
};
use moduo_tasks_supabase::structure::StructureOps;
use serde_json::{json, Value};

const NOW: &str = "2026-10-11T10:00:00Z";
const ME: &str = "u1";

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

fn bucket_row(over: Value) -> Value {
    let mut row = json!({
        "id": "p1", "workspace_id": "ws", "owner_id": "u1", "name": "Acme", "is_system": false,
        "group_label": null, "position": "a1", "status": "active", "starts_on": null,
        "target_on": null, "lead_id": null, "client_contact_id": null, "area_id": null,
        "created_at": NOW, "updated_at": NOW, "deleted_at": null,
    });
    if let (Some(r), Value::Object(o)) = (row.as_object_mut(), over) {
        r.extend(o);
    }
    row
}

fn area_row(id: &str, name: &str, position: i64) -> Value {
    json!({"id": id, "workspace_id": "ws", "name": name, "color": null, "position": position,
        "created_at": NOW, "updated_at": NOW, "deleted_at": null})
}

fn project() -> Bucket {
    moduo_contracts::task_rows::bucket_row_to_model(&bucket_row(json!({}))).unwrap()
}

fn areas() -> Vec<Area> {
    vec![moduo_contracts::task_rows::area_row_to_model(&area_row("a1", "Clients", 1)).unwrap()]
}

fn body(fake: &Fake, path: &str) -> Value {
    serde_json::from_str(&fake.last(path).expect("a request").body).unwrap()
}

fn missing(f: &str) -> String {
    json!({"code": "PGRST202", "message": format!("Could not find the function public.{f}")})
        .to_string()
}

fn s(v: &str) -> Option<String> {
    Some(v.into())
}

// ── project fields (AC4.1) ───────────────────────────────────────────────────

#[test]
fn send_only_the_keys_given_in_the_ops_names() {
    let f = ProjectFields {
        status: s("on_hold"),
        target_on: Some(s("2026-12-18")),
        lead_id: Some(None),
        area_id: Some(s("a1")),
        ..ProjectFields::default()
    };
    assert_eq!(
        Value::Object(project_fields_to_op(&f)),
        json!({"status": "on_hold", "target_on": "2026-12-18", "lead_id": null, "area_id": "a1"})
    );
    assert_eq!(
        Value::Object(project_fields_to_op(&ProjectFields::default())),
        json!({})
    );
    let d = ProjectFields {
        description: Some(s("For the hackathon")),
        ..Default::default()
    };
    assert_eq!(
        Value::Object(project_fields_to_op(&d)),
        json!({"description": "For the hackathon"})
    );
    let d = ProjectFields {
        description: Some(None),
        ..Default::default()
    };
    assert_eq!(
        Value::Object(project_fields_to_op(&d)),
        json!({"description": null})
    );
    let c = ProjectFields {
        client_company_id: Some(s("co1")),
        ..Default::default()
    };
    assert_eq!(
        Value::Object(project_fields_to_op(&c)),
        json!({"client_company_id": "co1"})
    );
    let c = ProjectFields {
        client_contact_id: Some(None),
        ..Default::default()
    };
    assert_eq!(
        Value::Object(project_fields_to_op(&c)),
        json!({"client_contact_id": null})
    );
}

#[tokio::test]
async fn map_back_from_the_row_status_read_laxly() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    let row = bucket_row(json!({"status": "paused", "target_on": "2026-12-18", "area_id": "a1"}));
    fake.answer("/rest/v1/rpc/projects_op_update", 200, &row.to_string());
    let ops = StructureOps::new(&client, ME);
    let f = ProjectFields {
        target_on: Some(s("2026-12-18")),
        ..Default::default()
    };
    let saved = ops.update_project("ws", "p1", &f).await.unwrap();
    let status = saved.status.map(|x| x.as_str().to_string());
    assert_eq!(
        (
            status.as_deref(),
            saved.target_on.clone().flatten().as_deref(),
            saved.area_id.clone().flatten().as_deref()
        ),
        (Some("active"), Some("2026-12-18"), Some("a1"))
    );
}

#[tokio::test]
async fn a_missing_op_fails_loudly_instead_of_saving_some_other_way() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    fake.answer(
        "/rest/v1/rpc/projects_op_update",
        404,
        &missing("projects_op_update"),
    );
    let ops = StructureOps::new(&client, ME);
    let f = ProjectFields {
        name: s("Acme rebrand"),
        ..Default::default()
    };
    let e = ops.update_project("ws", "p1", &f).await.unwrap_err();
    assert!(format!("{e:?}").contains("projects_op_update"), "{e:?}");
    assert_eq!(fake.count("/rest/v1/buckets"), 0, "no other way");
}

// ── the rail's Section menu files a project into an area ─────────────────────

#[tokio::test]
async fn files_it_on_the_server_by_name_in_one_op() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    let row = bucket_row(json!({"area_id": "a1", "group_label": "Clients"}));
    fake.answer("/rest/v1/rpc/projects_op_file", 200, &row.to_string());
    let ops = StructureOps::new(&client, ME);
    let (moved, made) = ops
        .set_project_area("ws", &project(), Some(" Clients "), &areas())
        .await
        .unwrap();
    assert_eq!(
        body(&fake, "/rest/v1/rpc/projects_op_file"),
        json!({"p_workspace_id": "ws", "p_project_id": "p1", "p_area_name": "Clients"})
    );
    assert_eq!(fake.count("/rest/v1/rpc/projects_op_file"), 1);
    assert_eq!(
        (
            moved.area_id.clone().flatten().as_deref(),
            moved.group.as_deref()
        ),
        (Some("a1"), Some("Clients"))
    );
    assert!(
        made.is_none(),
        "the area was already known: nothing to reload"
    );
}

#[tokio::test]
async fn reloads_the_areas_you_can_see_when_the_server_made_a_new_one() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    let row = bucket_row(json!({"area_id": "a2", "group_label": "School"}));
    fake.answer("/rest/v1/rpc/projects_op_file", 200, &row.to_string());
    let list = json!([area_row("a1", "Clients", 1), area_row("a2", "School", 2)]);
    fake.answer("/rest/v1/areas", 200, &list.to_string());
    let ops = StructureOps::new(&client, ME);
    let (moved, made) = ops
        .set_project_area("ws", &project(), Some("School"), &areas())
        .await
        .unwrap();
    assert_eq!(moved.area_id.clone().flatten().as_deref(), Some("a2"));
    let names: Vec<String> = made.unwrap().into_iter().map(|a| a.name).collect();
    assert_eq!(names, vec!["Clients", "School"]);
}

#[tokio::test]
async fn takes_it_out_of_its_area_with_no_name() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    fake.answer(
        "/rest/v1/rpc/projects_op_file",
        200,
        &bucket_row(json!({})).to_string(),
    );
    let ops = StructureOps::new(&client, ME);
    let (_, made) = ops
        .set_project_area("ws", &project(), None, &areas())
        .await
        .unwrap();
    assert_eq!(
        body(&fake, "/rest/v1/rpc/projects_op_file")["p_area_name"],
        Value::Null
    );
    assert!(made.is_none());
}

// ── reads ────────────────────────────────────────────────────────────────────

#[tokio::test]
async fn carry_the_structure_with_the_bundle() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    fake.answer(
        "/rest/v1/areas",
        200,
        &json!([area_row("a1", "Clients", 1)]).to_string(),
    );
    for t in ["sections", "teams", "team_members"] {
        fake.answer(&format!("/rest/v1/{t}"), 200, "[]");
    }
    let st = StructureOps::new(&client, ME)
        .list_structure("ws")
        .await
        .unwrap();
    let names: Vec<&str> = st.areas.iter().map(|a| a.name.as_str()).collect();
    assert_eq!(names, vec!["Clients"]);
    assert!(st.sections.is_empty() && st.teams.is_empty() && st.team_members.is_empty());
}

#[tokio::test]
async fn drop_rows_this_build_cant_read_instead_of_failing() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    let rows = json!([
        {"id": "w1", "workspace_id": "ws", "task_id": "t1", "kind": "carrier_pigeon", "ref": null,
         "label": "?", "since": NOW, "created_by": null, "created_at": NOW, "updated_at": NOW,
         "deleted_at": null},
        {"id": "w2", "workspace_id": "ws", "task_id": "t1"}
    ]);
    fake.answer("/rest/v1/task_waiting", 200, &rows.to_string());
    let waiting = StructureOps::new(&client, ME)
        .list_waiting("ws")
        .await
        .unwrap();
    let got: Vec<(String, String)> = waiting
        .iter()
        .map(|w| (w.id.clone(), w.kind.as_str().to_string()))
        .collect();
    assert_eq!(got, vec![("w1".to_string(), "text".to_string())]);
}

// ── time blocks are each person's own ────────────────────────────────────────

#[tokio::test]
async fn read_your_map_for_the_workspace_from_your_preferences() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    let row = json!([{"task_time_blocks": {"ws": {"morning": "p1", "noon": "p2"}, "other": {"evening": "p9"}}}]);
    fake.answer("/rest/v1/user_preferences", 200, &row.to_string());
    let blocks = StructureOps::new(&client, ME)
        .time_blocks("ws")
        .await
        .unwrap();
    let got: Vec<(String, String)> = blocks.into_iter().collect();
    assert_eq!(got, vec![("morning".to_string(), "p1".to_string())]);
}

// ── TV-U6: colours, archiving, deleting, Recently deleted ────────────────────

#[test]
fn colour_and_archive_go_to_the_op_the_server_stamps_the_time_never_an_owner() {
    let c = ProjectFields {
        color: Some(s("teal")),
        ..Default::default()
    };
    assert_eq!(
        Value::Object(project_fields_to_op(&c)),
        json!({"color": "teal"})
    );
    let c = ProjectFields {
        color: Some(None),
        archived: Some(true),
        ..Default::default()
    };
    assert_eq!(
        Value::Object(project_fields_to_op(&c)),
        json!({"color": null, "archived_at": "now"})
    );
    let u = ProjectFields {
        archived: Some(false),
        ..Default::default()
    };
    assert_eq!(
        Value::Object(project_fields_to_op(&u)),
        json!({"archived_at": null})
    );
    let all = ProjectFields {
        name: s("Acme"),
        color: Some(s("red")),
        archived: Some(true),
        ..Default::default()
    };
    let sent = project_fields_to_op(&all);
    for key in ["owner_id", "is_system", "workspace_id"] {
        assert!(!sent.contains_key(key), "{key}");
    }
}

#[tokio::test]
async fn deletes_through_projects_op_delete_and_reads_what_it_did() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    let answer = json!({"batch_id": "b", "moved": 4, "deleted": 12, "notified": 2});
    fake.answer("/rest/v1/rpc/projects_op_delete", 200, &answer.to_string());
    let done = StructureOps::new(&client, ME)
        .delete_project("ws", "p1")
        .await
        .unwrap();
    assert_eq!(
        done,
        ProjectDeleted {
            moved: 4,
            deleted: 12,
            notified: 2,
            restorable: true
        }
    );
    assert_eq!(
        body(&fake, "/rest/v1/rpc/projects_op_delete"),
        json!({"p_workspace_id": "ws", "p_project_id": "p1"})
    );
}

#[tokio::test]
async fn a_refused_delete_fails_with_the_servers_words() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    let refusal = json!({"code": "42501", "message": "Only people with full access to this project can delete or restore it."});
    fake.answer("/rest/v1/rpc/projects_op_delete", 403, &refusal.to_string());
    let e = StructureOps::new(&client, ME)
        .delete_project("ws", "p1")
        .await
        .unwrap_err();
    assert!(format!("{e:?}").contains("full access"), "{e:?}");
}

#[tokio::test]
async fn restore_and_delete_forever_name_what_they_act_on() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    fake.answer(
        "/rest/v1/rpc/tasks_op_trash_restore",
        200,
        r#"{"projects":1,"tasks":2,"moved":3}"#,
    );
    fake.answer(
        "/rest/v1/rpc/tasks_op_trash_purge",
        200,
        r#"{"projects":1,"tasks":2}"#,
    );
    let ops = StructureOps::new(&client, ME);
    ops.restore_trash("ws", TrashEntity::Bucket, "p1")
        .await
        .unwrap();
    ops.purge_trash("ws", TrashEntity::Task, "t1")
        .await
        .unwrap();
    assert_eq!(
        body(&fake, "/rest/v1/rpc/tasks_op_trash_restore"),
        json!({"p_workspace_id": "ws", "p_entity_type": "bucket", "p_entity_id": "p1"})
    );
    assert_eq!(
        body(&fake, "/rest/v1/rpc/tasks_op_trash_purge"),
        json!({"p_workspace_id": "ws", "p_entity_type": "task", "p_entity_id": "t1"})
    );
}

#[tokio::test]
async fn recently_deleted_reads_deleted_projects_and_tasks_never_an_inbox() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    let rows = json!([
        bucket_row(
            json!({"deleted_at": NOW, "deleted_batch_id": "batch", "trash_moved_task_ids": ["t9"]})
        ),
        bucket_row(json!({"id": "in", "is_system": true, "deleted_at": NOW}))
    ]);
    fake.answer("/rest/v1/buckets", 200, &rows.to_string());
    fake.answer("/rest/v1/tasks", 200, "[]");
    let trash = StructureOps::new(&client, ME)
        .list_trash("ws")
        .await
        .unwrap();
    let got: Vec<(String, Option<String>, Vec<String>)> = trash
        .buckets
        .iter()
        .map(|b| {
            (
                b.bucket.id.clone(),
                b.batch_id.clone(),
                b.moved_task_ids.clone(),
            )
        })
        .collect();
    assert_eq!(
        got,
        vec![(
            "p1".to_string(),
            Some("batch".to_string()),
            vec!["t9".to_string()]
        )]
    );
}

#[tokio::test]
async fn asks_whether_you_have_full_access_to_a_project() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    fake.answer(
        "/rest/v1/rpc/share_op_state",
        200,
        r#"{"visible":true,"canManage":false}"#,
    );
    let can = StructureOps::new(&client, ME)
        .project_access("p1")
        .await
        .unwrap();
    assert!(!can);
    assert_eq!(
        body(&fake, "/rest/v1/rpc/share_op_state"),
        json!({"p_type": "bucket", "p_id": "p1"})
    );
}
