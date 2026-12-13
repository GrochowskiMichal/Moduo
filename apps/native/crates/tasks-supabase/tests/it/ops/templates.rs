//! NT-48: the template ops, one to one from `apps/app/src/lib/runtime.web.templates.test.ts` (5).
//! A child of `tests/it/ops.rs` (kept apart for the 32 KB file cap).

use moduo_contracts::vocab::TemplateKind;
use moduo_supabase::testing::Fake;
use moduo_tasks_store::templates::{
    apply_task_template_fields, ApplyTaskTemplate, ProjectCopy, TemplatePatch,
};
use moduo_tasks_supabase::templates::TemplateOps;
use serde_json::{json, Value};

fn row(over: Value) -> Value {
    let mut r = json!({
        "id": "t1", "workspace_id": "ws", "owner_id": "u1", "name": "Season kit",
        "shared": false, "private_source": false, "shareable": true,
        "summary": {"tasks": 3, "top": 2, "sections": 1, "dated": true, "people": false},
        "created_at": "2026-10-13T10:00:00Z", "updated_at": "2026-10-13T10:00:00Z",
        "deleted_at": null,
    });
    if let (Some(o), Value::Object(x)) = (r.as_object_mut(), over) {
        o.extend(x);
    }
    r
}

fn body(fake: &Fake, path: &str) -> Value {
    serde_json::from_str(&fake.last(path).expect("a request").body).unwrap()
}

fn s(v: &str) -> Option<String> {
    Some(v.into())
}

#[tokio::test]
async fn lists_both_kinds_a_missing_table_fails_loudly() {
    let fake = Fake::start().await;
    let client = super::signed_in(&fake).await;
    fake.answer(
        "/rest/v1/task_templates",
        200,
        &json!([row(json!({"id": "a", "name": "Brief"}))]).to_string(),
    );
    fake.answer(
        "/rest/v1/project_templates",
        200,
        &json!([row(json!({"id": "b"}))]).to_string(),
    );
    let list = TemplateOps::new(&client)
        .list_templates("ws")
        .await
        .unwrap();
    let got: Vec<(String, TemplateKind)> = list.into_iter().map(|t| (t.id, t.kind)).collect();
    assert_eq!(
        got,
        vec![
            ("a".into(), TemplateKind::Task),
            ("b".into(), TemplateKind::Project)
        ]
    );

    let before = Fake::start().await;
    let client = super::signed_in(&before).await;
    before.answer(
        "/rest/v1/task_templates",
        404,
        &json!({"code": "PGRST205",
        "message": "Could not find the table 'public.task_templates'"})
        .to_string(),
    );
    before.answer(
        "/rest/v1/project_templates",
        404,
        &json!({"code": "42P01",
        "message": "relation \"public.project_templates\" does not exist"})
        .to_string(),
    );
    let err = TemplateOps::new(&client)
        .list_templates("ws")
        .await
        .unwrap_err()
        .to_string();
    assert!(
        err.contains("task_templates") || err.contains("project_templates"),
        "{err}"
    );
}

#[tokio::test]
async fn duplicates_through_the_op_with_the_minted_id_and_maps_the_answer() {
    let fake = Fake::start().await;
    let client = super::signed_in(&fake).await;
    let answer = json!({"buckets": [{"id": "np"}], "tasks": []});
    fake.answer(
        "/rest/v1/rpc/projects_op_duplicate",
        200,
        &answer.to_string(),
    );
    let input = ProjectCopy {
        id: "np".into(),
        name: s(" Season 2 "),
        starts_on: Some(s("2027-01-04")),
        keep_people: Some(false),
        ..Default::default()
    };
    let done = TemplateOps::new(&client)
        .duplicate_project("ws", "p1", &input)
        .await
        .unwrap();
    assert_eq!(fake.all().len(), 1);
    assert_eq!(
        body(&fake, "/rest/v1/rpc/projects_op_duplicate"),
        json!({"p_workspace_id": "ws", "p_project_id": "p1",
            "p_fields": {"id": "np", "name": "Season 2", "starts_on": "2027-01-04", "keep_people": false}})
    );
    assert_eq!(done.raw, answer);
}

#[test]
fn a_task_templates_destination_omitted_keeps_the_templates_null_is_your_inbox() {
    let f = |i: ApplyTaskTemplate| Value::Object(apply_task_template_fields(&i));
    assert_eq!(
        f(ApplyTaskTemplate {
            id: "t".into(),
            date: Some(None),
            ..Default::default()
        }),
        json!({"id": "t", "date": null})
    );
    assert_eq!(
        f(ApplyTaskTemplate {
            id: "t".into(),
            project_id: Some(None),
            section_id: Some(s("s1")),
            date: Some(s("2027-01-01")),
            ..Default::default()
        }),
        json!({"id": "t", "project_id": null, "section_id": null, "date": "2027-01-01"})
    );
    assert_eq!(
        f(ApplyTaskTemplate {
            id: "t".into(),
            title: s(" Brief "),
            project_id: Some(s("p")),
            section_id: Some(s("s1")),
            assignee_id: Some(None),
            ..Default::default()
        }),
        json!({"id": "t", "title": "Brief", "project_id": "p", "section_id": "s1", "assignee_id": null})
    );
}

#[tokio::test]
async fn passes_the_servers_error_through() {
    let fake = Fake::start().await;
    let client = super::signed_in(&fake).await;
    fake.answer(
        "/rest/v1/rpc/task_templates_op_save",
        404,
        &json!({"code": "PGRST202",
        "message": "Could not find the function public.task_templates_op_save"})
        .to_string(),
    );
    let err = TemplateOps::new(&client)
        .save_task_template("ws", "t1", None, None)
        .await
        .unwrap_err()
        .to_string();
    assert!(
        err.contains("Could not find the function public.task_templates_op_save"),
        "{err}"
    );
}

#[tokio::test]
async fn an_update_answers_with_the_template_and_its_body() {
    let fake = Fake::start().await;
    let client = super::signed_in(&fake).await;
    let b = json!({"v": 1, "kind": "task", "anchor": "due", "tasks": [{"title": "Brief", "parent": null}]});
    fake.answer(
        "/rest/v1/rpc/templates_op_update",
        200,
        &row(json!({"kind": "task", "body": b})).to_string(),
    );
    let patch = TemplatePatch {
        shared: Some(true),
        ..Default::default()
    };
    let saved = TemplateOps::new(&client)
        .update_template("ws", TemplateKind::Task, "t1", &patch)
        .await
        .unwrap();
    assert_eq!(
        body(&fake, "/rest/v1/rpc/templates_op_update"),
        json!({"p_workspace_id": "ws", "p_kind": "task", "p_template_id": "t1", "p_patch": {"shared": true}})
    );
    assert_eq!(saved.body.kind(), TemplateKind::Task);
    assert_eq!(saved.body.tasks()[0].title, "Brief");
}
