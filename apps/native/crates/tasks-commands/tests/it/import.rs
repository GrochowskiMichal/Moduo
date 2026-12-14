//! NT-50 contract: the import runner against the fake server and a real store (`import-dialog.tsx`
//! `start`, `run.ts`, `runtime.web.agents.ts` :268-370): a run goes through the engine's ops in
//! order, reports progress, lands what it made, keeps the source's ids findable, and offers Undo of
//! the whole run; a stopped run keeps what landed; nothing in the import path looks people up.

use crate::support;

use std::cell::RefCell;
use std::rc::Rc;

use moduo_tasks_commands::{ImportPeople, IMPORT_RPCS};
use moduo_tasks_core::importers::plan::{choose_plan, PlanChoice};
use moduo_tasks_core::importers::read::read_import_text;
use moduo_tasks_core::search::task_matches_query;
use support::*;
use tokio::task::LocalSet;

const LINEAR: &str = "ID,Team,Title,Status,Parent issue,Project\nENG-1,Engineering,Billing page,Todo,,Billing\nENG-2,Engineering,Plans table,Todo,ENG-1,Billing\n";

fn plan() -> moduo_tasks_core::importers::plan::ImportPlan {
    let read = read_import_text("eng.csv", LINEAR, "UTC", None).unwrap();
    choose_plan(
        &read,
        &PlanChoice {
            include_finished: true,
            ..PlanChoice::default()
        },
    )
}

fn ids() -> Box<dyn FnMut() -> String> {
    let mut n = 0;
    Box::new(move || {
        n += 1;
        format!("new-{n}")
    })
}

fn ops(fake: &Fake) -> Vec<String> {
    fake.0
        .import_ops
        .borrow()
        .iter()
        .map(|(name, _)| name.clone())
        .collect()
}

#[tokio::test]
async fn a_run_writes_through_the_engine_lands_its_tasks_and_undoes_as_a_whole() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![]);
            let m = mount(&fake).await;
            let seen = Rc::new(RefCell::new(Vec::new()));
            let s = seen.clone();
            let (handle, run) = m.cmds.start_import(
                plan(),
                ImportPeople::default(),
                ids(),
                Some(Box::new(move |d, t| s.borrow_mut().push((d, t)))),
            );
            // Spawned on its own: nothing holds the dialog.
            let done = tokio::task::spawn_local(run).await.unwrap().expect("a run");
            assert_eq!(
                ops(&fake),
                [
                    "imports_op_begin",
                    "imports_op_project_create",
                    "tasks_op_create_with",
                    "tasks_op_create_with",
                    "imports_op_finish"
                ]
            );
            assert_eq!(seen.borrow().as_slice(), &[(1, 2), (2, 2)]);
            assert_eq!(handle.progress.get(), (2, 2));
            assert_eq!(done.made.tasks_created, 2);
            let snap = m.store.snapshot();
            let landed = snap
                .tasks
                .iter()
                .find(|t| t.title == "Billing page")
                .expect("landed");
            // Old ids stay findable (decision 35).
            assert!(task_matches_query(landed, "ENG-1", None));
            let child = snap
                .tasks
                .iter()
                .find(|t| t.title == "Plans table")
                .unwrap();
            assert_eq!(child.parent_id.as_deref(), Some(landed.id.as_str()));
            assert_eq!(
                m.said.undo_labels(),
                ["Imported 2 tasks into “Billing”.".to_string()]
            );

            m.said.take_undo(0)().await;
            assert_eq!(
                ops(&fake).last().map(String::as_str),
                Some("imports_op_undo")
            );
            // The run's tasks are deleted on the server (the next sync carries them out of the store;
            // this fake's reads report no deletions).
            let gone = fake
                .tasks()
                .iter()
                .filter(|t| !t["deleted_at"].is_null())
                .count();
            assert_eq!(gone, 2);
            let titles: Vec<_> = m
                .said
                .toasts
                .borrow()
                .iter()
                .map(|t| t.title.clone())
                .collect();
            assert_eq!(
                titles,
                ["Moved 2 tasks to Recently deleted and 1 project".to_string()]
            );
        })
        .await;
}

#[tokio::test]
async fn a_stopped_run_keeps_what_landed_and_finishes() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![]);
            let m = mount(&fake).await;
            let (handle, run) = m
                .cmds
                .start_import(plan(), ImportPeople::default(), ids(), None);
            handle.stop.set(true);
            let done = run.await.unwrap();
            assert!(done.stopped);
            assert_eq!(
                ops(&fake).last().map(String::as_str),
                Some("imports_op_finish")
            );
            assert!(handle.outcome.borrow().is_some());
        })
        .await;
}

#[tokio::test]
async fn a_run_never_starts_without_edit_access() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![]);
            let m = mount(&fake).await;
            m.cmds.set_can_edit(false);
            let (_, run) = m
                .cmds
                .start_import(plan(), ImportPeople::default(), ids(), None);
            assert!(run.await.is_err());
            assert!(ops(&fake).is_empty());
        })
        .await;
}

/// people.test.ts "offers the dialog no member lookup: the runtime's import calls are the engine's ops".
#[test]
fn the_import_ops_are_the_engines_and_none_looks_people_up() {
    let mut names = IMPORT_RPCS.to_vec();
    names.sort();
    assert!(names
        .iter()
        .all(|n| !["member", "email", "people", "person"]
            .iter()
            .any(|w| n.contains(w))));
    assert_eq!(
        names,
        [
            "comments_op_add",
            "imports_op_begin",
            "imports_op_finish",
            "imports_op_project_create",
            "imports_op_section_create",
            "imports_op_undo",
            "project_statuses_op_create",
            "tasks_op_create_with",
        ]
    );
}

fn args_of(fake: &Fake, op: &str) -> Vec<serde_json::Value> {
    fake.0
        .import_ops
        .borrow()
        .iter()
        .filter(|(name, _)| name == op)
        .map(|(_, a)| a.clone())
        .collect()
}

/// The ops' `p_*` names are the web runtime's (`runtime.web.agents.ts` :268-370): a rename fails here.
#[tokio::test]
async fn the_ops_carry_the_web_runtimes_argument_names() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![]);
            let m = mount(&fake).await;
            let (_, run) = m.cmds.start_import(plan(), ImportPeople::default(), ids(), None);
            let done = run.await.unwrap();
            m.cmds.undo_import(&done.import_id).await;
            assert_eq!(
                args_of(&fake, "imports_op_begin"),
                [serde_json::json!({ "p_workspace_id": WS, "p_source": "linear", "p_label": "eng" })]
            );
            let first = &args_of(&fake, "tasks_op_create_with")[0];
            let keys: Vec<_> = first.as_object().unwrap().keys().cloned().collect();
            assert_eq!(keys.len(), 3, "{first}");
            assert_eq!(first["p_workspace_id"], WS);
            assert_eq!(first["p_with"], serde_json::json!({ "import_id": "run-1" }));
            assert_eq!(first["p_task"]["title"], "Billing page");
            assert_eq!(
                first["p_task"]["imported_from"],
                serde_json::json!({ "source": "linear", "key": "ENG-1" })
            );
            assert_eq!(
                args_of(&fake, "imports_op_undo"),
                [serde_json::json!({ "p_workspace_id": WS, "p_import_id": "run-1" })]
            );
        })
        .await;
}

/// The toast's Undo and the dialog's "Undo this import" undo one run once: the second answers what
/// the first said, sends nothing, and the handle tells the dialog it was undone.
#[tokio::test]
async fn an_import_is_undone_once_from_the_toast_or_the_dialog() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![]);
            let m = mount(&fake).await;
            let (handle, run) = m
                .cmds
                .start_import(plan(), ImportPeople::default(), ids(), None);
            let done = run.await.unwrap();
            assert_eq!(*handle.undone.borrow(), None);
            m.said.take_undo(0)().await;
            let said = "Moved 2 tasks to Recently deleted and 1 project".to_string();
            assert_eq!(handle.undone.borrow().as_ref(), Some(&said));
            // The dialog's Undo afterwards.
            assert_eq!(m.cmds.undo_import(&done.import_id).await, Some(said));
            assert_eq!(args_of(&fake, "imports_op_undo").len(), 1);
            assert_eq!(m.said.toasts.borrow().len(), 1, "said once");
        })
        .await;
}
