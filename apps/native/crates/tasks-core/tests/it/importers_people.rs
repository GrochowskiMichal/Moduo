//! NT-50: who an export's assignees are is decided in the app (`importers/people.test.ts`, one case
//! per TS case), from what the member list already shows the person importing (names, their own
//! email), and by their own picks in the preview. Nothing in the import path can tell them a
//! member's email they couldn't already see.

use crate::importers_kit;

use std::collections::HashMap;

use importers_kit::*;
use moduo_tasks_core::importers::plan::{
    person_from, plan_people, plan_task, suggest_assignees, ImportPlan, Me, Member, PlanPerson,
    PlanProject, PlanTask,
};
use moduo_tasks_core::importers::run::{resolve_plan, run_import, RunOptions};
use moduo_tasks_core::importers::sources::ImportSource;

fn members() -> Vec<Member> {
    let m = |id: &str, name: &str, can: bool| Member {
        user_id: id.into(),
        full_name: name.into(),
        can_take_tasks: can,
    };
    vec![
        m("me", "Sam Student", true),
        m("maya", "Maya Chen", true),
        m("alex1", "Alex Kim", true),
        m("alex2", "alex kim", true),
        m("vic", "Vic Viewer", false),
    ]
}

fn me() -> Me {
    Me {
        user_id: "me".into(),
        email: Some("sam@school.edu".into()),
    }
}

fn p(name: Option<&str>, email: Option<&str>) -> PlanPerson {
    PlanPerson {
        name: name.map(Into::into),
        email: email.map(Into::into),
    }
}

// ── reading people from a file ──

#[test]
fn takes_names_emails_and_both() {
    assert_eq!(
        person_from("Maya Chen", ""),
        Some(p(Some("Maya Chen"), None))
    );
    assert_eq!(
        person_from("maya@example.com", ""),
        Some(p(None, Some("maya@example.com")))
    );
    assert_eq!(
        person_from("Maya Chen", "Maya@Example.com"),
        Some(p(Some("Maya Chen"), Some("maya@example.com")))
    );
    assert_eq!(
        person_from("Maya Chen <maya@example.com>", ""),
        Some(p(Some("Maya Chen"), Some("maya@example.com")))
    );
    assert_eq!(person_from("  ", ""), None);
}

// ── suggesting who they are here ──

fn suggested() -> HashMap<String, Option<String>> {
    let people = vec![
        (
            "sam@school.edu".to_string(),
            p(None, Some("sam@school.edu")),
        ),
        ("maya chen".to_string(), p(Some("Maya Chen"), None)),
        ("alex kim".to_string(), p(Some("Alex Kim"), None)),
        ("vic viewer".to_string(), p(Some("Vic Viewer"), None)),
        ("jan@acme.com".to_string(), p(None, Some("jan@acme.com"))),
    ];
    suggest_assignees(&people, &members(), &me())
}

#[test]
fn matches_your_own_email_and_a_member_by_a_name_only_one_member_has() {
    let picks = suggested();
    assert_eq!(picks["sam@school.edu"].as_deref(), Some("me"));
    assert_eq!(picks["maya chen"].as_deref(), Some("maya"));
}

#[test]
fn leaves_a_shared_name_someone_who_cant_take_tasks_and_an_unknown_email_to_the_importer() {
    let picks = suggested();
    assert_eq!(picks["alex kim"], None);
    assert_eq!(picks["vic viewer"], None);
    assert_eq!(picks["jan@acme.com"], None);
}

#[test]
fn never_matches_a_member_by_an_email_the_app_cant_read() {
    // Maya's real email is in the file, but members' emails aren't in the member list: only her
    // name could find her, so an email-only entry stays Unassigned.
    let by_email = suggest_assignees(
        &[(
            "maya@example.com".to_string(),
            p(None, Some("maya@example.com")),
        )],
        &members(),
        &me(),
    );
    assert_eq!(by_email["maya@example.com"], None);
}

// ── nothing in the import path looks people up ──

fn q4() -> ImportPlan {
    ImportPlan {
        source: ImportSource::Asana,
        label: "Q4".into(),
        projects: vec![PlanProject {
            name: "Q4".into(),
            tasks: vec![
                plan_task(PlanTask {
                    assignee: person_from("", "maya@example.com"),
                    ..PlanTask::new("1", "Launch email")
                }),
                plan_task(PlanTask {
                    assignee: person_from("Jan Novak", "jan@acme.com"),
                    ..PlanTask::new("2", "Venue")
                }),
            ],
            ..PlanProject::default()
        }],
        skipped: Default::default(),
        notes: Default::default(),
    }
}

#[test]
fn lists_each_person_once_with_their_tasks() {
    let listed: Vec<_> = plan_people(&q4(), None)
        .into_iter()
        .map(|p| (p.label, p.tasks))
        .collect();
    assert_eq!(
        listed,
        vec![
            ("Jan Novak · jan@acme.com".to_string(), 1),
            ("maya@example.com".to_string(), 1),
        ]
    );
}

#[test]
fn sends_the_server_only_the_member_the_importer_picked_never_the_files_emails_or_names() {
    let fake = FakeApi::default();
    let plan = q4();
    let c = ctx();
    let out = block_on(run_import(
        &fake,
        &resolve_plan(plan, &c),
        &c,
        RunOptions {
            assignee_of: picks(),
            new_id: fake.new_id(),
            ..RunOptions::default()
        },
    ));
    assert!(out.is_ok());
    let wire = serde_json::to_string(
        &fake
            .calls()
            .iter()
            .map(|c| c.input.clone())
            .collect::<Vec<_>>(),
    )
    .unwrap();
    assert!(!wire.contains("maya@example.com"));
    assert!(!wire.contains("jan@acme.com"));
    assert!(!wire.contains("Jan Novak"));
    assert!(wire.contains("\"assignee_id\":\"maya\""));
}

// "offers the dialog no member lookup: the runtime's import calls are the engine's ops" reads the
// web runtime's keys; its port is in tasks-commands/tests/it/import.rs
// (`the_import_ops_are_the_engines_and_none_looks_people_up`), where the calls live.
