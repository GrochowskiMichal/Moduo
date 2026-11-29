//! NF-20 DateField: a typed date commits on Enter, Esc restores and closes once, Up and Down nudge
//! by a day, and the time parser reads what people type.

use std::cell::RefCell;
use std::rc::Rc;

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::civil::{date, Date};
use moduo_ui::gpui::{self, div, prelude::*, Context, Entity, TestAppContext, Window};
use moduo_ui::primitives::{parse_time, DateField, DateFieldEvent};

struct Harness {
    field: Entity<DateField>,
    _sub: gpui::Subscription,
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().p_4().child(self.field.clone())
    }
}

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Rc<RefCell<Vec<Option<Date>>>>) {
    cx.update(moduo_ui::init);
    let changes = Rc::new(RefCell::new(Vec::new()));
    let c = changes.clone();
    let window = cx.add_window(move |window, cx| {
        let field = cx.new(|cx| {
            DateField::new("df", window, cx)
                .value(Some(date(2026, 11, 28)))
                .today(date(2026, 11, 20))
        });
        let sub = cx.subscribe(&field, move |_, _, e: &DateFieldEvent, _| {
            let DateFieldEvent::Change(v) = e;
            c.borrow_mut().push(*v);
        });
        Harness { field, _sub: sub }
    });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    (window.into(), changes)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, window, cx| f(window, cx)).unwrap();
    cx.run_until_parked();
}

fn shown(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> bool {
    cx.update_window(h, move |_, window, cx| {
        window.render_frame(cx);
        window.try_find(id).is_some_and(|s| s.visible())
    })
    .unwrap()
}

fn retype(cx: &mut TestAppContext, h: AnyWindowHandle, text: &'static str) {
    act(cx, h, |w, cx| w.click("df-input", cx));
    act(cx, h, |w, cx| w.press("cmd-a", cx));
    act(cx, h, move |w, cx| w.input(text, cx));
}

#[gpui::test]
fn typing_a_date_commits_on_enter(cx: &mut TestAppContext) {
    let (h, changes) = mount(cx);
    retype(cx, h, "2026-12-03");
    assert!(changes.borrow().is_empty(), "nothing saves while typing");
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        *changes.borrow(),
        [Some(date(2026, 12, 3))],
        "Enter saves once"
    );
    retype(cx, h, "Dec 24");
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        changes.borrow().last(),
        Some(&Some(date(2026, 12, 24))),
        "a month and a day read in the current year"
    );
}

#[gpui::test]
fn esc_restores_the_value_and_closes_once(cx: &mut TestAppContext) {
    let (h, changes) = mount(cx);
    retype(cx, h, "2027-01-01");
    act(cx, h, |w, cx| w.press("escape", cx));
    assert!(changes.borrow().is_empty(), "Esc saves nothing");
    let text = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            window.find("df-input").label().map(|l| l.to_string())
        })
        .unwrap();
    assert_eq!(
        text.as_deref(),
        Some("Nov 28"),
        "the field shows the value again"
    );

    act(cx, h, |w, cx| w.click("df-pick", cx));
    assert!(shown(cx, h, "df-picker"), "the picker opens");
    act(cx, h, |w, cx| w.press("escape", cx));
    assert!(!shown(cx, h, "df-picker"), "Esc closes it");
    assert!(changes.borrow().is_empty(), "and saves nothing, once");
}

#[gpui::test]
fn up_and_down_nudge_by_a_day(cx: &mut TestAppContext) {
    let (h, changes) = mount(cx);
    act(cx, h, |w, cx| w.click("df-input", cx));
    act(cx, h, |w, cx| w.press("up", cx));
    act(cx, h, |w, cx| w.press("up", cx));
    act(cx, h, |w, cx| w.press("down", cx));
    assert_eq!(
        *changes.borrow(),
        [
            Some(date(2026, 11, 29)),
            Some(date(2026, 11, 30)),
            Some(date(2026, 11, 29))
        ],
        "each nudge moves the date a day"
    );
}

#[test]
fn time_parses_9_9_30_930_9pm() {
    assert_eq!(parse_time("9"), Some((9, 0)));
    assert_eq!(parse_time("9:30"), Some((9, 30)));
    assert_eq!(parse_time("930"), Some((9, 30)));
    assert_eq!(parse_time("1530"), Some((15, 30)));
    assert_eq!(parse_time("9pm"), Some((21, 0)));
    assert_eq!(parse_time("3:30 PM"), Some((15, 30)));
    assert_eq!(parse_time("12am"), Some((0, 0)));
    assert_eq!(parse_time("noon"), Some((12, 0)));
    assert_eq!(parse_time("midnight"), Some((0, 0)));
    assert_eq!(parse_time("25"), None);
    assert_eq!(parse_time("9:75"), None);
    assert_eq!(parse_time("13pm"), None);
}
