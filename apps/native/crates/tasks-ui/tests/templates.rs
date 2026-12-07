//! NT-48 contract: Templates. Save a task as a template and make a task from it, edit a project
//! template (name, sections, tasks), and duplicate a project. React: `templates-view.tsx`,
//! `template-editor.tsx`, `template-dialogs.tsx`.
//!
//! The trap: the views report what the person asked for (`TemplateIntent`); the owner runs the
//! commands, so a refused write never leaves a view showing it.

use std::cell::RefCell;
use std::rc::Rc;

use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_store::templates::{template_from_row, TemplateBody, TemplateWithBody};
use moduo_tasks_ui::template_dialogs::{
    ProjectCopyDialog, SaveTemplateDialog, TaskFromTemplateDialog,
};
use moduo_tasks_ui::template_editor::TemplateEditor;
use moduo_tasks_ui::templates_view::{OnTemplateIntent, TemplateIntent, TemplatesView};
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyView, AnyWindowHandle, Context, TestAppContext, Window,
};
use serde_json::json;

type Seen = Rc<RefCell<Vec<TemplateIntent>>>;

struct Host {
    view: AnyView,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(800.)).h(px(700.)).child(self.view.clone())
    }
}

fn seen_fn() -> (Seen, OnTemplateIntent) {
    let seen: Seen = Rc::default();
    let s = seen.clone();
    (seen, Rc::new(move |i, _, _| s.borrow_mut().push(i)))
}

/// Mounts a view built with the window, handing it the intent sink.
fn mount<V: Render>(
    cx: &mut TestAppContext,
    make: impl FnOnce(OnTemplateIntent, &mut Window, &mut Context<V>) -> V + 'static,
) -> (AnyWindowHandle, Seen) {
    cx.update(moduo_ui::init);
    let (seen, sink) = seen_fn();
    let window = cx.add_window(move |w, cx| Host {
        view: cx.new(|cx| make(sink, w, cx)).into(),
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn exists(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> bool {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some()
    })
    .unwrap()
}

fn last(seen: &Seen) -> TemplateIntent {
    seen.borrow().last().cloned().expect("an intent")
}

fn task_template() -> moduo_tasks_store::templates::Template {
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

fn bucket(id: &str, name: &str) -> moduo_contracts::model::Bucket {
    moduo_contracts::task_rows::bucket_row_to_model(&json!({
        "id": id, "workspace_id": "w", "owner_id": "u1", "name": name, "is_system": false,
        "position": id, "created_at": "", "updated_at": "", "deleted_at": null,
    }))
    .unwrap()
}

#[gpui::test]
fn save_a_task_as_a_template_and_apply_it(cx: &mut TestAppContext) {
    // ⋯ → Save as template: the task's title is the name; Save template saves it.
    let (h, seen) = mount(cx, |sink, w, cx| {
        let mut d =
            SaveTemplateDialog::new(TemplateKind::Task, "t1", "Write the brief", true, w, cx);
        d.on_intent_rc(sink);
        d
    });
    assert!(exists(cx, h, "template-save-title"));
    act(cx, h, |w, cx| w.click("template-save-name", cx));
    act(cx, h, |w, cx| w.press("cmd-a", cx));
    act(cx, h, |w, cx| w.input("Brief", cx));
    act(cx, h, |w, cx| w.click("template-save", cx));
    assert_eq!(
        last(&seen),
        TemplateIntent::SaveAs {
            kind: TemplateKind::Task,
            source_id: "t1".into(),
            name: "Brief".into()
        }
    );

    // The Templates place lists it under Tasks; Use… asks to make one.
    let (h, seen) = mount(cx, |sink, _, _| {
        let mut v = TemplatesView::new(vec![task_template()], true, Some("u1".into()), true, false);
        v.on_intent_rc(sink);
        v
    });
    assert!(exists(cx, h, "templates-tasks"));
    assert!(
        !exists(cx, h, "templates-projects"),
        "no project templates, no section"
    );
    act(cx, h, |w, cx| w.click("template-tt1-use", cx));
    assert_eq!(
        last(&seen),
        TemplateIntent::Use {
            id: "tt1".into(),
            kind: TemplateKind::Task
        }
    );

    // New task from “Brief”: its title, into a project, Create.
    let (h, seen) = mount(cx, |sink, w, cx| {
        let mut d = TaskFromTemplateDialog::new(
            task_template(),
            None,
            vec![bucket("p1", "Acme")],
            "2026-11-30".into(),
            w,
            cx,
        );
        d.on_intent_rc(sink);
        d
    });
    act(cx, h, |w, cx| w.click("template-apply-project-p1", cx));
    act(cx, h, |w, cx| w.click("template-apply-create", cx));
    assert_eq!(
        last(&seen),
        TemplateIntent::ApplyTask {
            template_id: "tt1".into(),
            title: "Write the brief".into(),
            project_id: Some(Some("p1".into())),
            date: None,
        }
    );
}

#[gpui::test]
fn edit_a_project_template(cx: &mut TestAppContext) {
    let (h, seen) = mount(cx, |sink, w, cx| {
        let mut e = TemplateEditor::new(Some(project_template()), true, w, cx);
        e.on_intent_rc(sink);
        e
    });
    assert!(exists(cx, h, "template-section-0-name"));
    assert!(exists(cx, h, "template-task-0-title"));
    assert!(!exists(cx, h, "template-dirty"), "nothing changed yet");

    // Rename the template.
    act(cx, h, |w, cx| w.click("template-name", cx));
    act(cx, h, |w, cx| w.press("cmd-a", cx));
    act(cx, h, |w, cx| w.input("Launch kit", cx));
    assert!(exists(cx, h, "template-dirty"), "Not saved yet");

    // Add a section and a task.
    act(cx, h, |w, cx| w.click("template-add-section", cx));
    assert!(exists(cx, h, "template-section-1-name"));
    act(cx, h, |w, cx| w.click("template-add-task", cx));
    act(cx, h, |w, cx| w.click("template-task-1-title", cx));
    act(cx, h, |w, cx| w.input("Kickoff", cx));
    act(cx, h, |w, cx| w.press("enter", cx));

    act(cx, h, |w, cx| w.click("template-editor-save", cx));
    let TemplateIntent::Save { id, kind, patch } = last(&seen) else {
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

#[gpui::test]
fn duplicate_a_project(cx: &mut TestAppContext) {
    let (h, seen) = mount(cx, |sink, w, cx| {
        let mut d =
            ProjectCopyDialog::duplicate("p1", "Season 1", true, true, "2027-01-04".into(), w, cx);
        d.on_intent_rc(sink);
        d
    });
    assert!(exists(cx, h, "project-copy-title"));
    assert!(
        exists(cx, h, "project-copy-start"),
        "it has dates: Starts on"
    );
    // Keep who's assigned starts on; turn it off.
    act(cx, h, |w, cx| w.click("project-copy-keep-people", cx));
    act(cx, h, |w, cx| w.click("project-copy-create", cx));
    assert_eq!(
        last(&seen),
        TemplateIntent::CopyProject {
            template_id: None,
            project_id: Some("p1".into()),
            name: "Season 1 (copy)".into(),
            starts_on: Some("2027-01-04".into()),
            keep_people: false,
        }
    );
}

#[gpui::test]
fn share_a_template_from_a_private_project_asks_first(cx: &mut TestAppContext) {
    let private = template_from_row(
        &json!({"id": "pt9", "workspace_id": "w", "owner_id": "u1", "name": "Hiring",
            "shared": false, "shareable": true, "private_source": true, "summary": {"tasks": 4}}),
        Some(TemplateKind::Project),
    )
    .unwrap();
    let (h, seen) = mount(cx, move |sink, _, _| {
        let mut v = TemplatesView::new(vec![private], true, Some("u1".into()), true, false);
        v.on_intent_rc(sink);
        v
    });
    act(cx, h, |w, cx| w.click("template-pt9-more", cx));
    act(cx, h, |w, cx| w.click("template-pt9-share", cx));
    assert!(
        seen.borrow().is_empty(),
        "nothing shared before the confirm"
    );
    assert!(exists(cx, h, "template-share-confirm-title"));
    act(cx, h, |w, cx| w.click("template-share-cancel", cx));
    assert!(!exists(cx, h, "template-share-confirm-title"));
    assert!(seen.borrow().is_empty());
    act(cx, h, |w, cx| w.click("template-pt9-more", cx));
    act(cx, h, |w, cx| w.click("template-pt9-share", cx));
    act(cx, h, |w, cx| w.click("template-share-confirm", cx));
    assert_eq!(
        last(&seen),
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
    let (title, says) = moduo_tasks_ui::template_dialogs::share_confirm_text(&t);
    assert_eq!(title, "Share “Hiring”?");
    assert_eq!(
        says,
        "This includes 1 task from a private project. Everyone in the workspace who uses Tasks will see them."
    );
}
