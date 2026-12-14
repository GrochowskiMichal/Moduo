//! NV-16 contract (AC13, the menus part): the List's menus and pickers as React draws them.
//! - The row menu (`task-context-menu.tsx` :128-220, `w-48`): Rename, Mark done, Status…, Focus on
//!   this ⇧F, Add to Focus / Remove from Focus Q, | Schedule…, Set due date…, Move to project…, |
//!   Priority ›, Energy ›, | Copy link, Delete.
//! - The status picker (`task-row-cells.tsx` StatusGlyph, `w-56`): a right press on a row's glyph
//!   opens the task's statuses under the glyph, not the row menu, and moves no cursor.
//! - The date picker (`DateCell`, `DatePickerPanel`): a press on a row's date opens "Due date" with
//!   Today · Tomorrow · Next week, a month and Clear, under the cell; the cursor stays.
//! - Filter (`FilterMenu`, `w-64`): a search field "Filter…" over the dimensions, each with its
//!   icon and a chevron; a dimension opens its values.
//! - Display (`display-menu.tsx`, `w-80`): rows of a label and a control (Layout, Group by, Order
//!   by, Completed, Subtasks, Rows), "Show on rows" toggles and Reset to default.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::display::CompletedMode;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::ClickOptions;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Bounds, Context, Entity, MouseButton, Pixels,
    TestAppContext, Window,
};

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

fn utc(y: i16, m: i8, d: i8) -> String {
    date(y, m, d)
        .at(0, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
        .timestamp()
        .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string()
}

fn snapshot() -> Arc<Snapshot> {
    let mut tasks: Vec<Task> = (0..6).map(task).collect();
    // t1 is due Wed 7 Oct (late against the clock's Fri 9 Oct).
    tasks[1].due_on = Some("2026-10-07".into());
    tasks[1].due_date = Some(utc(2026, 10, 7));
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![bucket("b1", "Website")]),
        ..Snapshot::default()
    })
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

struct Host {
    list: Entity<TaskList>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1100.)).h(px(760.)).child(self.list.clone())
    }
}

type Log = Rc<RefCell<Vec<TaskEdit>>>;

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Entity<Host>, Log) {
    cx.update(moduo_ui::init);
    let snap = snapshot();
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|cx| {
            let mut l = TaskList::new(snap, clock());
            l.set_place("b1", cx);
            l
        });
        Host { list }
    });
    let host = window.root(cx).unwrap();
    let log: Log = Rc::default();
    let (h, l) = (host.clone(), log.clone());
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |list, _| {
            list.on_cursor(move |id, _, cx| {
                h.update(cx, |h, cx| h.list.update(cx, |l, cx| l.set_cursor(id, cx)));
            });
            list.on_edit(move |e, _, _| l.borrow_mut().push(e));
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), host, log)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> Option<String> {
    let id = id.to_string();
    cx.update_window(h, move |_, w, cx| {
        w.render_frame(cx);
        w.try_find(gpui::ElementId::Name(id.into()))
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

fn shown(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> bool {
    let id = id.to_string();
    cx.update_window(h, move |_, w, cx| {
        w.render_frame(cx);
        w.try_find(gpui::ElementId::Name(id.into())).is_some()
    })
    .unwrap()
}

fn bounds(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> Bounds<Pixels> {
    let id = id.to_string();
    cx.update_window(h, move |_, w, cx| {
        w.render_frame(cx);
        w.find(gpui::ElementId::Name(id.into())).bounds()
    })
    .unwrap()
}

fn right_click(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) {
    act(cx, h, move |w, cx| {
        w.click_with_options(id, ClickOptions::new().with_button(MouseButton::Right), cx)
    });
}

fn cursor(cx: &mut TestAppContext, host: &Entity<Host>) -> Option<String> {
    host.read_with(cx, |h, cx| h.list.read(cx).cursor().map(|s| s.to_string()))
}

#[gpui::test]
fn the_row_menu_holds_reacts_items_in_order(cx: &mut TestAppContext) {
    let (h, _, _) = mount(cx);
    right_click(cx, h, "task-t2");
    let expected = [
        ("row-rename", "Rename"),
        ("row-done", "Mark done"),
        ("row-status", "Status…"),
        ("row-focus-on", "Focus on this"),
        ("row-queue", "Add to Focus"),
        ("row-schedule", "Schedule…"),
        ("row-due", "Set due date…"),
        ("row-move", "Move to project…"),
        ("row-priority", "Priority"),
        ("row-energy", "Energy"),
        ("row-copy-link", "Copy link"),
        ("row-delete", "Delete"),
    ];
    let mut last_top = None;
    for (id, words) in expected {
        assert_eq!(label(cx, h, id).as_deref(), Some(words), "{id}");
        let top = bounds(cx, h, id).origin.y;
        if let Some(prev) = last_top {
            assert!(top > prev, "{id} comes after the item before it");
        }
        last_top = Some(top);
    }
    assert_eq!(
        bounds(cx, h, "task-row-menu").size.width,
        px(192.),
        "w-48 (12rem)"
    );
}

#[gpui::test]
fn status_opens_the_status_picker_on_the_pressed_row(cx: &mut TestAppContext) {
    let (h, host, log) = mount(cx);
    act(cx, h, |w, cx| w.click("task-t0", cx));
    right_click(cx, h, "task-t3");
    assert_eq!(label(cx, h, "row-status").as_deref(), Some("Status…"));
    act(cx, h, |w, cx| w.click("row-status", cx));
    assert!(
        shown(cx, h, "task-t3-picker-menu"),
        "the status picker opens on t3"
    );
    act(cx, h, |w, cx| w.click("status-in_progress", cx));
    assert!(
        matches!(log.borrow().last(), Some(TaskEdit::Status { id, .. }) if id == "t3"),
        "the pick is t3's"
    );
    assert_eq!(cursor(cx, &host).as_deref(), Some("t0"), "the cursor stays");
}

#[gpui::test]
fn a_right_press_on_the_glyph_opens_the_status_picker(cx: &mut TestAppContext) {
    let (h, host, log) = mount(cx);
    act(cx, h, |w, cx| w.click("task-t0", cx));
    right_click(cx, h, "task-t2-glyph");
    assert!(!shown(cx, h, "task-row-menu"), "not the row menu");
    assert!(shown(cx, h, "task-t2-picker-menu"), "the status picker");
    let menu = bounds(cx, h, "task-t2-picker-menu");
    let glyph = bounds(cx, h, "task-t2-glyph");
    assert_eq!(menu.size.width, px(224.), "w-56 (14rem)");
    assert!(
        menu.origin.y >= glyph.bottom() && menu.origin.y <= glyph.bottom() + px(12.),
        "under the glyph"
    );
    assert!(
        (menu.origin.x - glyph.origin.x).abs() <= px(6.),
        "aligned to the glyph's start"
    );
    assert_eq!(label(cx, h, "status-todo").as_deref(), Some("To do"));
    act(cx, h, |w, cx| w.click("status-done", cx));
    assert!(
        matches!(log.borrow().last(), Some(TaskEdit::Status { id, .. }) if id == "t2"),
        "the pick is t2's"
    );
    assert_eq!(cursor(cx, &host).as_deref(), Some("t0"), "the cursor stays");
}

#[gpui::test]
fn a_press_on_the_date_opens_the_due_date_panel(cx: &mut TestAppContext) {
    let (h, host, log) = mount(cx);
    act(cx, h, |w, cx| w.click("task-t0", cx));
    act(cx, h, |w, cx| w.click("task-t1-date", cx));
    assert_eq!(label(cx, h, "due-panel").as_deref(), Some("Due date"));
    assert_eq!(label(cx, h, "due-today").as_deref(), Some("Today"));
    assert_eq!(label(cx, h, "due-tomorrow").as_deref(), Some("Tomorrow"));
    assert_eq!(label(cx, h, "due-next-week").as_deref(), Some("Next week"));
    assert_eq!(label(cx, h, "due-clear").as_deref(), Some("Clear"));
    assert!(shown(cx, h, "due-calendar"), "a month to pick from");
    let panel = bounds(cx, h, "due-panel");
    let cell = bounds(cx, h, "task-t1-date");
    assert!(panel.origin.y >= cell.bottom(), "under the cell");
    assert!(
        (panel.right() - cell.right()).abs() <= px(12.),
        "aligned to the cell's end"
    );
    assert_eq!(cursor(cx, &host).as_deref(), Some("t0"), "the cursor stays");
    act(cx, h, |w, cx| w.click("due-tomorrow", cx));
    assert_eq!(
        log.borrow().last(),
        Some(&TaskEdit::Patch {
            id: "t1".into(),
            change: TaskChange {
                due_on: Some(Some("2026-10-10".into())),
                due_date: Some(Some(utc(2026, 10, 10))),
                ..TaskChange::default()
            }
        })
    );
}

#[gpui::test]
fn filter_lists_the_dimensions_then_their_values(cx: &mut TestAppContext) {
    let (h, host, _) = mount(cx);
    act(cx, h, |w, cx| w.click("filter-menu-trigger", cx));
    assert_eq!(
        bounds(cx, h, "filter-menu-panel").size.width,
        px(256.),
        "w-64 (16rem)"
    );
    assert!(shown(cx, h, "filter-menu-input"), "the Filter… field");
    let dims = [
        ("filter-dim-project", "Project"),
        ("filter-dim-assignee", "Assignee"),
        ("filter-dim-creator", "Creator"),
        ("filter-dim-tag", "Tag"),
        ("filter-dim-status", "Status"),
        ("filter-dim-completed", "Completed"),
        ("filter-dim-priority", "Priority"),
        ("filter-dim-energy", "Energy"),
        ("filter-dim-due", "Due date"),
        ("filter-dim-scheduled", "Scheduled"),
    ];
    let mut last_top = None;
    for (id, words) in dims {
        assert_eq!(label(cx, h, id).as_deref(), Some(words), "{id}");
        let top = bounds(cx, h, id).origin.y;
        if let Some(prev) = last_top {
            assert!(top > prev, "{id} comes after the one before it");
        }
        last_top = Some(top);
    }
    act(cx, h, |w, cx| w.click("filter-dim-priority", cx));
    assert_eq!(
        label(cx, h, "filter-priority-high").as_deref(),
        Some("High")
    );
    act(cx, h, |w, cx| w.click("filter-priority-high", cx));
    let active = host.read_with(cx, |h, cx| h.list.read(cx).filters_json());
    assert_eq!(active.len(), 1, "one condition: Priority is High");
}

#[gpui::test]
fn display_is_a_panel_of_rows(cx: &mut TestAppContext) {
    let (h, host, _) = mount(cx);
    act(cx, h, |w, cx| w.click("display-menu-trigger", cx));
    assert_eq!(
        bounds(cx, h, "display-menu-panel").size.width,
        px(320.),
        "w-80 (20rem)"
    );
    let rows = [
        ("display-row-layout", "Layout"),
        ("display-row-group", "Group by"),
        ("display-row-order", "Order by"),
        ("display-row-completed", "Completed"),
        ("display-row-subtasks", "Subtasks"),
        ("display-row-rows", "Rows"),
        ("display-row-properties", "Show on rows"),
    ];
    let mut last_top = None;
    for (id, words) in rows {
        assert_eq!(label(cx, h, id).as_deref(), Some(words), "{id}");
        let top = bounds(cx, h, id).origin.y;
        if let Some(prev) = last_top {
            assert!(top > prev, "{id} comes after the row before it");
        }
        last_top = Some(top);
    }
    assert_eq!(
        label(cx, h, "display-reset").as_deref(),
        Some("Reset to default")
    );
    act(cx, h, |w, cx| w.click("display-completed-all", cx));
    let completed = host.read_with(cx, |h, cx| h.list.read(cx).display().completed);
    assert_eq!(completed, CompletedMode::All, "a choice applies at once");
    assert!(
        shown(cx, h, "display-menu-panel"),
        "the panel stays open for the next choice"
    );
}
