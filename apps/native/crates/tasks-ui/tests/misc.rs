//! NT-49 contract: the small surfaces, one case each. Recently deleted restores and asks before a
//! delete for good (`recently-deleted-view.tsx`); ⏎ opens the full page from the List's cursor and
//! Esc, ⌘[, j and k work there (`task-full-page.tsx`, `registry.ts` :127-129); the view's ⋯ exports
//! what it shows as CSV (`view-export-menu.tsx`, `list-export.ts`); the welcome shows once
//! (`use-tasks-welcome.ts`, `onboarding.ts` `welcomeDecision`).
//!
//! The trap: Delete forever has no Undo, so it answers only through its alert dialog.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use jiff::Timestamp;
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::list_export::ListExportContext;
use moduo_tasks_core::onboarding::{
    marks_seen, should_show_welcome, welcome_decision, WelcomeDecision, WelcomeGate,
};
use moduo_tasks_core::trash::{TasksTrash, TrashKind, TrashedBucket, TrashedTask};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::export_menu::{ExportIntent, ViewExportMenu};
use moduo_tasks_ui::full_page::{PageIntent, TaskFullPage};
use moduo_tasks_ui::keys::*;
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::trash_view::{RecentlyDeletedView, TrashIntent};
use moduo_tasks_ui::welcome::{TasksWelcomeDialog, WelcomeIntent};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyView, AnyWindowHandle, App, Context, Entity, KeyBinding,
    TestAppContext, Window,
};
use moduo_ui::Root;

fn bucket() -> Bucket {
    Bucket {
        id: "b1".into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: "Acme rebrand".into(),
        is_system: false,
        group: None,
        position: "a".into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn task(i: usize) -> Task {
    Task {
        id: format!("t{i}"),
        workspace_id: "w".into(),
        bucket_id: "b1".into(),
        title: format!("Task number {i}"),
        position: format!("{i:010}"),
        ..Task::default()
    }
}

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

/// A window whose root hosts `view` under the modal layer (alerts and menus open there).
fn mount_view(
    cx: &mut TestAppContext,
    view: impl FnOnce(&mut Window, &mut App) -> AnyView + 'static,
) -> AnyWindowHandle {
    cx.update(moduo_ui::init);
    let window = cx.add_window(move |window, cx| {
        let v = view(window, cx);
        let host = cx.new(|_| Host { view: v });
        Root::new(host, window, cx)
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    window.into()
}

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

fn press(cx: &mut TestAppContext, h: AnyWindowHandle, key: &str) {
    act(cx, h, |w, cx| w.press(key, cx));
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

#[gpui::test]
fn restore_and_delete_for_good(cx: &mut TestAppContext) {
    let now: Timestamp = "2026-10-09T12:00:00Z".parse().unwrap();
    let trash = TasksTrash {
        buckets: vec![TrashedBucket {
            id: "mkt".into(),
            name: "Marketing".into(),
            color: Some("teal".into()),
            deleted_at: Some("2026-10-08T12:00:00Z".into()),
            batch_id: Some("b1".into()),
            moved_task_ids: vec![],
        }],
        tasks: vec![
            TrashedTask {
                id: "m1".into(),
                title: "Brief".into(),
                bucket_id: "mkt".into(),
                deleted_at: Some("2026-10-08T12:00:00Z".into()),
                batch_id: Some("b1".into()),
            },
            TrashedTask {
                id: "solo".into(),
                title: "Call Ola".into(),
                bucket_id: "inbox".into(),
                deleted_at: Some("2026-10-09T06:00:00Z".into()),
                batch_id: None,
            },
        ],
    };
    let seen: Rc<RefCell<Vec<TrashIntent>>> = Rc::default();
    let s = seen.clone();
    let h = mount_view(cx, move |_, cx| {
        cx.new(|cx| {
            let mut v = RecentlyDeletedView::new(true);
            v.set_trash(
                Some(&trash),
                |id| (id == "inbox").then(|| "Inbox".into()),
                now,
                cx,
            );
            v.on_intent(move |i, _, _| s.borrow_mut().push(i));
            v
        })
        .into()
    });
    assert_eq!(label(cx, h, "trash-solo").as_deref(), Some("Call Ola"));
    assert!(shown(cx, h, "trash-mkt"), "the project is one row");
    assert!(
        !shown(cx, h, "trash-m1"),
        "its finished task comes back with it, not on its own"
    );

    click(cx, h, "trash-restore-solo");
    assert_eq!(
        seen.borrow().last(),
        Some(&TrashIntent::Restore {
            kind: TrashKind::Task,
            id: "solo".into(),
            label: "Call Ola".into(),
        })
    );

    click(cx, h, "trash-delete-mkt");
    assert!(shown(cx, h, "trash-confirm"), "Delete forever asks first");
    assert_eq!(
        seen.borrow().len(),
        1,
        "nothing is deleted before the answer"
    );
    click(cx, h, "trash-confirm-cancel");
    assert!(!shown(cx, h, "trash-confirm"));
    assert_eq!(seen.borrow().len(), 1, "Cancel deletes nothing");

    click(cx, h, "trash-delete-mkt");
    click(cx, h, "trash-confirm-action");
    assert_eq!(
        seen.borrow().last(),
        Some(&TrashIntent::DeleteForever {
            kind: TrashKind::Bucket,
            id: "mkt".into(),
        })
    );
}

struct PageHost {
    list: Entity<TaskList>,
    page: Option<Entity<TaskFullPage>>,
    shown: Vec<String>,
}

impl Render for PageHost {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let el = div().w(px(1000.)).h(px(700.));
        match &self.page {
            Some(p) => el.child(p.clone()),
            None => el.child(self.list.clone()),
        }
    }
}

fn open_page(host: &Entity<PageHost>, id: String, w: &mut Window, cx: &mut App) {
    let order = host.read(cx).list.read(cx).order();
    let hp = host.clone();
    let page = cx.new(|_| {
        let mut p = TaskFullPage::new("List · Acme rebrand", order, id);
        p.on_intent(move |i, w, cx| {
            hp.update(cx, |h, cx| match i {
                PageIntent::Close => {
                    h.page = None;
                    let f = h.list.update(cx, |l, cx| l.focus_handle(cx));
                    f.focus(w, cx);
                    cx.notify();
                }
                PageIntent::Show(id) => h.shown.push(id),
            });
        });
        p
    });
    let f = page.update(cx, |p, cx| p.focus_handle(cx));
    host.update(cx, |h, cx| {
        h.page = Some(page);
        cx.notify();
    });
    f.focus(w, cx);
}

#[gpui::test]
fn enter_opens_the_full_page_esc_cmd_bracket_j_k_work(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    cx.update(|cx: &mut App| {
        let list = format!("{KEY_CONTEXT} && !Input");
        let page = format!("{TASK_PAGE_CONTEXT} && !Input");
        cx.bind_keys([
            KeyBinding::new("j", CursorNext, Some(&list)),
            KeyBinding::new("k", CursorPrev, Some(&list)),
            KeyBinding::new("enter", OpenTask, Some(&list)),
            KeyBinding::new("escape", ClosePage, Some(&page)),
            KeyBinding::new("cmd-[", ClosePage, Some(&page)),
            KeyBinding::new("j", PageNext, Some(&page)),
            KeyBinding::new("down", PageNext, Some(&page)),
            KeyBinding::new("k", PagePrev, Some(&page)),
            KeyBinding::new("up", PagePrev, Some(&page)),
        ]);
    });
    let snap = Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new((0..3).map(task).collect()),
        buckets: Arc::new(vec![bucket()]),
        ..Snapshot::default()
    });
    let window = cx.add_window(move |_, cx| PageHost {
        list: cx.new(|_| TaskList::new(snap, clock())),
        page: None,
        shown: Vec::new(),
    });
    let host = window.root(cx).unwrap();
    let h1 = host.clone();
    let h2 = host.clone();
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, _| {
            l.on_cursor(move |id, _, cx| {
                h1.update(cx, |h, cx| h.list.update(cx, |l, cx| l.set_cursor(id, cx)));
            });
            l.on_open(move |id, w, cx| {
                if let Some(id) = id {
                    open_page(&h2, id, w, cx);
                }
            });
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    let page_of = |cx: &mut TestAppContext| {
        host.read_with(cx, |h, cx| {
            h.page.as_ref().map(|p| p.read(cx).current().to_string())
        })
    };

    click(cx, h, "task-t1");
    press(cx, h, "enter");
    assert_eq!(
        page_of(cx).as_deref(),
        Some("t1"),
        "⏎ opens the cursor's task as a page"
    );
    assert_eq!(
        label(cx, h, "task-page-position").as_deref(),
        Some("2 of 3")
    );

    press(cx, h, "j");
    assert_eq!(
        page_of(cx).as_deref(),
        Some("t2"),
        "j goes to the next task"
    );
    press(cx, h, "j");
    assert_eq!(page_of(cx).as_deref(), Some("t2"), "and stops at the last");
    press(cx, h, "k");
    press(cx, h, "up");
    assert_eq!(page_of(cx).as_deref(), Some("t0"), "k and ↑ go back");
    assert_eq!(
        host.read_with(cx, |h, _| h.shown.clone()),
        vec!["t2", "t1", "t0"]
    );

    press(cx, h, "escape");
    assert_eq!(page_of(cx), None, "Esc closes it");

    press(cx, h, "enter");
    assert!(page_of(cx).is_some(), "⏎ opens it again from the list");
    press(cx, h, "cmd-[");
    assert_eq!(page_of(cx), None, "⌘[ closes it");
}

#[gpui::test]
fn export_writes_the_visible_list_as_csv(cx: &mut TestAppContext) {
    let parent = Task {
        title: "Send the quote".into(),
        assignee_id: Some("u1".into()),
        due_on: Some("2026-10-16".into()),
        created_at: "2026-10-01T09:00:00Z".into(),
        ..task(1)
    };
    let child = Task {
        title: "Draft numbers".into(),
        parent_id: Some("t1".into()),
        status_category: Some(TaskStatusCategory::Done),
        completed_at: Some("2026-10-02T09:00:00Z".into()),
        created_at: "2026-10-01T09:00:00Z".into(),
        ..task(2)
    };
    // The view's order lists the subtask first: the export puts it under its parent.
    let visible = vec![child, parent];
    let seen: Rc<RefCell<Vec<ExportIntent>>> = Rc::default();
    let s = seen.clone();
    let h = mount_view(cx, move |_, cx| {
        cx.new(|_| {
            let mut m = ViewExportMenu::new(
                "Acme rebrand",
                Rc::new(move |_| visible.clone()),
                Rc::new(|_| ListExportContext {
                    project_name: Box::new(|_| "Acme rebrand".into()),
                    assignee_name: Box::new(|id| id.map(|_| "Anna".into())),
                    status_name: None,
                    handle_of: None,
                    tz: TimeZone::UTC,
                }),
            );
            m.on_intent(move |i, _, _| s.borrow_mut().push(i));
            m
        })
        .into()
    });
    click(cx, h, "view-export-btn");
    assert!(shown(cx, h, "view-export-csv"));
    click(cx, h, "view-export-csv");
    let csv = "ID,Title,Status,Project,Parent,Assignee,Due,Priority,Estimate,Tracked hours,Created,Completed\r\n\
               t1,Send the quote,To do,Acme rebrand,,Anna,2026-10-16,,,,2026-10-01,\r\n\
               t2,Draft numbers,Done,Acme rebrand,Send the quote,,,,,,2026-10-01,2026-10-02\r\n";
    assert_eq!(
        seen.borrow().as_slice(),
        &[ExportIntent::Csv {
            file_name: "acme-rebrand.csv".into(),
            csv: csv.into(),
        }]
    );
}

#[gpui::test]
fn the_welcome_shows_once(cx: &mut TestAppContext) {
    let fresh = WelcomeGate {
        prefs_ready: true,
        tasks_ready: true,
        welcome_seen: false,
        has_own_tasks: false,
    };
    assert!(should_show_welcome(fresh));
    assert!(marks_seen(welcome_decision(fresh)), "shown means seen");
    let seen_gate = WelcomeGate {
        welcome_seen: true,
        ..fresh
    };
    assert_eq!(
        welcome_decision(seen_gate),
        WelcomeDecision::None,
        "never again by itself"
    );
    assert_eq!(
        welcome_decision(WelcomeGate {
            has_own_tasks: true,
            ..fresh
        }),
        WelcomeDecision::SkipExperienced
    );
    assert_eq!(
        welcome_decision(WelcomeGate {
            prefs_ready: false,
            ..fresh
        }),
        WelcomeDecision::Wait
    );

    let seen: Rc<RefCell<Vec<WelcomeIntent>>> = Rc::default();
    let s = seen.clone();
    let h = mount_view(cx, move |_, cx| {
        cx.new(|_| {
            let mut d = TasksWelcomeDialog::new(false);
            d.on_intent(move |i, _, _| s.borrow_mut().push(i));
            d
        })
        .into()
    });
    assert!(shown(cx, h, "tasks-welcome"));
    assert!(
        shown(cx, h, "welcome-role-developer"),
        "the role question comes first"
    );
    click(cx, h, "welcome-skip");
    assert_eq!(seen.borrow().as_slice(), &[WelcomeIntent::ChooseRole(None)]);
    click(cx, h, "welcome-learn");
    assert_eq!(
        label(cx, h, "welcome-progress").as_deref(),
        Some("Step 1 of 3")
    );
    click(cx, h, "welcome-next");
    click(cx, h, "welcome-next");
    click(cx, h, "welcome-next");
    assert_eq!(
        seen.borrow().last(),
        Some(&WelcomeIntent::Close),
        "Done closes it"
    );
}
