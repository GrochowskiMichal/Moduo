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
use moduo_tasks_ui::keys::{ClearCursor, CursorNext, CursorPrev, KEY_CONTEXT};
use moduo_tasks_ui::list::TaskList;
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
