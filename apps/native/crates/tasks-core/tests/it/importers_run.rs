//! NT-50: a plan written through the import engine (`importers/run.test.ts`, one case per TS case),
//! against a fake API that records every call (the SQL tests prove the engine itself).

use crate::importers_kit;

use std::cell::Cell;
use std::collections::HashMap;
use std::rc::Rc;

use importers_kit::*;
use moduo_contracts::vocab::TaskStatusCategory as Cat;
use moduo_tasks_core::importers::plan::{choose_plan, PlanChoice};
use moduo_tasks_core::importers::run::{
    resolve_plan, run_import, ContextTask, NamedProject, ProjectTarget, ResolvedCounts, RunOptions,
    TaskAction,
};
use moduo_tasks_core::ImportedFrom;
use serde_json::{json, Value};

fn opts(fake: &FakeApi, nobody_to_me: bool) -> RunOptions {
    RunOptions {
        assign_nobody_to_me: nobody_to_me,
        assignee_of: picks(),
        new_id: fake.new_id(),
        ..RunOptions::default()
    }
}

fn sent(fake: &FakeApi) -> Vec<Value> {
    tasks_of(&fake.calls())
}

fn old(id: &str, key: &str, creator: &str, position: &str) -> ContextTask {
    ContextTask {
        id: id.into(),
        bucket_id: "p-old".into(),
        parent_id: None,
        position: position.into(),
        creator_id: creator.into(),
        imported_from: Some(ImportedFrom {
            source: "trello".into(),
            key: key.into(),
        }),
        section_id: None,
    }
}

// ── a first import ──

#[test]
fn begins_makes_the_project_section_and_missing_statuses_then_every_task_then_finishes() {
    let fake = FakeApi::default();
    let all = PlanChoice {
        include_finished: true,
        ..PlanChoice::default()
    };
    let resolved = resolve_plan(choose_plan(&trello_plan(), &all), &ctx());
    assert_eq!(
        resolved.counts,
        ResolvedCounts {
            new_tasks: 4,
            updated_tasks: 0,
            new_projects: 1,
            nobody_on_it: 2
        }
    );
    let out = block_on(run_import(&fake, &resolved, &ctx(), opts(&fake, true))).unwrap();
    let calls = fake.calls();
    assert_eq!(
        calls[0],
        call(
            "begin",
            json!({ "workspaceId": "ws", "source": "trello", "label": "Website launch" })
        )
    );
    let project = calls.iter().find(|c| c.op == "project").unwrap();
    assert_eq!(
        project.input["project"],
        json!({ "id": "id-1", "name": "Website launch", "description": "For October." })
    );
    // "To Do" is the project's own "To do"; only "Doing" is made.
    let statuses: Vec<_> = calls
        .iter()
        .filter(|c| c.op == "status")
        .map(|c| c.input["name"].clone())
        .collect();
    assert_eq!(statuses, vec![json!("Doing")]);
    let sections: Vec<_> = calls
        .iter()
        .filter(|c| c.op == "section")
        .map(|c| c.input["section"]["name"].clone())
        .collect();
    assert_eq!(sections, vec![json!("Week 1")]);
    assert_eq!(calls.last().unwrap().op, "finish");

    let made: Vec<Value> = sent(&fake)
        .into_iter()
        .filter(|t| t.get("id").is_some())
        .collect();
    let by_title = |title: &str| made.iter().find(|t| t["title"] == title).unwrap().clone();
    let (hero, photos, analytics, draft) = (
        by_title("Hero copy"),
        by_title("Photos"),
        by_title("Analytics"),
        by_title("Draft"),
    );
    assert_matches(
        &hero,
        &json!({
            "title": "Hero copy",
            "bucket_id": "id-1",
            "status_id": "st-id-1-Doing",
            "section_id": "id-2",
            // Maya is on it, but only from the re-send after its comment.
            "assignee_id": null,
            "imported_from": { "source": "trello", "key": "c1" },
        }),
    );
    assert_matches(
        &photos,
        &json!({ "status_id": "st-id-1-To do", "assignee_id": null }),
    );
    assert_matches(
        &analytics,
        &json!({ "status": "todo", "assignee_id": "me" }),
    );
    assert_matches(
        &draft,
        &json!({ "parent_id": hero["id"], "section_id": "id-2", "status": "done" }),
    );
    // The export's order, kept.
    let positions: Vec<String> = [&hero, &photos, &analytics]
        .iter()
        .map(|t| t["position"].as_str().unwrap().to_string())
        .collect();
    let mut sorted = positions.clone();
    sorted.sort();
    assert_eq!(sorted, positions);
    assert_eq!(out.unassigned, 1);
    assert_eq!(
        out.projects,
        vec![NamedProject {
            id: "id-1".into(),
            name: "Website launch".into()
        }]
    );
}

#[test]
fn adds_a_created_tasks_comments_then_sends_it_again_by_key_so_theyre_the_runs_own() {
    let fake = FakeApi::default();
    let resolved = resolve_plan(trello_plan(), &ctx());
    let out = block_on(run_import(&fake, &resolved, &ctx(), opts(&fake, false))).unwrap();
    let calls = fake.calls();
    let at = calls.iter().position(|c| c.op == "comment").unwrap();
    let body = calls[at].input["body"].as_str().unwrap().to_string();
    assert!(body.starts_with("Riley · in Trello · "), "{body}");
    assert!(body.ends_with("2026\nOption two."), "{body}");
    let resend = calls[at..].iter().find(|c| c.op == "task").unwrap();
    assert_eq!(
        resend.input["task"],
        json!({
            "title": "Hero copy",
            "imported_from": { "source": "trello", "key": "c1" },
            "assignee_id": "maya",
        })
    );
    assert_eq!(out.comments, 1);
}

// ── a re-run ──

#[test]
fn a_rerun_updates_what_the_last_run_made_where_it_is_and_makes_no_project() {
    let fake = FakeApi::default();
    let mut here = ctx();
    here.projects = vec![NamedProject {
        id: "p-old".into(),
        name: "Website launch".into(),
    }];
    here.tasks = vec![
        old("t1", "c1", "me", "a"),
        old("t2", "c2", "me", "b"),
        // Someone else's task with the same key isn't yours to update.
        old("x", "c3", "maya", "c"),
    ];
    let resolved = resolve_plan(trello_plan(), &here);
    assert_eq!(
        resolved.targets,
        vec![ProjectTarget::Existing {
            project_id: "p-old".into(),
            name: "Website launch".into()
        }]
    );
    assert_eq!(resolved.counts.new_tasks, 2);
    assert_eq!(resolved.counts.updated_tasks, 2);
    assert_eq!(resolved.counts.new_projects, 0);
    block_on(run_import(&fake, &resolved, &here, opts(&fake, false))).unwrap();
    let calls = fake.calls();
    assert!(!calls.iter().any(|c| c.op == "project"));
    let tasks = sent(&fake);
    let hero = tasks
        .iter()
        .find(|t| t["title"] == "Hero copy" && t.get("description").is_some())
        .unwrap();
    assert_eq!(
        hero,
        &json!({
            "title": "Hero copy",
            "description": "",
            "imported_from": { "source": "trello", "key": "c1" },
        })
    );
    // A new subtask of an updated parent goes under it.
    let draft = tasks.iter().find(|t| t["title"] == "Draft").unwrap();
    assert_matches(
        draft,
        &json!({ "parent_id": "existing-Hero copy", "bucket_id": "p-old" }),
    );
    // No comments on a task this run didn't make.
    assert!(!calls.iter().any(|c| c.op == "comment"));
}

// ── refusals ──

#[test]
fn makes_a_task_without_its_tags_when_tags_cant_be_made_here() {
    let fake = FakeApi::refusing(|op, input| {
        (op == "task" && input["tags"].as_array().is_some_and(|t| !t.is_empty()))
            .then(|| "You can't make new tags in this workspace.".to_string())
    });
    let out = block_on(run_import(
        &fake,
        &resolve_plan(trello_plan(), &ctx()),
        &ctx(),
        opts(&fake, false),
    ))
    .unwrap();
    assert_eq!(out.tags_left_off, 1);
    assert_eq!(out.failed, 0);
    let heroes = fake
        .calls()
        .iter()
        .filter(|c| c.op == "task" && c.input["task"]["title"] == "Hero copy")
        .count();
    assert!(heroes >= 2);
}

#[test]
fn counts_a_refused_task_and_its_subtasks_and_still_finishes() {
    let fake = FakeApi::refusing(|op, input| {
        (op == "task" && input["task"]["title"] == "Hero copy").then(|| "No access.".to_string())
    });
    let out = block_on(run_import(
        &fake,
        &resolve_plan(trello_plan(), &ctx()),
        &ctx(),
        opts(&fake, false),
    ))
    .unwrap();
    assert_eq!(out.failed, 2);
    assert_eq!(out.first_error.as_deref(), Some("No access."));
    assert_eq!(fake.calls().last().unwrap().op, "finish");
}

#[test]
fn writes_nothing_when_the_run_cant_begin() {
    let fake = FakeApi::refusing(|op, _| {
        (op == "begin").then(|| "You don't have edit access.".to_string())
    });
    let out = block_on(run_import(
        &fake,
        &resolve_plan(trello_plan(), &ctx()),
        &ctx(),
        opts(&fake, false),
    ));
    assert_eq!(out.unwrap_err(), "You don't have edit access.");
    assert_eq!(fake.calls().len(), 1);
}

#[test]
fn stops_between_tasks_when_asked_keeping_what_landed() {
    let fake = FakeApi::default();
    let stop = Rc::new(Cell::new(true));
    let o = RunOptions {
        stop: Some(stop),
        ..opts(&fake, false)
    };
    let out = block_on(run_import(
        &fake,
        &resolve_plan(trello_plan(), &ctx()),
        &ctx(),
        o,
    ))
    .unwrap();
    assert!(out.stopped);
    assert_eq!(sent(&fake).len(), 0);
    assert_eq!(fake.calls().last().unwrap().op, "finish");
}

// ── people and notices ──

#[test]
fn assigns_a_teammate_on_a_commented_task_only_in_the_resend_after_its_comments() {
    let fake = FakeApi::default();
    block_on(run_import(
        &fake,
        &resolve_plan(trello_plan(), &ctx()),
        &ctx(),
        opts(&fake, false),
    ))
    .unwrap();
    let calls = fake.calls();
    let hero_sends: Vec<_> = calls
        .iter()
        .filter(|c| c.op == "task" && c.input["task"]["title"] == "Hero copy")
        .collect();
    assert_eq!(hero_sends[0].input["task"]["assignee_id"], Value::Null);
    let first = calls.iter().position(|c| c.op == "comment").unwrap();
    let resend = calls[first..].iter().find(|c| c.op == "task").unwrap();
    assert_eq!(
        resend.input["task"],
        json!({
            "title": "Hero copy",
            "imported_from": { "source": "trello", "key": "c1" },
            "assignee_id": "maya",
        })
    );
}

#[test]
fn says_when_the_server_matched_a_task_the_app_took_for_new_and_when_counts_cant_be_read() {
    let mut fake = FakeApi::refusing(|op, _| (op == "finish").then(|| "Network".to_string()));
    fake.action_of = Some(Box::new(|t: &Value| {
        let has_id = t.get("id").is_some();
        if t["title"] == "Photos" && has_id {
            TaskAction::Updated
        } else if has_id {
            TaskAction::Created
        } else {
            TaskAction::Updated
        }
    }));
    let out = block_on(run_import(
        &fake,
        &resolve_plan(trello_plan(), &ctx()),
        &ctx(),
        opts(&fake, false),
    ))
    .unwrap();
    assert_eq!(out.matched_earlier, 1);
    assert!(out.counts_unknown);
}

#[test]
fn counts_people_and_the_nobody_on_it_tick_on_new_tasks_only() {
    let mut here = ctx();
    here.tasks = vec![ContextTask {
        bucket_id: "p".into(),
        ..old("t3", "c3", "me", "a")
    }];
    // c3 (nobody on it) came in before; c1/i1 is the only new one nobody is on.
    assert_eq!(resolve_plan(trello_plan(), &here).counts.nobody_on_it, 1);
    let _ = (HashMap::<String, String>::new(), Cat::Todo);
}
