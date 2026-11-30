//! NT-50 contract: "Import tasks…" (`import-dialog.tsx`): pick a file (the app picks it; the dialog
//! asks), the preview maps the file's people to members and says what comes in, Import hands the
//! chosen plan to the app's runner, a progress strip follows it, and Done offers Undo of the whole
//! import.

use std::cell::RefCell;
use std::rc::Rc;

use moduo_tasks_core::importers::plan::Member;
use moduo_tasks_core::importers::run::{ImportContext, ImportCounts, ImportDone};
use moduo_tasks_ui::import_dialog::{ImportIntent, ImportSetup, TaskImportDialog};
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyView, AnyWindowHandle, App, Context, Entity, TestAppContext,
    Window,
};
use moduo_ui::Root;

const ASANA: &str = "Task ID,Name,Section/Column,Completed At,Assignee,Assignee Email,Projects\n\
1,Launch email,Planning,,Maya Chen,maya@example.com,Q4\n\
2,Venue,Planning,,Jan Novak,jan@acme.com,Q4\n";

struct Host {
    view: AnyView,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1000.)).h(px(700.)).child(self.view.clone())
    }
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn click(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) {
    act(cx, h, |w, cx| w.click(id, cx));
}

fn shown(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> bool {
    cx.update_window(h, move |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some_and(|s| s.visible())
    })
    .unwrap()
}

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> Option<String> {
    cx.update_window(h, move |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

fn setup() -> ImportSetup {
    let m = |id: &str, name: &str| Member {
        user_id: id.into(),
        full_name: name.into(),
        can_take_tasks: true,
    };
    ImportSetup {
        user_id: "me".into(),
        user_email: Some("sam@school.edu".into()),
        members: vec![
            m("me", "Sam Student"),
            m("maya", "Maya Chen"),
            m("alex", "Alex Kim"),
        ],
        zone: "UTC".into(),
        context: ImportContext {
            workspace_id: "w".into(),
            user_id: "me".into(),
            ..ImportContext::default()
        },
    }
}

type Log = Rc<RefCell<Vec<ImportIntent>>>;

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Entity<TaskImportDialog>, Log) {
    cx.update(moduo_ui::init);
    let log: Log = Rc::default();
    let l = log.clone();
    let slot: Rc<RefCell<Option<Entity<TaskImportDialog>>>> = Rc::default();
    let s = slot.clone();
    let window = cx.add_window(move |window, cx| {
        let dialog = cx.new(|_| {
            let mut d = TaskImportDialog::new(setup());
            d.on_intent(move |i, _, _| l.borrow_mut().push(i));
            d
        });
        *s.borrow_mut() = Some(dialog.clone());
        let host = cx.new(|_| Host {
            view: dialog.into(),
        });
        Root::new(host, window, cx)
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let dialog = slot.borrow().clone().unwrap();
    (window.into(), dialog, log)
}

#[gpui::test]
fn pick_a_file_map_it_import_undo_the_import(cx: &mut TestAppContext) {
    let (h, dialog, log) = mount(cx);
    assert!(shown(cx, h, "task-import-dialog"));

    // 1. Pick: the dialog asks the app for a file.
    click(cx, h, "import-pick");
    assert_eq!(log.borrow().last(), Some(&ImportIntent::PickFile));
    cx.update(|cx| dialog.update(cx, |d, cx| d.file_picked("q4.csv", ASANA, cx)));
    cx.run_until_parked();

    // 2. The preview: what comes in, and who each person in the file is here.
    assert_eq!(
        label(cx, h, "import-preview-line").as_deref(),
        Some("2 tasks, 1 project, 0 skipped")
    );
    assert_eq!(
        label(cx, h, "import-person-0").as_deref(),
        Some("Jan Novak · jan@acme.com · 1 task")
    );
    assert_eq!(
        label(cx, h, "import-assignee-0").as_deref(),
        Some("Unassigned")
    );
    assert_eq!(
        label(cx, h, "import-assignee-1").as_deref(),
        Some("Maya Chen")
    );
    click(cx, h, "import-assignee-0");
    click(cx, h, "import-assignee-0-alex");
    assert_eq!(
        label(cx, h, "import-assignee-0").as_deref(),
        Some("Alex Kim")
    );

    // 3. Import hands the chosen plan and the picks to the app's runner.
    assert_eq!(
        label(cx, h, "import-run").as_deref(),
        Some("Import 2 tasks")
    );
    click(cx, h, "import-run");
    let ImportIntent::Run { plan, people } = log.borrow().last().cloned().unwrap() else {
        panic!("Import runs the plan")
    };
    assert_eq!(plan.projects[0].tasks.len(), 2);
    assert_eq!(
        people.assignee_of.get("jan@acme.com"),
        Some(&Some("alex".to_string()))
    );
    assert_eq!(
        people.assignee_of.get("maya@example.com"),
        Some(&Some("maya".to_string()))
    );

    // The progress strip follows the run.
    cx.update(|cx| dialog.update(cx, |d, cx| d.set_progress(1, 2, cx)));
    assert_eq!(
        label(cx, h, "import-progress").as_deref(),
        Some("Imported 1 of 2 tasks…")
    );
    click(cx, h, "import-stop");
    assert_eq!(log.borrow().last(), Some(&ImportIntent::Stop));

    // 4. Done: what the server made, and Undo of the whole import.
    let done = ImportDone {
        import_id: "run-1".into(),
        made: ImportCounts {
            tasks_created: 2,
            ..ImportCounts::default()
        },
        ..ImportDone::default()
    };
    cx.update(|cx| dialog.update(cx, |d, cx| d.finished(Ok(done), vec!["Q4".into()], cx)));
    assert_eq!(
        label(cx, h, "import-done-0").as_deref(),
        Some("Imported 2 tasks into “Q4”.")
    );
    click(cx, h, "import-undo");
    assert_eq!(
        log.borrow().last(),
        Some(&ImportIntent::Undo {
            import_id: "run-1".into()
        })
    );
    let said = "Moved 2 tasks to Recently deleted and 1 project".to_string();
    cx.update(|cx| dialog.update(cx, |d, cx| d.undone(Some(said.clone()), cx)));
    assert_eq!(label(cx, h, "import-undone"), Some(said));
    assert!(!shown(cx, h, "import-undo"), "Undo is offered once");
}

/// The toast's Undo ran first: the Done step shows it undone and offers no second Undo.
#[gpui::test]
fn the_done_step_shows_an_undo_made_from_the_toast(cx: &mut TestAppContext) {
    let (h, dialog, log) = mount(cx);
    let done = ImportDone {
        import_id: "run-1".into(),
        ..ImportDone::default()
    };
    cx.update(|cx| dialog.update(cx, |d, cx| d.finished(Ok(done), vec![], cx)));
    assert!(shown(cx, h, "import-undo"));
    let said = "Moved 2 tasks to Recently deleted".to_string();
    cx.update(|cx| dialog.update(cx, |d, cx| d.undone(Some(said.clone()), cx)));
    assert_eq!(label(cx, h, "import-undone"), Some(said));
    assert!(!shown(cx, h, "import-undo"));
    assert!(log.borrow().is_empty(), "nothing asked of the app");
}
