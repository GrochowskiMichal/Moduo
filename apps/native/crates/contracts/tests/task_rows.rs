//! NT-2: the row mappers, the patch-to-wire functions and the local-day helpers, ported one to one
//! from `apps/app/src/lib/task-rows.local-day.test.ts` (5 cases) and
//! `apps/app/src/lib/task-rows.structure.test.ts` (8 cases). The TypeScript run pins
//! `TZ=America/Los_Angeles`; here every helper takes the zone, and the tests pass that one.

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{ImportedFrom, Task};
use moduo_contracts::task_rows::{
    bucket_row_to_model, local_day_of, section_row_to_model, task_create_op_input, task_due_day,
    task_patch_to_columns, task_patch_to_op_fields, task_reminder_row_to_model, task_row_to_model,
    team_row_to_model, TaskFieldPatch,
};
use moduo_contracts::vocab::{ProjectState, TaskReminderKind};
use serde_json::{json, Map, Value};

fn la() -> TimeZone {
    TimeZone::get("America/Los_Angeles").expect("tzdb has Los Angeles")
}

/// `new Date(y, m - 1, d, h, min).toISOString()` on a device in Los Angeles.
fn local_iso(y: i16, m: i8, d: i8, h: i8, min: i8) -> String {
    date(y, m, d)
        .at(h, min, 0, 0)
        .to_zoned_datetime(la())
        .expect("a real local time")
        .timestamp()
        .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string()
}

fn obj(v: Value) -> Map<String, Value> {
    match v {
        Value::Object(m) => m,
        _ => panic!("not an object"),
    }
}

// ── task-rows.local-day.test.ts ─────────────────────────────────────────────

#[test]
fn local_day_of_returns_a_real_bare_day_as_it_is() {
    let tz = la();
    for day in ["2026-11-10", "2026-02-28", "2028-02-29", "2026-12-31"] {
        assert_eq!(local_day_of(Some(day), &tz).as_deref(), Some(day));
    }
}

#[test]
fn local_day_of_reads_an_impossible_bare_day_as_unreadable() {
    let tz = la();
    for day in [
        "2026-02-31",
        "2026-02-29",
        "2026-13-01",
        "2026-00-10",
        "2026-04-31",
    ] {
        assert_eq!(local_day_of(Some(day), &tz), None, "{day}");
    }
}

#[test]
fn local_day_of_reads_an_instant_as_its_local_day_at_0030_and_2330() {
    let tz = la();
    let early = local_iso(2026, 11, 10, 0, 30);
    let late = local_iso(2026, 11, 10, 23, 30);
    assert_eq!(
        local_day_of(Some(&early), &tz).as_deref(),
        Some("2026-11-10")
    );
    assert_eq!(
        local_day_of(Some(&late), &tz).as_deref(),
        Some("2026-11-10")
    );
}

#[test]
fn local_day_of_reads_nothing_and_garbage_as_none() {
    let tz = la();
    assert_eq!(local_day_of(None, &tz), None);
    assert_eq!(local_day_of(Some(""), &tz), None);
    assert_eq!(local_day_of(Some("not a date"), &tz), None);
}

#[test]
fn task_due_day_prefers_the_derived_day_else_the_due_dates_local_day() {
    let tz = la();
    assert_eq!(
        task_due_day(Some("2026-11-09"), Some("2026-11-10T12:00:00.000Z"), &tz).as_deref(),
        Some("2026-11-09")
    );
    assert_eq!(
        task_due_day(None, Some("2026-11-10"), &tz).as_deref(),
        Some("2026-11-10")
    );
    assert_eq!(task_due_day(None, None, &tz), None);
}

// ── task-rows.structure.test.ts ─────────────────────────────────────────────

const NOW: &str = "2026-10-11T10:00:00Z";

fn task_row(over: Value) -> Value {
    let mut row = obj(json!({
        "id": "t1",
        "workspace_id": "ws",
        "owner_id": "u1",
        "assignee_id": "u1",
        "bucket_id": "p1",
        "title": "Problem set 1",
        "status": "todo",
        "duration_minutes": 60,
        "created_at": NOW,
        "updated_at": NOW,
    }));
    row.extend(obj(over));
    Value::Object(row)
}

fn task(over: Value) -> Task {
    task_row_to_model(&task_row(over), &la()).expect("a task row")
}

#[test]
fn task_rows_read_the_section_team_estimate_and_import_key() {
    let t = task(json!({
        "section_id": "s1",
        "team_id": "tm1",
        "estimate_minutes": 240,
        "imported_from": { "source": "todoist", "key": "8812" },
    }));
    assert_eq!(t.section_id, Some(Some("s1".into())));
    assert_eq!(t.team_id, Some(Some("tm1".into())));
    assert_eq!(t.estimate_minutes, Some(Some(240)));
    assert_eq!(
        t.imported_from,
        Some(Some(ImportedFrom {
            source: "todoist".into(),
            key: "8812".into()
        }))
    );
    // duration_minutes is the scheduled block now; the estimate is its own.
    assert_eq!(t.duration_minutes, Some(60));
    assert_eq!(t.estimate(), Some(240));
}

#[test]
fn task_rows_leave_the_fields_out_on_a_row_from_before_it_so_the_estimate_is_duration_minutes() {
    let t = task(json!({}));
    assert!(t.estimate_minutes.is_none() && t.section_id.is_none() && t.team_id.is_none());
    assert_eq!(t.estimate(), Some(60));
    // A null estimate on a migrated row is "no estimate", whatever the block.
    assert_eq!(task(json!({ "estimate_minutes": null })).estimate(), None);
}

#[test]
fn task_rows_send_the_new_fields_to_the_ops_by_their_column_names() {
    let patch = TaskFieldPatch {
        section_id: Some(Some("s1".into())),
        team_id: Some(None),
        estimate_minutes: Some(Some(90)),
        ..Default::default()
    };
    assert_eq!(
        Value::Object(task_patch_to_op_fields(&patch, &la())),
        json!({ "section_id": "s1", "team_id": null, "estimate_minutes": 90 })
    );
}

#[test]
fn task_rows_create_with_them_only_when_set() {
    let tz = la();
    let base = Task {
        id: "t2".into(),
        ..task(json!({}))
    };
    assert!(!task_create_op_input(&base, &tz).contains_key("section_id"));
    let input = task_create_op_input(
        &Task {
            section_id: Some(Some("s1".into())),
            team_id: Some(Some("tm1".into())),
            estimate_minutes: Some(Some(30)),
            imported_from: Some(Some(ImportedFrom {
                source: "trello".into(),
                key: "c1".into(),
            })),
            ..base
        },
        &tz,
    );
    assert_eq!(
        [
            &input["section_id"],
            &input["team_id"],
            &input["estimate_minutes"],
            &input["imported_from"]
        ],
        [
            &json!("s1"),
            &json!("tm1"),
            &json!(30),
            &json!({ "source": "trello", "key": "c1" })
        ]
    );
}

#[test]
fn task_rows_the_raw_column_write_has_no_estimate_or_section_column() {
    let patch = TaskFieldPatch {
        estimate_minutes: Some(Some(45)),
        section_id: Some(Some("s1".into())),
        ..Default::default()
    };
    assert_eq!(
        Value::Object(task_patch_to_columns(&patch, NOW)),
        json!({ "duration_minutes": 45, "updated_at": NOW })
    );
}

#[test]
fn structure_rows_projects_carry_their_fields_read_laxly() {
    let p = bucket_row_to_model(&json!({
        "id": "p1",
        "workspace_id": "ws",
        "name": "Acme",
        "status": "on_hold",
        "starts_on": "2026-11-02",
        "target_on": "2026-12-18",
        "lead_id": "u1",
        "client_contact_id": "c1",
        "area_id": "a1",
        "group_label": "Clients",
        "created_at": NOW,
        "updated_at": NOW,
    }))
    .expect("a bucket row");
    assert_eq!(p.status, Some(ProjectState::OnHold));
    assert_eq!(p.starts_on, Some(Some("2026-11-02".into())));
    assert_eq!(p.target_on, Some(Some("2026-12-18".into())));
    assert_eq!(p.lead_id, Some(Some("u1".into())));
    assert_eq!(p.client_contact_id, Some(Some("c1".into())));
    assert_eq!(p.area_id, Some(Some("a1".into())));
    assert_eq!(p.group.as_deref(), Some("Clients"));
    let old = bucket_row_to_model(&json!({
        "id": "p1",
        "workspace_id": "ws",
        "name": "Acme",
        "created_at": NOW,
        "updated_at": NOW,
    }))
    .expect("an old bucket row");
    assert_eq!(old.status, None);
    assert_eq!(old.client_company_id, None);
}

#[test]
fn structure_rows_a_projects_client_can_be_a_company_and_a_row_from_before_it_has_no_such_field() {
    let row = |over: Value| {
        let mut r = obj(json!({
            "id": "p1",
            "workspace_id": "ws",
            "name": "Acme",
            "status": "active",
            "created_at": NOW,
            "updated_at": NOW,
        }));
        r.extend(obj(over));
        bucket_row_to_model(&Value::Object(r)).expect("a bucket row")
    };
    let company = row(json!({ "client_contact_id": null, "client_company_id": "co1" }));
    assert_eq!(
        (company.client_contact_id, company.client_company_id),
        (Some(None), Some(Some("co1".into())))
    );
    let person = row(json!({ "client_contact_id": "c1", "client_company_id": null }));
    assert_eq!(
        (person.client_contact_id, person.client_company_id),
        (Some(Some("c1".into())), Some(None))
    );
    assert_eq!(
        row(json!({ "client_contact_id": "c1" })).client_company_id,
        None
    );
}

#[test]
fn structure_rows_sections_teams_and_reminders_map_unknown_kinds_read_safely() {
    let s = section_row_to_model(&json!({
        "id": "s1",
        "workspace_id": "ws",
        "project_id": "p1",
        "name": "Final exam",
        "position": 3,
        "ends_on": "2026-12-15",
        "created_at": NOW,
        "updated_at": NOW,
    }))
    .expect("a section row");
    assert_eq!(
        (
            s.name.as_str(),
            s.starts_on,
            s.ends_on.as_deref(),
            s.position
        ),
        ("Final exam", None, Some("2026-12-15"), 3.0)
    );
    let t = team_row_to_model(&json!({
        "id": "tm1",
        "workspace_id": "ws",
        "name": "Design",
        "mark": "DS",
        "created_at": NOW,
        "updated_at": NOW,
    }))
    .expect("a team row");
    assert_eq!(
        (t.mark.as_str(), t.default_project_id, t.color),
        ("DS", None, None)
    );
    let r = task_reminder_row_to_model(&json!({
        "id": "r1",
        "workspace_id": "ws",
        "task_id": "t1",
        "user_id": "u1",
        "kind": "two_days_before",
        "at": NOW,
        "created_at": NOW,
        "updated_at": NOW,
    }))
    .expect("a reminder row");
    assert_eq!(r.kind, TaskReminderKind::At);
}
