//! NF-21 FilterBar: a field, a value and an operator picked from keyboard-complete menus; a chip
//! removes its condition and focus goes to "+ Filter".

use std::cell::RefCell;
use std::rc::Rc;

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::gpui::{self, div, prelude::*, Context, TestAppContext, Window};
use moduo_ui::primitives::filter::{
    FilterCondition, FilterDimension, FilterOperator, FilterOption,
};
use moduo_ui::primitives::{FilterBar, FilterButton};

type State = Rc<RefCell<Vec<FilterCondition>>>;

fn dims() -> Vec<FilterDimension> {
    vec![
        FilterDimension::new("assignee", "Assignee").options(vec![
            FilterOption::new("me", "Alex Rivera (you)").chip_label("You"),
            FilterOption::new("ola", "Ola"),
        ]),
        FilterDimension::new("tag", "Tag").options(vec![
            FilterOption::new("ui", "UI"),
            FilterOption::new("fix", "fix"),
        ]),
    ]
}

struct Harness {
    state: State,
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let value = self.state.borrow().clone();
        let (a, b) = (self.state.clone(), self.state.clone());
        div()
            .flex()
            .flex_col()
            .gap_2()
            .child(FilterButton::new(
                "fb-add",
                dims(),
                value.clone(),
                move |next, window, _| {
                    *a.borrow_mut() = next;
                    window.refresh();
                },
            ))
            .child(
                FilterBar::new("fb", dims(), value, move |next, window, _| {
                    *b.borrow_mut() = next;
                    window.refresh();
                })
                .counts(23, 76)
                .focus_after_remove("fb-add"),
            )
    }
}

fn mount(cx: &mut TestAppContext, initial: Vec<FilterCondition>) -> (AnyWindowHandle, State) {
    cx.update(moduo_ui::init);
    let state = Rc::new(RefCell::new(initial));
    let s = state.clone();
    let window = cx.add_window(move |_, _| Harness { state: s });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    (window.into(), state)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, window, cx| f(window, cx)).unwrap();
    cx.run_until_parked();
}

fn press(cx: &mut TestAppContext, h: AnyWindowHandle, key: &'static str) {
    act(cx, h, move |w, cx| w.press(key, cx));
}

fn cond(d: &str, op: FilterOperator, v: &[&str]) -> FilterCondition {
    FilterCondition::new(d, op, v.iter().map(|s| s.to_string()).collect())
}

#[gpui::test]
fn pick_a_field_a_value_and_an_operator_by_keyboard(cx: &mut TestAppContext) {
    let (h, state) = mount(cx, vec![]);
    act(cx, h, |w, cx| w.click("fb-add", cx));
    press(cx, h, "down"); // Assignee
    press(cx, h, "right"); // its values, the first highlighted
    press(cx, h, "down"); // Ola
    press(cx, h, "enter");
    assert_eq!(
        *state.borrow(),
        [cond("assignee", FilterOperator::Is, &["ola"])],
        "a value picked from the keyboard"
    );
    press(cx, h, "escape");

    act(cx, h, |w, cx| w.click("fb-assignee-op", cx));
    press(cx, h, "down"); // is
    press(cx, h, "down"); // is not
    press(cx, h, "enter");
    assert_eq!(
        *state.borrow(),
        [cond("assignee", FilterOperator::IsNot, &["ola"])],
        "the operator too"
    );
}

#[gpui::test]
fn a_chip_removes_its_condition(cx: &mut TestAppContext) {
    let (h, state) = mount(
        cx,
        vec![
            cond("assignee", FilterOperator::Is, &["me"]),
            cond("tag", FilterOperator::Is, &["ui"]),
        ],
    );
    let label = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            window.find("fb-assignee").label().map(|l| l.to_string())
        })
        .unwrap();
    assert_eq!(
        label.as_deref(),
        Some("Assignee is You"),
        "a chip reads as a sentence"
    );
    act(cx, h, |w, cx| w.click("fb-assignee-remove", cx));
    assert_eq!(*state.borrow(), [cond("tag", FilterOperator::Is, &["ui"])]);
    let focused = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            window.find("fb-add").focused()
        })
        .unwrap();
    assert_eq!(focused, Some(true), "focus goes to + Filter");
    act(cx, h, |w, cx| w.click("fb-clear", cx));
    assert!(state.borrow().is_empty(), "Clear drops them all");
}
