//! NT-48 contract: the template commands, against the fake server and a real store
//! (`use-template-actions.tsx`): an apply or a duplicate lands every row it made and answers the
//! minted id; the toasts say what the web app says; Undo brings a deleted template back; and a copy
//! never starts offline or without edit access.

use crate::support;

use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_store::templates::{ApplyTaskTemplate, ProjectCopy};
use serde_json::json;
use support::*;
use tokio::task::LocalSet;

fn titles(m: &Mounted) -> Vec<String> {
    m.said
        .toasts
        .borrow()
        .iter()
        .map(|t| t.title.clone())
        .collect()
}

fn copy(id: &str, name: Option<&str>) -> ProjectCopy {
    ProjectCopy {
        id: id.into(),
        name: name.map(str::to_string),
        ..ProjectCopy::default()
    }
}

#[tokio::test]
async fn a_duplicate_lands_the_project_and_its_tasks_and_answers_the_minted_id() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![]);
            *fake.0.template_answer.borrow_mut() = Some(json!({
                "buckets": [with(bucket("np", false), json!({"name": "Season 2"}))],
                "tasks": [with(task("x1", "Book the venue"), json!({"bucket_id": "np"}))],
            }));
            let m = mount(&fake).await;
            let id = m
                .cmds
                .duplicate_project("p1", &copy("np", Some(" Season 2 ")))
                .await;
            assert_eq!(id.as_deref(), Some("np"));
            assert_eq!(fake.log(), vec!["duplicate p1".to_string()]);
            let snap = m.store.snapshot();
            assert!(snap
                .buckets
                .iter()
                .any(|b| b.id == "np" && b.name == "Season 2"));
            assert!(snap.tasks.iter().any(|t| t.id == "x1"));
            assert_eq!(titles(&m), vec!["Created “Season 2”".to_string()]);
        })
        .await;
}

#[tokio::test]
async fn without_a_name_the_toast_says_the_copys_name() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![]);
            *fake.0.template_answer.borrow_mut() = Some(json!({"buckets": [], "tasks": []}));
            let m = mount(&fake).await;
            m.cmds.duplicate_project("p1", &copy("np", None)).await;
            assert_eq!(titles(&m), vec!["Created “p1 (copy)”".to_string()]);
        })
        .await;
}

#[tokio::test]
async fn a_task_from_a_template_answers_the_minted_root_not_the_first_row() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![]);
            *fake.0.template_answer.borrow_mut() = Some(json!({"tasks": [
                with(task("sub", "Draft"), json!({"parent_id": "root"})),
                task("root", "Brief"),
            ]}));
            let m = mount(&fake).await;
            let input = ApplyTaskTemplate {
                id: "root".into(),
                ..ApplyTaskTemplate::default()
            };
            let id = m.cmds.apply_task_template("tt1", &input).await;
            assert_eq!(id.as_deref(), Some("root"));
            let snap = m.store.snapshot();
            assert!(snap.tasks.iter().any(|t| t.id == "root"));
            assert!(snap.tasks.iter().any(|t| t.id == "sub"));
        })
        .await;
}

#[tokio::test]
async fn share_unshare_save_and_delete_say_what_the_web_app_says_and_undo_restores() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![]);
            let m = mount(&fake).await;
            m.cmds.share_template(TemplateKind::Task, "t1", true).await;
            m.cmds.share_template(TemplateKind::Task, "t1", false).await;
            m.cmds
                .save_template_edit(TemplateKind::Task, "t1", &Default::default())
                .await;
            assert_eq!(
                titles(&m),
                vec![
                    "“Brief” is shared with the workspace".to_string(),
                    "“Brief” is only yours now".into(),
                    "Template saved".into(),
                ]
            );
            assert!(
                m.cmds
                    .delete_template(TemplateKind::Task, "t1", "Brief")
                    .await
            );
            assert_eq!(m.said.undo_labels(), vec!["Deleted “Brief”".to_string()]);
            m.said.take_undo(0)().await;
            let patches = fake.0.template_patches.borrow().clone();
            assert_eq!(patches[3], json!({"deleted": true}));
            assert_eq!(patches[4], json!({"deleted": false}));
        })
        .await;
}

#[tokio::test]
async fn offline_or_without_edit_a_copy_never_starts() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![]);
            let m = mount(&fake).await;
            m.cmds.set_can_edit(false);
            assert_eq!(
                m.cmds.duplicate_project("p1", &copy("np", Some("X"))).await,
                None
            );
            assert!(!m.said.errors().is_empty(), "says why");
            m.cmds.set_can_edit(true);
            m.said.clear();
            m.store.went_offline();
            let input = ApplyTaskTemplate {
                id: "r".into(),
                ..ApplyTaskTemplate::default()
            };
            assert_eq!(m.cmds.apply_task_template("tt1", &input).await, None);
            assert!(m.said.said_offline());
            assert_eq!(m.cmds.can_copy_source(TemplateKind::Task, "t1").await, None);
            assert!(fake.log().is_empty(), "nothing sent");
            assert!(!m.store.snapshot().buckets.iter().any(|b| b.id == "np"));
        })
        .await;
}

#[tokio::test]
async fn can_copy_feeds_the_save_dialogs_access() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![]);
            let m = mount(&fake).await;
            assert_eq!(
                m.cmds.can_copy_source(TemplateKind::Project, "p1").await,
                Some(false)
            );
            fake.0.can_copy.set(true);
            assert_eq!(
                m.cmds.can_copy_source(TemplateKind::Project, "p1").await,
                Some(true)
            );
        })
        .await;
}
