//! NT-15 contract: the List's movement keys (AC8, its part). The React sources are
//! `apps/app/src/features/tasks/ui/list-keys.ts` (`listKeyAction`: ↓ j next, ↑ k prev, Esc;
//! `isRowControl` and portaled surfaces ignored), its handler in `task-list-view.tsx` :1264 (the
//! cursor moves :1069 and the row scrolls into view) and `row-keys.ts`. The brief's two cases:
//! "down, j, up, k move; the list scrolls to the cursor" and "a key from a field or a menu is
//! ignored". `list-keys.test.ts` cases for keys that change data belong to NT-17 on.
//!
//! The traps: the cursor has one owner (`PlanState`, here in the host): the list reports a
//! gesture and draws what the owner hands back, never a copy of its own. The keys are bound in
//! the `Tasks` scope minus text fields, as the app's registry binds them; a menu or a field the
//! list hosts keeps its own keys.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_core::plan_state::PlanState;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::keys::{
    ClearCursor, CursorNext, CursorPrev, DeleteTask, EditTitle, ToggleDone, KEY_CONTEXT,
};
use moduo_tasks_ui::list::{ListIntent, TaskList};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, KeyBinding, TestAppContext,
    Window,
};
use moduo_ui::primitives::{Button, DropdownMenu, MenuItem, MenuModel, TextField};

fn bucket(id: &str, name: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: name.into(),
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

fn snapshot(tasks: Vec<Task>) -> Snapshot {
    Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![bucket("b1", "Acme rebrand")]),
        ..Snapshot::default()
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

/// The owner of the cursor: the frame's `PlanState`.
struct Host {
    plan: PlanState,
    list: Entity<TaskList>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1000.)).h(px(700.)).child(self.list.clone())
    }
}

/// A field and a menu the list hosts (an inline edit, a row's menu).
struct Surfaces {
    field: Entity<TextField>,
}

impl Render for Surfaces {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .gap_4()
            .child(div().w_64().child(self.field.clone()))
            .child(DropdownMenu::new(
                "row-menu",
                Button::new("row-menu-btn", "More"),
                |_, _| {
                    MenuModel::new(vec![
                        MenuItem::action("rename", "Rename"),
                        MenuItem::action("dup", "Duplicate"),
                    ])
                },
            ))
    }
}

fn bind(cx: &mut App) {
    let p = format!("{KEY_CONTEXT} && !Input");
    cx.bind_keys([
        KeyBinding::new("down", CursorNext, Some(&p)),
        KeyBinding::new("j", CursorNext, Some(&p)),
        KeyBinding::new("up", CursorPrev, Some(&p)),
        KeyBinding::new("k", CursorPrev, Some(&p)),
        KeyBinding::new("escape", ClearCursor, Some(&p)),
        KeyBinding::new("space", ToggleDone, Some(&p)),
        KeyBinding::new("x", ToggleDone, Some(&p)),
        KeyBinding::new("e", EditTitle, Some(&p)),
        KeyBinding::new("cmd-backspace", DeleteTask, Some(&p)),
        KeyBinding::new("cmd-delete", DeleteTask, Some(&p)),
        KeyBinding::new("shift-s", moduo_tasks_ui::keys::OpenStatus, Some(&p)),
        KeyBinding::new("b", moduo_tasks_ui::keys::OpenProject, Some(&p)),
    ]);
}

fn mount(cx: &mut TestAppContext, n: usize) -> (AnyWindowHandle, Entity<Host>) {
    cx.update(moduo_ui::init);
    cx.update(bind);
    let snap = Arc::new(snapshot((0..n).map(task).collect()));
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|_| TaskList::new(snap, clock()));
        Host {
            plan: PlanState::open("w", None, None, false),
            list,
        }
    });
    let host = window.root(cx).unwrap();
    let h = host.clone();
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, _| {
            l.on_cursor(move |id, _, cx| {
                h.update(cx, |h, cx| {
                    h.plan.set_cursor(id.clone());
                    h.list.update(cx, |l, cx| l.set_cursor(id, cx));
                });
            })
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), host)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn press(cx: &mut TestAppContext, h: AnyWindowHandle, key: &str) {
    act(cx, h, |w, cx| w.press(key, cx));
}

fn cursor(cx: &mut TestAppContext, host: &Entity<Host>) -> Option<String> {
    host.read_with(cx, |h, _| h.plan.cursor().map(str::to_string))
}

#[gpui::test]
fn down_j_up_k_move_the_list_scrolls_to_the_cursor(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, 200);
    act(cx, h, |w, cx| w.click("task-t0", cx));
    assert_eq!(
        cursor(cx, &host).as_deref(),
        Some("t0"),
        "a click puts the cursor there"
    );
    press(cx, h, "down");
    assert_eq!(cursor(cx, &host).as_deref(), Some("t1"));
    press(cx, h, "j");
    assert_eq!(cursor(cx, &host).as_deref(), Some("t2"));
    press(cx, h, "up");
    assert_eq!(cursor(cx, &host).as_deref(), Some("t1"));
    press(cx, h, "k");
    assert_eq!(cursor(cx, &host).as_deref(), Some("t0"));
    press(cx, h, "k");
    assert_eq!(
        cursor(cx, &host).as_deref(),
        Some("t0"),
        "the top row stays"
    );

    for _ in 0..90 {
        press(cx, h, "j");
    }
    assert_eq!(cursor(cx, &host).as_deref(), Some("t90"));
    act(cx, h, |_, _| {});
    cx.update_window(h, |_, w, _| {
        let row = w.try_find("task-t90").expect("the cursor's row is built");
        assert!(row.visible(), "the cursor's row is in view");
        assert_eq!(row.selected(), Some(true), "and drawn selected");
        assert!(w.try_find("task-t0").is_none(), "the top scrolled away");
    })
    .unwrap();

    press(cx, h, "escape");
    assert_eq!(cursor(cx, &host), None, "Esc clears the cursor");
}

#[gpui::test]
fn a_key_from_a_field_or_a_menu_is_ignored(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, 20);
    let surfaces = cx.update(|cx| {
        let list = host.read(cx).list.clone();
        let window = h;
        let field = cx
            .update_window(window, |_, w, cx| {
                cx.new(|cx| TextField::single_line("field", w, cx))
            })
            .unwrap();
        let s = cx.new(|_| Surfaces { field });
        list.update(cx, |l, cx| l.set_accessory(Some(s.clone().into()), cx));
        s
    });
    act(cx, h, |w, cx| w.click("task-t3", cx));
    assert_eq!(cursor(cx, &host).as_deref(), Some("t3"));

    act(cx, h, |w, cx| w.click("field", cx));
    for key in ["down", "j", "up", "k", "escape"] {
        press(cx, h, key);
    }
    assert_eq!(
        cursor(cx, &host).as_deref(),
        Some("t3"),
        "typing in a field moves nothing"
    );
    // The harness's `press` sends the keystroke without its text: type the letters as the
    // platform would, which lands in the field only while it still has focus.
    act(cx, h, |w, cx| w.input("jk", cx));
    let typed = cx.update(|cx| surfaces.read(cx).field.read(cx).value(cx).to_string());
    assert!(
        typed.contains('j') && typed.contains('k'),
        "the field took the letters: {typed:?}"
    );

    act(cx, h, |w, cx| w.click("row-menu-btn", cx));
    for key in ["down", "up", "j", "escape"] {
        press(cx, h, key);
    }
    assert_eq!(
        cursor(cx, &host).as_deref(),
        Some("t3"),
        "a menu's keys stay the menu's"
    );
}

// ---- NT-17: keys that change data (AC8, AC17 its part). The host stands in for the commands:
// it records each intent and applies it to its snapshot, as the store's overlay would.

use moduo_contracts::vocab::TaskStatus;
use std::cell::RefCell;
use std::rc::Rc;

type Log = Rc<RefCell<Vec<ListIntent>>>;

fn wire_intents(cx: &mut TestAppContext, host: &Entity<Host>) -> (Log, Rc<RefCell<Vec<Task>>>) {
    let log: Log = Rc::default();
    let tasks: Rc<RefCell<Vec<Task>>> = Rc::new(RefCell::new((0..20).map(task).collect()));
    let (l, t, h) = (log.clone(), tasks.clone(), host.clone());
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |list, _| {
            list.on_intent(move |intent, _, cx| {
                l.borrow_mut().push(intent.clone());
                {
                    let mut ts = t.borrow_mut();
                    match &intent {
                        ListIntent::ToggleDone(id) => {
                            if let Some(x) = ts.iter_mut().find(|x| &x.id == id) {
                                x.status = if x.status == TaskStatus::Done {
                                    TaskStatus::Todo
                                } else {
                                    TaskStatus::Done
                                };
                            }
                        }
                        ListIntent::Rename { id, title } => {
                            if let Some(x) = ts.iter_mut().find(|x| &x.id == id) {
                                x.title = title.clone();
                            }
                        }
                        ListIntent::Delete(id) => ts.retain(|x| &x.id != id),
                    }
                }
                let snap = Arc::new(snapshot(t.borrow().clone()));
                h.update(cx, |h, cx| {
                    h.list.update(cx, |l, cx| l.set_snapshot(snap, cx))
                });
            });
        });
    });
    (log, tasks)
}

fn status_of(tasks: &Rc<RefCell<Vec<Task>>>, id: &str) -> TaskStatus {
    tasks.borrow().iter().find(|t| t.id == id).unwrap().status
}

#[gpui::test]
fn space_and_x_toggle_done(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, 20);
    let (log, tasks) = wire_intents(cx, &host);
    act(cx, h, |w, cx| w.click("task-t2", cx));
    press(cx, h, "space");
    assert_eq!(status_of(&tasks, "t2"), TaskStatus::Done, "Space completes");
    press(cx, h, "x");
    assert_eq!(status_of(&tasks, "t2"), TaskStatus::Todo, "x reopens");
    assert_eq!(
        *log.borrow(),
        vec![
            ListIntent::ToggleDone("t2".into()),
            ListIntent::ToggleDone("t2".into())
        ]
    );
    press(cx, h, "escape");
    press(cx, h, "space");
    assert_eq!(log.borrow().len(), 2, "no cursor, no write");
}

#[gpui::test]
fn e_edits_in_place_enter_saves_esc_restores(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, 20);
    let (log, tasks) = wire_intents(cx, &host);
    act(cx, h, |w, cx| w.click("task-t4", cx));
    press(cx, h, "e");
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        assert!(
            w.find("task-t4-editor").focused() == Some(true),
            "the title field takes focus"
        );
    })
    .unwrap();
    act(cx, h, |w, cx| w.input(" renamed", cx));
    press(cx, h, "enter");
    assert_eq!(
        tasks.borrow().iter().find(|t| t.id == "t4").unwrap().title,
        "Task number 4 renamed",
        "Enter saves"
    );
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        assert!(w.try_find("task-t4-editor").is_none(), "the field closes");
    })
    .unwrap();

    press(cx, h, "e");
    act(cx, h, |w, cx| w.input(" again", cx));
    press(cx, h, "escape");
    assert_eq!(log.borrow().len(), 1, "Esc writes nothing");
    assert_eq!(
        tasks.borrow().iter().find(|t| t.id == "t4").unwrap().title,
        "Task number 4 renamed",
        "Esc restores the title"
    );
    assert_eq!(
        cursor(cx, &host).as_deref(),
        Some("t4"),
        "Esc in the field keeps the cursor"
    );
    press(cx, h, "j");
    assert_eq!(
        cursor(cx, &host).as_deref(),
        Some("t5"),
        "the list has its keys back"
    );
}

#[gpui::test]
fn cmd_backspace_deletes_and_undo_restores(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, 20);
    let (log, tasks) = wire_intents(cx, &host);
    act(cx, h, |w, cx| w.click("task-t6", cx));
    press(cx, h, "cmd-backspace");
    assert_eq!(*log.borrow(), vec![ListIntent::Delete("t6".into())]);
    assert!(tasks.borrow().iter().all(|t| t.id != "t6"), "the row goes");
    // Undo is the command's toast (NT-12): the host puts the task back and the row returns.
    tasks.borrow_mut().insert(6, task(6));
    let snap = Arc::new(snapshot(tasks.borrow().clone()));
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, cx| l.set_snapshot(snap, cx));
    });
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        assert!(w.try_find("task-t6").is_some(), "Undo brings the row back");
    })
    .unwrap();
    press(cx, h, "cmd-delete");
    assert_eq!(log.borrow().len(), 2, "⌘⌦ deletes too");
}

#[gpui::test]
fn a_row_button_keeps_its_own_space_and_enter(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, 20);
    let (log, _) = wire_intents(cx, &host);
    act(cx, h, |w, cx| w.click("task-t1", cx));
    // A control inside the list (a row's menu trigger, here the hosted menu) has focus.
    let s = cx.update(|cx| {
        let field = cx
            .update_window(h, |_, w, cx| {
                cx.new(|cx| TextField::single_line("field", w, cx))
            })
            .unwrap();
        cx.new(|_| Surfaces { field })
    });
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, cx| l.set_accessory(Some(s.into()), cx));
    });
    act(cx, h, |w, cx| w.click("row-menu-btn", cx));
    press(cx, h, "escape");
    press(cx, h, "space");
    press(cx, h, "enter");
    press(cx, h, "x");
    assert!(
        log.borrow().is_empty(),
        "the control's keys never write: {:?}",
        log.borrow()
    );
}

#[gpui::test]
fn without_edit_rights_the_keys_write_nothing(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, 20);
    let (log, _) = wire_intents(cx, &host);
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, cx| l.set_can_edit(false, cx));
    });
    act(cx, h, |w, cx| w.click("task-t1", cx));
    for k in ["space", "x", "e", "cmd-backspace"] {
        press(cx, h, k);
    }
    assert!(log.borrow().is_empty());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        assert!(w.try_find("task-t1-editor").is_none());
    })
    .unwrap();
}

// ---- NT-17 review: blur ends the edit; a double press edits; Won't do offers Reopen.

#[gpui::test]
fn clicking_another_row_ends_the_edit(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, 20);
    let (log, _) = wire_intents(cx, &host);
    act(cx, h, |w, cx| w.click("task-t4", cx));
    press(cx, h, "e");
    act(cx, h, |w, cx| w.click("task-t8", cx));
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        assert!(
            w.try_find("task-t4-editor").is_none(),
            "no editor left open"
        );
    })
    .unwrap();
    assert!(log.borrow().is_empty(), "an unchanged title writes nothing");
    press(cx, h, "e");
    act(cx, h, |w, cx| w.input("  ", cx));
    press(cx, h, "enter");
    assert!(
        log.borrow().is_empty(),
        "trailing spaces only: unchanged after trim"
    );
    press(cx, h, "j");
    assert_eq!(
        cursor(cx, &host).as_deref(),
        Some("t9"),
        "Enter hands the keys back"
    );
}

#[gpui::test]
fn a_double_press_edits_the_title(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, 20);
    act(cx, h, |w, cx| w.double_click("task-t3", cx));
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        assert!(w.find("task-t3-editor").focused() == Some(true));
    })
    .unwrap();
}

// ---- NT-21: ⇧S opens the status menu, b the project picker, on the cursor row (AC8).

#[gpui::test]
fn shift_s_and_b_open_their_pickers_on_the_cursor_row(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, 20);
    let log: Rc<RefCell<Vec<moduo_tasks_ui::edit::TaskEdit>>> = Rc::default();
    let l = log.clone();
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |list, _| {
            list.on_edit(move |e, _, _| l.borrow_mut().push(e))
        });
    });
    act(cx, h, |w, cx| w.click("task-t3", cx));
    press(cx, h, "shift-s");
    act(cx, h, |w, cx| w.click("status-done", cx));
    assert_eq!(
        *log.borrow(),
        vec![moduo_tasks_ui::edit::TaskEdit::Status {
            id: "t3".into(),
            target: moduo_tasks_core::statuses::StatusTarget::Category(
                moduo_contracts::vocab::TaskStatusCategory::Done
            ),
        }]
    );
    press(cx, h, "b");
    act(cx, h, |w, cx| w.click("project-b1", cx));
    assert_eq!(
        log.borrow().last(),
        Some(&moduo_tasks_ui::edit::TaskEdit::Patch {
            id: "t3".into(),
            change: moduo_tasks_core::change::TaskChange {
                bucket_id: Some("b1".into()),
                ..Default::default()
            },
        })
    );
}
