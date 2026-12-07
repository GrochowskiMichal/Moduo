//! NT-46 contract: the Timeline's read keys, one case per binding (`timeline-keys.ts`,
//! keymap.md "Timeline"). Editing keys (⌥←/→, d, ⇧D, ⇧↑/↓) only emit intents here; NT-47 writes.

#![allow(dead_code, unused_imports)]

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Section, Task};
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::timeline_keys::timeline_bindings;
use moduo_tasks_ui::timeline_view::{TimelineIntent, TimelineView};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};

fn bucket(id: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: "Website".into(),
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

/// A task due on `due` ("2026-10-12"), or undated.
fn task(id: &str, position: &str, due: Option<&str>) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: format!("Task {id}"),
        position: position.into(),
        status: TaskStatus::Todo,
        due_on: due.map(str::to_string),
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

struct Host {
    view: Entity<TimelineView>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1400.)).h(px(800.)).child(self.view.clone())
    }
}

#[derive(Default)]
struct Seen {
    intents: Vec<TimelineIntent>,
}

fn mount(
    cx: &mut TestAppContext,
    tasks: Vec<Task>,
    place: &str,
) -> (AnyWindowHandle, Entity<TimelineView>, Rc<RefCell<Seen>>) {
    cx.update(moduo_ui::init);
    cx.update(|cx: &mut App| cx.bind_keys(timeline_bindings()));
    let snap = Arc::new(Snapshot {
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![bucket("p1")]),
        sections: Arc::new(vec![Section {
            id: "s1".into(),
            workspace_id: "w".into(),
            project_id: "p1".into(),
            name: "Launch".into(),
            position: 1.0,
            starts_on: None,
            ends_on: None,
            created_at: String::new(),
            updated_at: String::new(),
        }]),
        ..Snapshot::default()
    });
    let place = place.to_string();
    let window = cx.add_window(move |_, cx| {
        let view = cx.new(|cx| {
            let mut v = TimelineView::new(snap, clock());
            v.set_place(&place, cx);
            v
        });
        Host { view }
    });
    let host = window.root(cx).unwrap();
    let view = cx.update(|cx| host.read(cx).view.clone());
    let seen: Rc<RefCell<Seen>> = Rc::default();
    let s = seen.clone();
    view.update(cx, |v, _| {
        v.on_intent(move |i, _, _| s.borrow_mut().intents.push(i))
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    let v = view.clone();
    act(cx, h, move |w, cx| v.update(cx, |v, cx| v.focus(w, cx)));
    (h, view, seen)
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

fn find(
    cx: &mut TestAppContext,
    h: AnyWindowHandle,
    id: &str,
) -> Option<gpui::test::ElementSnapshot> {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
    })
    .unwrap()
}

fn tasks() -> Vec<Task> {
    vec![
        task("t0", "a", Some("2026-10-05")),
        task("t1", "b", Some("2026-10-12")),
        task("t2", "c", Some("2026-10-20")),
        task("t3", "d", None),
    ]
}

fn cursor(cx: &mut TestAppContext, v: &Entity<TimelineView>) -> Option<String> {
    cx.update(|cx| v.read(cx).cursor().map(str::to_string))
}

fn task_keys(cx: &mut TestAppContext, v: &Entity<TimelineView>) -> Vec<String> {
    cx.update(|cx| {
        v.read(cx)
            .rows()
            .iter()
            .filter(|r| r.task_id.is_some())
            .map(|r| r.key.clone())
            .collect()
    })
}

fn foldable_key(cx: &mut TestAppContext, v: &Entity<TimelineView>) -> String {
    cx.update(|cx| {
        v.read(cx)
            .rows()
            .iter()
            .find(|r| r.foldable)
            .map(|r| r.key.clone())
            .expect("a foldable row")
    })
}

fn put_cursor(cx: &mut TestAppContext, h: AnyWindowHandle, key: &str) {
    act(cx, h, |w, cx| w.click(format!("timeline-row-{key}"), cx));
}

fn intents(seen: &Rc<RefCell<Seen>>) -> Vec<TimelineIntent> {
    seen.borrow().intents.clone()
}

fn zoom_label(cx: &mut TestAppContext, h: AnyWindowHandle) -> String {
    find(cx, h, "timeline-zoom")
        .and_then(|n| n.label().map(str::to_string))
        .expect("the zoom label")
}

#[gpui::test]
fn the_cursor_starts_empty(cx: &mut TestAppContext) {
    let (_, v, _) = mount(cx, tasks(), "p1");
    assert_eq!(cursor(cx, &v), None);
}

#[gpui::test]
fn j_and_down_move_to_the_next_row(cx: &mut TestAppContext) {
    let (h, v, _) = mount(cx, tasks(), "p1");
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[0]);
    press(cx, h, "j");
    assert_eq!(cursor(cx, &v).as_deref(), Some(keys[1].as_str()));
    press(cx, h, "down");
    assert_eq!(cursor(cx, &v).as_deref(), Some(keys[2].as_str()));
}

#[gpui::test]
fn k_and_up_move_to_the_previous_row(cx: &mut TestAppContext) {
    let (h, v, _) = mount(cx, tasks(), "p1");
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[2]);
    press(cx, h, "k");
    assert_eq!(cursor(cx, &v).as_deref(), Some(keys[1].as_str()));
    press(cx, h, "up");
    assert_eq!(cursor(cx, &v).as_deref(), Some(keys[0].as_str()));
}

#[gpui::test]
fn left_folds_and_right_unfolds_a_group(cx: &mut TestAppContext) {
    let (h, v, _) = mount(cx, tasks(), "p1");
    let key = foldable_key(cx, &v);
    put_cursor(cx, h, &key);
    press(cx, h, "left");
    assert!(task_keys(cx, &v).is_empty(), "folded: its tasks are gone");
    assert!(find(cx, h, "timeline-mark-t1").is_none());
    press(cx, h, "right");
    assert_eq!(task_keys(cx, &v).len(), 3);
    assert!(find(cx, h, "timeline-mark-t1").is_some());
}

#[gpui::test]
fn enter_opens_the_task(cx: &mut TestAppContext) {
    let (h, v, seen) = mount(cx, tasks(), "p1");
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[1]);
    press(cx, h, "enter");
    assert_eq!(intents(&seen), vec![TimelineIntent::Open("t1".into())]);
}

#[gpui::test]
fn space_toggles_the_task_in_the_selection(cx: &mut TestAppContext) {
    let (h, v, _) = mount(cx, tasks(), "p1");
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[1]);
    press(cx, h, "space");
    assert_eq!(
        cx.update(|cx| v.read(cx).selected()),
        vec!["t1".to_string()]
    );
    press(cx, h, "space");
    assert!(cx.update(|cx| v.read(cx).selected()).is_empty());
}

#[gpui::test]
fn t_scrolls_today_back_into_view(cx: &mut TestAppContext) {
    let (h, v, _) = mount(cx, tasks(), "p1");
    let start = cx.update(|cx| v.read(cx).scroll_left());
    v.update(cx, |v, cx| v.set_scroll_left(start + 5000., cx));
    press(cx, h, "t");
    assert_eq!(cx.update(|cx| v.read(cx).scroll_left()), start);
}

#[gpui::test]
fn equals_zooms_in(cx: &mut TestAppContext) {
    let (h, _, _) = mount(cx, tasks(), "p1");
    assert_eq!(zoom_label(cx, h), "Month");
    press(cx, h, "=");
    assert_eq!(zoom_label(cx, h), "Week");
    press(cx, h, "=");
    assert_eq!(zoom_label(cx, h), "Week", "clamped at Week");
}

#[gpui::test]
fn minus_zooms_out(cx: &mut TestAppContext) {
    let (h, _, _) = mount(cx, tasks(), "p1");
    press(cx, h, "-");
    assert_eq!(zoom_label(cx, h), "Quarter");
    press(cx, h, "-");
    assert_eq!(zoom_label(cx, h), "Year");
}

#[gpui::test]
fn shift_bracket_toggles_the_name_column(cx: &mut TestAppContext) {
    let (h, _, _) = mount(cx, tasks(), "p1");
    assert!(find(cx, h, "timeline-names").is_some());
    press(cx, h, "shift-[");
    assert!(find(cx, h, "timeline-names").is_none());
    press(cx, h, "shift-[");
    assert!(find(cx, h, "timeline-names").is_some());
}

#[gpui::test]
fn escape_clears_the_cursor_and_the_selection(cx: &mut TestAppContext) {
    let (h, v, _) = mount(cx, tasks(), "p1");
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[0]);
    press(cx, h, "space");
    press(cx, h, "escape");
    assert_eq!(cursor(cx, &v), None);
    assert!(cx.update(|cx| v.read(cx).selected()).is_empty());
}

#[gpui::test]
fn shift_t_fits_every_dated_task_in_view(cx: &mut TestAppContext) {
    let mut ts = tasks();
    ts.push(task("t9", "e", Some("2027-01-15")));
    let (h, v, _) = mount(cx, ts, "p1");
    press(cx, h, "shift-t");
    assert_eq!(zoom_label(cx, h), "Quarter", "three months fit at Quarter");
    let track = find(cx, h, "timeline-track").unwrap().bounds();
    for id in ["t0", "t9"] {
        let m = find(cx, h, &format!("timeline-mark-{id}"))
            .unwrap()
            .bounds();
        assert!(
            m.left() >= track.left() && m.right() <= track.right(),
            "{id} in view"
        );
    }
    let _ = v;
}

#[gpui::test]
fn cmd_a_selects_every_task(cx: &mut TestAppContext) {
    let (h, v, _) = mount(cx, tasks(), "p1");
    press(cx, h, "cmd-a");
    let mut sel = cx.update(|cx| v.read(cx).selected());
    sel.sort();
    assert_eq!(sel, vec!["t0", "t1", "t2"]);
}

#[gpui::test]
fn shift_l_selects_the_late_tasks(cx: &mut TestAppContext) {
    let (h, v, _) = mount(cx, tasks(), "p1");
    press(cx, h, "shift-l");
    assert_eq!(
        cx.update(|cx| v.read(cx).selected()),
        vec!["t0".to_string()]
    );
    assert_eq!(cursor(cx, &v).as_deref(), Some("task:t0"));
}

#[gpui::test]
fn alt_left_and_right_ask_to_shift_a_day(cx: &mut TestAppContext) {
    let (h, v, seen) = mount(cx, tasks(), "p1");
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[1]);
    press(cx, h, "alt-left");
    press(cx, h, "alt-right");
    let shift = |days| TimelineIntent::Shift {
        task_ids: vec!["t1".into()],
        days,
    };
    assert_eq!(intents(&seen), vec![shift(-1), shift(1)]);
}

#[gpui::test]
fn alt_shift_left_and_right_ask_to_shift_a_week(cx: &mut TestAppContext) {
    let (h, v, seen) = mount(cx, tasks(), "p1");
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[1]);
    press(cx, h, "alt-shift-left");
    press(cx, h, "alt-shift-right");
    let shift = |days| TimelineIntent::Shift {
        task_ids: vec!["t1".into()],
        days,
    };
    assert_eq!(intents(&seen), vec![shift(-7), shift(7)]);
}

#[gpui::test]
fn d_asks_for_a_date(cx: &mut TestAppContext) {
    let (h, v, seen) = mount(cx, tasks(), "p1");
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[0]);
    press(cx, h, "d");
    assert_eq!(
        intents(&seen),
        vec![TimelineIntent::Date(vec!["t0".into()])]
    );
}

#[gpui::test]
fn shift_d_asks_to_clear_the_date(cx: &mut TestAppContext) {
    let (h, v, seen) = mount(cx, tasks(), "p1");
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[0]);
    press(cx, h, "shift-d");
    assert_eq!(
        intents(&seen),
        vec![TimelineIntent::ClearDate(vec!["t0".into()])]
    );
}

#[gpui::test]
fn shift_down_and_up_ask_to_extend(cx: &mut TestAppContext) {
    let (h, v, seen) = mount(cx, tasks(), "p1");
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[1]);
    press(cx, h, "shift-down");
    press(cx, h, "shift-up");
    assert_eq!(
        intents(&seen),
        vec![TimelineIntent::Extend(1), TimelineIntent::Extend(-1)]
    );
}

#[gpui::test]
fn editing_keys_do_nothing_without_edit_rights(cx: &mut TestAppContext) {
    let (h, v, seen) = mount(cx, tasks(), "p1");
    v.update(cx, |v, cx| v.set_can_edit(false, cx));
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[1]);
    press(cx, h, "alt-left");
    press(cx, h, "d");
    assert!(intents(&seen).is_empty());
}
