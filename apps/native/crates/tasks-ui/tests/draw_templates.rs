//! Templates drawn, headless (old GPUI `tests/templates.rs`): the list's sections and rows, the
//! row's ⋯ actions and the share confirm, the editor's fields, and the three dialogs with their
//! titles and buttons. Presses go through the real handlers, so the intents are the host's.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_store::templates::{template_from_row, Template, TemplateBody, TemplateWithBody};
use moduo_tasks_ui::intent::{TasksIntent, TemplateIntent};
use moduo_tasks_ui::templates::{template_dialog_view, templates_view, TemplateAsk};
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{Reply, TasksHost, TasksUi, UiRequest};
use moduo_ui::primitives::{root, Overlays};
use moduo_ui::rune::runtime::ElementInfo;
use moduo_ui::rune::{Cx, El, Env, Runtime};
use serde_json::json;

struct Host {
    t: TasksUi,
    ran: Vec<TasksIntent>,
}

impl TasksHost for Host {
    fn tasks(&mut self) -> &mut TasksUi {
        &mut self.t
    }
    fn run(&mut self, intents: Vec<TasksIntent>) {
        self.ran.extend(intents);
    }
}

fn view(s: &Host, cx: &mut Cx<Host>) -> El {
    let mut ov = Overlays::new(cx);
    let body = templates_view::<Host>(&s.t, &mut ov);
    template_dialog_view::<Host>(&s.t, &mut ov);
    root(body, ov)
}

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

fn task_template() -> Template {
    template_from_row(
        &json!({"id": "tt1", "workspace_id": "w", "owner_id": "u1", "name": "Brief",
            "shared": false, "shareable": true,
            "summary": {"tasks": 3, "top": 1, "dated": false, "title": "Write the brief"}}),
        Some(TemplateKind::Task),
    )
    .unwrap()
}

fn private_template() -> Template {
    template_from_row(
        &json!({"id": "pt9", "workspace_id": "w", "owner_id": "u1", "name": "Hiring",
            "shared": false, "shareable": true, "private_source": true, "summary": {"tasks": 4}}),
        Some(TemplateKind::Project),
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

fn mount(t: TasksUi) -> Runtime<Host> {
    let mut rt = Runtime::new(
        Host { t, ran: vec![] },
        view,
        (1280.0, 800.0),
        Env::new(true, 2.0),
    );
    settle(&mut rt);
    rt
}

fn settle(rt: &mut Runtime<Host>) {
    for _ in 0..30 {
        rt.frame(1.0 / 60.0);
    }
}

fn live(rt: &Runtime<Host>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

fn exists(rt: &Runtime<Host>, key: &str) -> bool {
    live(rt, key).is_some()
}

fn click(rt: &mut Runtime<Host>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no {key} to click"));
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y);
    settle(rt);
}

/// Types into the field keyed `key` (focused by a click).
fn type_in(rt: &mut Runtime<Host>, key: &str, text: &str) {
    click(rt, key);
    rt.paste(text);
    settle(rt);
}

fn templates_sent(rt: &mut Runtime<Host>) -> Vec<TemplateIntent> {
    std::mem::take(&mut rt.state.ran)
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Template(i) => Some(i),
            _ => None,
        })
        .collect()
}

#[test]
fn the_list_draws_its_sections_and_rows() {
    let mut t = ui();
    t.reply(Reply::Templates(vec![task_template(), private_template()]));
    let mut rt = mount(t);
    assert!(exists(&rt, "templates-title"));
    assert!(exists(&rt, "templates-new-project"));
    assert!(exists(&rt, "templates-projects"));
    assert!(exists(&rt, "templates-tasks"));
    let row = live(&rt, "template-tt1").expect("the row");
    assert_eq!(row.role, "button");
    assert_eq!(row.label.as_deref(), Some("Brief"));
    assert!(exists(&rt, "template-tt1-use"));
    assert!(exists(&rt, "template-tt1-more"));

    // Pressing a row opens it (its body is read for the editor).
    click(&mut rt, "template-tt1");
    assert_eq!(
        templates_sent(&mut rt),
        vec![TemplateIntent::Open {
            id: "tt1".into(),
            kind: TemplateKind::Task
        }]
    );
}

#[test]
fn an_empty_list_says_so() {
    let mut t = ui();
    t.reply(Reply::Templates(vec![]));
    let rt = mount(t);
    assert!(exists(&rt, "templates-empty"));
    assert!(!exists(&rt, "templates-tasks"));
}

#[test]
fn the_rows_actions_and_the_share_confirm() {
    let mut t = ui();
    t.reply(Reply::Templates(vec![private_template()]));
    let mut rt = mount(t);
    assert!(!exists(&rt, "template-pt9-share"), "closed until ⋯");
    click(&mut rt, "template-pt9-more");
    assert!(exists(&rt, "template-pt9-open"));
    assert!(exists(&rt, "template-pt9-share"));
    assert!(exists(&rt, "template-pt9-delete"));
    click(&mut rt, "template-pt9-share");
    assert!(!exists(&rt, "template-pt9-share"), "the actions close");
    let title = live(&rt, "template-share-confirm-title").expect("the confirm");
    assert_eq!(title.label.as_deref(), Some("Share “Hiring”?"));
    assert!(
        templates_sent(&mut rt).is_empty(),
        "nothing before the confirm"
    );
    click(&mut rt, "template-share-cancel");
    assert!(!exists(&rt, "template-share-confirm-title"));

    click(&mut rt, "template-pt9-more");
    click(&mut rt, "template-pt9-share");
    click(&mut rt, "template-share-confirm");
    assert_eq!(
        templates_sent(&mut rt),
        vec![TemplateIntent::Share {
            id: "pt9".into(),
            kind: TemplateKind::Project,
            shared: true
        }]
    );
}

#[test]
fn the_editor_draws_its_fields_and_saves() {
    let mut t = ui();
    t.reply(Reply::TemplateBody(project_template()));
    let mut rt = mount(t);
    let editor = live(&rt, "template-editor").expect("the editor");
    assert_eq!(editor.label.as_deref(), Some("Template"));
    assert!(exists(&rt, "template-name"));
    assert!(exists(&rt, "template-section-0-name"));
    assert!(exists(&rt, "template-task-0-title"));
    assert!(!exists(&rt, "template-dirty"), "nothing changed yet");

    click(&mut rt, "template-add-section");
    assert!(exists(&rt, "template-section-1-name"));
    assert!(exists(&rt, "template-dirty"), "Not saved yet");
    click(&mut rt, "template-add-task");
    assert!(exists(&rt, "template-task-1-title"));
    assert!(exists(&rt, "template-task-1-remove"));
    type_in(&mut rt, "template-task-1-title", "Kickoff");

    click(&mut rt, "template-editor-save");
    let sent = templates_sent(&mut rt);
    let Some(TemplateIntent::Save { patch, .. }) = sent.last() else {
        panic!("a save: {sent:?}");
    };
    let titles: Vec<String> = patch
        .body
        .as_ref()
        .expect("the body changed")
        .tasks()
        .into_iter()
        .map(|t| t.title)
        .collect();
    assert_eq!(titles, vec!["Book the venue".to_string(), "Kickoff".into()]);

    click(&mut rt, "template-editor-back");
    assert!(!exists(&rt, "template-editor"));
}

#[test]
fn save_as_template_opens_with_its_title_and_buttons() {
    let mut t = ui();
    t.act(|t| {
        t.out
            .request(UiRequest::OpenTemplateDialog(TemplateAsk::SaveAs {
                kind: TemplateKind::Task,
                source_id: "t1".into(),
                name: "Write the brief".into(),
            }))
    });
    let mut rt = mount(t);
    let d = live(&rt, "template-save-dialog").expect("the dialog");
    assert_eq!(d.role, "dialog");
    assert_eq!(d.label.as_deref(), Some("Save as template"));
    assert!(exists(&rt, "template-save-name"));
    assert!(exists(&rt, "template-save-cancel"));
    click(&mut rt, "template-save");
    assert_eq!(
        templates_sent(&mut rt),
        vec![TemplateIntent::SaveAs {
            kind: TemplateKind::Task,
            source_id: "t1".into(),
            name: "Write the brief".into()
        }]
    );
    assert!(!exists(&rt, "template-save-dialog"), "it closes once sent");
}

#[test]
fn use_opens_new_task_from_the_template() {
    let mut t = ui();
    t.reply(Reply::Templates(vec![task_template()]));
    let mut rt = mount(t);
    click(&mut rt, "template-tt1-use");
    let d = live(&rt, "template-apply-dialog").expect("the dialog");
    assert_eq!(d.label.as_deref(), Some("New task from “Brief”"));
    assert!(exists(&rt, "template-apply-title"));
    assert!(exists(&rt, "template-apply-project-inbox"));
    assert!(!exists(&rt, "template-apply-date"), "no dates, no date");
    click(&mut rt, "template-apply-project-p1");
    click(&mut rt, "template-apply-create");
    assert_eq!(
        templates_sent(&mut rt),
        vec![TemplateIntent::ApplyTask {
            template_id: "tt1".into(),
            title: "Write the brief".into(),
            project_id: Some(Some("p1".into())),
            date: None,
        }]
    );
}

#[test]
fn duplicate_a_project_draws_starts_on_and_people() {
    let mut t = ui();
    t.act(|t| {
        t.out
            .request(UiRequest::OpenTemplateDialog(TemplateAsk::Duplicate {
                project_id: "p1".into(),
            }))
    });
    let mut rt = mount(t);
    let d = live(&rt, "project-copy-dialog").expect("the dialog");
    assert_eq!(d.label.as_deref(), Some("Duplicate “Season 1”"));
    assert!(exists(&rt, "project-copy-name"));
    assert!(exists(&rt, "project-copy-start-input") || exists(&rt, "project-copy-start"));
    click(&mut rt, "project-copy-keep-people");
    click(&mut rt, "project-copy-create");
    assert_eq!(
        templates_sent(&mut rt),
        vec![TemplateIntent::CopyProject {
            template_id: None,
            project_id: Some("p1".into()),
            name: "Season 1 (copy)".into(),
            starts_on: Some("2026-11-30".into()),
            keep_people: false,
        }]
    );
}
