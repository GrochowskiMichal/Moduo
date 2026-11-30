//! NF-13 Select: a list under its trigger, typeahead, the check on the chosen item.

use std::cell::RefCell;
use std::rc::Rc;

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::gpui::{self, div, prelude::*, px, Context, TestAppContext, Window};
use moduo_ui::primitives::Select;

struct Harness {
    value: Rc<RefCell<String>>,
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let value = self.value.clone();
        div().p_4().child(
            div().w(px(300.)).child(
                Select::new("fruit", self.value.borrow().clone())
                    .full_width()
                    .option("apple", "Apple")
                    .option("banana", "Banana")
                    .option("cherry", "Cherry")
                    .on_change(move |v, window, _| {
                        *value.borrow_mut() = v.to_string();
                        window.refresh();
                    }),
            ),
        )
    }
}

fn mount(cx: &mut TestAppContext, start: &str) -> (AnyWindowHandle, Rc<RefCell<String>>) {
    cx.update(moduo_ui::init);
    let value = Rc::new(RefCell::new(start.to_string()));
    let v = value.clone();
    let window = cx.add_window(move |_, _| Harness { value: v });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    (window.into(), value)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, window, cx| f(window, cx)).unwrap();
    cx.run_until_parked();
}

fn is_open(cx: &mut TestAppContext, h: AnyWindowHandle) -> bool {
    cx.update_window(h, |_, window, cx| {
        window.render_frame(cx);
        window.try_find("fruit-menu").is_some_and(|s| s.visible())
    })
    .unwrap()
}

#[gpui::test]
fn opens_under_the_trigger_at_least_as_wide(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, "apple");
    act(cx, h, |w, cx| w.click("fruit", cx));
    assert!(is_open(cx, h));
    let (trigger, menu) = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            (
                window.find("fruit").bounds(),
                window.find("fruit-menu").bounds(),
            )
        })
        .unwrap();
    assert!(
        (menu.left() - trigger.left()).abs() <= px(1.),
        "{menu:?} is not aligned to {trigger:?}"
    );
    assert!(
        menu.top() >= trigger.bottom(),
        "the list opens under the trigger"
    );
    assert!(
        menu.size.width >= trigger.size.width - px(1.),
        "the list is at least as wide as the trigger"
    );
}

#[gpui::test]
fn typeahead_picks(cx: &mut TestAppContext) {
    let (h, value) = mount(cx, "apple");
    act(cx, h, |w, cx| w.click("fruit", cx));
    act(cx, h, |w, cx| w.press("b", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(*value.borrow(), "banana", "typing jumps, Enter picks");
    assert!(!is_open(cx, h), "picking closes the list");
    let label = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            window.find("fruit").label().map(|l| l.to_string())
        })
        .unwrap();
    assert!(
        label.is_some_and(|l| l.contains("Banana")),
        "the trigger shows the choice"
    );
}

#[gpui::test]
fn the_chosen_item_carries_the_check(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, "cherry");
    act(cx, h, |w, cx| w.click("fruit", cx));
    let (apple, cherry, lit) = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            (
                window.find("fruit-apple").checked(),
                window.find("fruit-cherry").checked(),
                window.find("fruit-cherry").selected(),
            )
        })
        .unwrap();
    assert_eq!(
        (apple, cherry),
        (Some(false), Some(true)),
        "only the chosen item is checked"
    );
    assert_eq!(lit, Some(true), "and it is highlighted when the list opens");
}
