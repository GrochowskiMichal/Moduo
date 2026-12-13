//! The project panel (the panel part of old `tests/projects.rs`).

use crate::detail_support;

use std::sync::Arc;

use detail_support::*;
use moduo_contracts::model::Section;
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_ui::dialogs::OpenDialog;
use moduo_tasks_ui::intent::ProjectIntent;
use moduo_tasks_ui::{TasksIntent, UiRequest};
use moduo_ui::rune::TextEdit;

fn section(id: &str, name: &str) -> Section {
    Section {
        id: id.into(),
        workspace_id: "w".into(),
        project_id: "b1".into(),
        name: name.into(),
        position: 1.0,
        starts_on: None,
        ends_on: None,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

fn on_project() -> moduo_tasks_ui::TasksUi {
    let mut done = task(1);
    done.status = TaskStatus::Done;
    done.section_id = Some(Some("s1".into()));
    let mut open_one = task(2);
    open_one.section_id = Some(Some("s1".into()));
    let mut s = snapshot(vec![done, open_one, task(3)]);
    s.sections = Arc::new(vec![section("s1", "Design")]);
    let mut t = mount(s);
    t.act(|t| t.pick("b1"));
    t.take_intents();
    t
}

#[test]
fn the_panel_counts_the_project() {
    let t = on_project();
    let f = t.project.facts(&t.ctx).expect("the panel");
    assert_eq!(f.name, "Acme rebrand");
    assert_eq!(f.progress_label, "1 of 3 done");
    let design = &f.sections[0];
    assert_eq!(design.name, "Design");
    assert_eq!(design.count, "1 of 2");
}

#[test]
fn no_project_no_panel() {
    let mut t = on_project();
    t.act(|t| t.pick("inbox"));
    assert!(t.project.facts(&t.ctx).is_none());
}

#[test]
fn adding_a_section_sends_it() {
    let mut t = on_project();
    t.act(|t| t.project.start_add(&t.ctx, &mut t.out));
    assert!(t.project.adding.is_some());
    t.project.adding = Some(TextEdit::new(" Launch "));
    t.act(|t| t.project.commit_add(&mut t.out));
    let sent = t.take_intents();
    assert!(
        matches!(sent.as_slice(), [TasksIntent::Project(ProjectIntent::AddSection { project_id, name })] if project_id == "b1" && name == "Launch"),
        "{sent:?}"
    );
}

#[test]
fn an_empty_name_adds_nothing() {
    let mut t = on_project();
    t.act(|t| t.project.start_add(&t.ctx, &mut t.out));
    t.act(|t| t.project.commit_add(&mut t.out));
    assert!(t.take_intents().is_empty());
    assert!(t.project.adding.is_none());
}

#[test]
fn renaming_a_section_saves_a_new_name_only() {
    let mut t = on_project();
    t.act(|t| t.project.start_rename("s1", &t.ctx, &mut t.out));
    t.act(|t| t.project.commit_rename(&mut t.out));
    assert!(t.take_intents().is_empty(), "same name: nothing sent");
    t.act(|t| t.project.start_rename("s1", &t.ctx, &mut t.out));
    if let Some((_, edit, _)) = t.project.renaming.as_mut() {
        *edit = TextEdit::new("Visual design");
    }
    t.act(|t| t.project.commit_rename(&mut t.out));
    let sent = t.take_intents();
    assert!(
        matches!(sent.as_slice(), [TasksIntent::Project(ProjectIntent::RenameSection { id, name })] if id == "s1" && name == "Visual design"),
        "{sent:?}"
    );
}

#[test]
fn edit_statuses_opens_its_dialog() {
    let t = on_project();
    let mut out = moduo_tasks_ui::Out::default();
    t.project.edit_statuses(&mut out);
    assert!(matches!(
        out.requests.as_slice(),
        [UiRequest::OpenDialog(OpenDialog::Statuses(id))] if id == "b1"
    ));
}
