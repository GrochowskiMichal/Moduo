//! NT-48 contract: Templates. Save a task as a template and make a task from it, edit a project
//! template (name, sections, tasks), and duplicate a project. React: `templates-view.tsx`,
//! `template-editor.tsx`, `template-dialogs.tsx`.
//!
//! The trap: the views report what the person asked for (`TemplateIntent`); the owner runs the
//! commands, so a refused write never leaves a view showing it.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_store::templates::{template_from_row, Template, TemplateBody, TemplateWithBody};
use moduo_tasks_ui::intent::{TasksIntent, TemplateIntent};
use moduo_tasks_ui::templates::{share_confirm_text, Line, TemplateAsk};
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{Reply, TasksUi, UiRequest};
use serde_json::json;

fn clock() -> Clock {
    Clock {
        now: date(2026, 11, 30)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

fn bucket(id: &str, name: &str) -> moduo_contracts::model::Bucket {
    moduo_contracts::task_rows::bucket_row_to_model(&json!({
        "id": id, "workspace_id": "w", "owner_id": "u1", "name": name, "is_system": false,
        "position": id, "created_at": "", "updated_at": "", "deleted_at": null,
        "status": "active", "starts_on": "2027-01-04",
    }))
    .unwrap()
}

/// Tasks for user u1, loaded, with one project.
fn ui() -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            buckets: Arc::new(vec![bucket("p1", "Season 1")]),
            ..Snapshot::default()
        }
        .indexed(),
    ));
    t.take_intents();
    t
}

fn templates(t: &mut TasksUi, list: Vec<Template>) {
    t.reply(Reply::Templates(list));
}

/// The template intents sent since the last call.
fn sent(t: &mut TasksUi) -> Vec<TemplateIntent> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Template(i) => Some(i),
            _ => None,
        })
        .collect()
}

fn last(t: &mut TasksUi) -> TemplateIntent {
    sent(t).pop().expect("a template intent")
}

fn task_template() -> Template {
    template_from_row(
        &json!({"id": "tt1", "workspace_id": "w", "owner_id": "u1", "name": "Brief",
            "shared": false, "shareable": true,
            "summary": {"tasks": 3, "top": 1, "dated": false, "title": "Write the brief"}}),
        Some(TemplateKind::Task),
    )
    .unwrap()
}

fn project_template() -> TemplateWithBody {
    let row = json!({"id": "pt1", "workspace_id": "w", "owner_id": "u1", "name": "Season kit",
        "shared": false, "shareable": true, "summary": {"tasks": 1, "sections": 1}});
    let template = template_from_row(&row, Some(TemplateKind::Project)).unwrap();
    let body = TemplateBody::of(
        &json!({"name": "Season", "statuses": [], "sections": [{"name": "Plan", "starts": null, "ends": null}],
            "tasks": [{"title": "Book the venue", "parent": null, "section": 0, "status": null}],
            "relations": []}),
        TemplateKind::Project,
    );
    TemplateWithBody { template, body }
}

#[test]
fn opening_templates_reads_the_list_and_leaving_closes_the_editor() {
    let mut t = ui();
    t.act(|t| t.pick("templates"));
    assert!(
        t.take_intents().contains(&TasksIntent::ReadTemplates),
        "read on demand"
    );
    t.reply(Reply::TemplateBody(project_template()));
    assert!(t.templates.editor.is_some());
    t.act(|t| t.pick("all"));
    assert!(
        t.templates.editor.is_none(),
        "leaving the place closes the editor"
    );
    t.take_intents();
    t.act(|t| t.pick("templates"));
    assert!(
        t.take_intents().contains(&TasksIntent::ReadTemplates),
        "read again on each open"
    );
}

#[test]
fn save_a_task_as_a_template_and_apply_it() {
    // ⋯ → Save as template: the task's title is the name; Save template saves it.
    let mut t = ui();
    t.act(|t| {
        t.out
            .request(UiRequest::OpenTemplateDialog(TemplateAsk::SaveAs {
                kind: TemplateKind::Task,
                source_id: "t1".into(),
                name: "Write the brief".into(),
            }))
    });
    let d = t.templates.save_dialog_mut().expect("the save dialog");
    assert_eq!(d.name.text, "Write the brief");
    d.name.replace_text("Brief");
    t.act(|t| t.templates.submit(&mut t.out));
    assert_eq!(
        last(&mut t),
        TemplateIntent::SaveAs {
            kind: TemplateKind::Task,
            source_id: "t1".into(),
            name: "Brief".into()
        }
    );
    assert!(t.templates.dialog.is_none(), "it closes once sent");

    // The Templates place lists it under Tasks; Use… opens New task from it.
    templates(&mut t, vec![task_template()]);
    assert_eq!(t.templates.tasks().len(), 1);
    assert!(
        t.templates.projects().is_empty(),
        "no project templates, no section"
    );
    t.act(|t| t.templates.use_template("tt1", &t.ctx, &mut t.out));

    // New task from “Brief”: its title, into a project, Create.
    let d = t.templates.apply_dialog_mut().expect("the apply dialog");
    assert_eq!(d.heading(), "New task from “Brief”");
    let keys: Vec<String> = d.places().into_iter().map(|p| p.1).collect();
    assert_eq!(keys, vec!["inbox".to_string(), "p1".into()]);
    d.set_project(Some("p1".into()));
    t.act(|t| t.templates.submit(&mut t.out));
    assert_eq!(
        last(&mut t),
        TemplateIntent::ApplyTask {
            template_id: "tt1".into(),
            title: "Write the brief".into(),
            project_id: Some(Some("p1".into())),
            date: None,
        }
    );
}

#[test]
fn edit_a_project_template() {
    let mut t = ui();
    t.reply(Reply::TemplateBody(project_template()));
    let e = t.templates.editor.as_mut().expect("the editor");
    assert!(e.can_edit, "its owner, with edit rights");
    assert!(e.field(Line::Section(0)).is_some());
    assert!(e.field(Line::Task(0)).is_some());
    assert!(!e.dirty(), "nothing changed yet");

    // Rename the template.
    e.name.replace_text("Launch kit");
    assert!(e.dirty(), "Not saved yet");
    assert!(e.use_intent().is_none(), "Use… waits for Save");

    // Add a section and a task.
    e.add_section();
    assert!(e.field(Line::Section(1)).is_some());
    e.add_task();
    e.set_line(Line::Task(1), "Kickoff");

    t.act(|t| t.templates.save_editor(&mut t.out));
    let TemplateIntent::Save { id, kind, patch } = last(&mut t) else {
        panic!("a save");
    };
    assert_eq!((id.as_str(), kind), ("pt1", TemplateKind::Project));
    assert_eq!(patch.name.as_deref(), Some("Launch kit"));
    let body = patch.body.expect("the body changed");
    assert_eq!(
        body.sections(),
        vec!["Plan".to_string(), "New section".into()]
    );
    let titles: Vec<String> = body.tasks().into_iter().map(|t| t.title).collect();
    assert_eq!(titles, vec!["Book the venue".to_string(), "Kickoff".into()]);
}

#[test]
fn duplicate_a_project() {
    let mut t = ui();
    t.act(|t| {
        t.out
            .request(UiRequest::OpenTemplateDialog(TemplateAsk::Duplicate {
                project_id: "p1".into(),
            }))
    });
    let d = t.templates.copy_dialog_mut().expect("the copy dialog");
    assert_eq!(d.heading().0, "Duplicate “Season 1”");
    assert!(d.dated, "it has dates: Starts on");
    // Keep who's assigned starts on; turn it off. The start is today; pick another.
    assert!(d.keep_people);
    d.set_keep_people(false);
    d.set_start(Some("2027-01-04".into()));
    t.act(|t| t.templates.submit(&mut t.out));
    assert_eq!(
        last(&mut t),
        TemplateIntent::CopyProject {
            template_id: None,
            project_id: Some("p1".into()),
            name: "Season 1 (copy)".into(),
            starts_on: Some("2027-01-04".into()),
            keep_people: false,
        }
    );
}

#[test]
fn share_a_template_from_a_private_project_asks_first() {
    let private = template_from_row(
        &json!({"id": "pt9", "workspace_id": "w", "owner_id": "u1", "name": "Hiring",
            "shared": false, "shareable": true, "private_source": true, "summary": {"tasks": 4}}),
        Some(TemplateKind::Project),
    )
    .unwrap();
    let mut t = ui();
    templates(&mut t, vec![private]);
    t.act(|t| t.templates.toggle_menu("pt9"));
    let menu = t.templates.row_menu("pt9", &t.ctx);
    assert_eq!(
        menu.labels(),
        vec!["Edit", "Share with the workspace…", "Delete template"]
    );
    let share = menu.find("share").unwrap().pick.clone().unwrap();
    t.act(|t| share.run(t));
    assert!(sent(&mut t).is_empty(), "nothing shared before the confirm");
    assert!(t.templates.confirm_words().is_some());
    t.act(|t| t.templates.cancel_share());
    assert!(t.templates.confirm_words().is_none());
    assert!(sent(&mut t).is_empty());
    t.act(|t| t.templates.share("pt9", &t.ctx, &mut t.out));
    t.act(|t| t.templates.confirm_share(&mut t.out));
    assert_eq!(
        last(&mut t),
        TemplateIntent::Share {
            id: "pt9".into(),
            kind: TemplateKind::Project,
            shared: true
        }
    );
}

#[test]
fn the_share_confirm_says_how_many_tasks_come_from_the_private_project() {
    let t = template_from_row(
        &json!({"id": "x", "workspace_id": "w", "owner_id": "u1", "name": "Hiring",
            "summary": {"tasks": 1}}),
        Some(TemplateKind::Project),
    )
    .unwrap();
    let (title, says) = share_confirm_text(&t);
    assert_eq!(title, "Share “Hiring”?");
    assert_eq!(
        says,
        "This includes 1 task from a private project. Everyone in the workspace who uses Tasks will see them."
    );
}
