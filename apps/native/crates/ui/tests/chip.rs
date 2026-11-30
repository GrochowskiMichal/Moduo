//! NF-18 chips: sizes and shapes on the control rungs, a 24 px remove target, picker pills.

use std::cell::Cell;
use std::rc::Rc;

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_tokens::Token;
use moduo_ui::gpui::{self, div, prelude::*, Context, TestAppContext, Window};
use moduo_ui::primitives::{Chip, ChipShape, ChipSize, MenuItem, MenuModel, PickerPill};
use moduo_ui::theme;

struct Harness {
    removed: Rc<Cell<bool>>,
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let removed = self.removed.clone();
        div()
            .flex()
            .flex_col()
            .gap_4()
            .child(Chip::new("sm-md", "Design"))
            .child(Chip::new("sm-full", "Design").shape(ChipShape::Full))
            .child(Chip::new("xs-md", "Design").size(ChipSize::Xs))
            .child(
                Chip::new("xs-full", "Design")
                    .size(ChipSize::Xs)
                    .shape(ChipShape::Full)
                    .active(true),
            )
            .child(Chip::new("tag", "Launch").on_remove(move |_, _| removed.set(true)))
            .child(PickerPill::menu("due", "Due", None, |_, _| {
                MenuModel::new(vec![MenuItem::action("today", "Today")])
            }))
            .child(PickerPill::popover(
                "who",
                "Assignee",
                Some("Anna".into()),
                |_, _| div().child("People").into_any_element(),
            ))
    }
}

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Rc<Cell<bool>>) {
    cx.update(moduo_ui::init);
    let removed = Rc::new(Cell::new(false));
    let r = removed.clone();
    let window = cx.add_window(move |_, _| Harness { removed: r });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    (window.into(), removed)
}

fn bounds(
    cx: &mut TestAppContext,
    h: AnyWindowHandle,
    id: &'static str,
) -> gpui::Bounds<gpui::Pixels> {
    cx.update_window(h, move |_, window, cx| {
        window.render_frame(cx);
        window.find(id).bounds()
    })
    .unwrap()
}

#[gpui::test]
fn renders_every_size_and_shape(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    let (sm, xs) = cx.update(|cx| (theme::px(cx, Token::CtrlHSm), theme::px(cx, Token::CtrlHXs)));
    for id in ["sm-md", "sm-full"] {
        assert_eq!(
            bounds(cx, h, id).size.height,
            sm,
            "{id} sits on the small control rung"
        );
    }
    for id in ["xs-md", "xs-full"] {
        assert_eq!(
            bounds(cx, h, id).size.height,
            xs,
            "{id} sits on the inline rung"
        );
    }
}

#[gpui::test]
fn the_remove_button_has_a_24_px_hit_area(cx: &mut TestAppContext) {
    let (h, removed) = mount(cx);
    let min = cx.update(|cx| theme::px(cx, Token::HitMin));
    let b = bounds(cx, h, "tag-remove");
    assert!(
        b.size.width >= min && b.size.height >= min,
        "{b:?} is under the hit minimum"
    );
    assert_eq!(
        bounds(cx, h, "tag").size.height,
        bounds(cx, h, "sm-md").size.height,
        "and the chip does not grow"
    );
    cx.update_window(h, |_, w, cx| w.click("tag-remove", cx))
        .unwrap();
    cx.run_until_parked();
    assert!(removed.get());
}

#[gpui::test]
fn a_picker_pill_opens_a_menu_or_a_popover(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    let label = |cx: &mut TestAppContext, id: &'static str| {
        cx.update_window(h, move |_, window, cx| {
            window.render_frame(cx);
            window.find(id).label().map(|l| l.to_string())
        })
        .unwrap()
    };
    assert_eq!(
        label(cx, "due").as_deref(),
        Some("Due"),
        "unset: the field's name"
    );
    assert_eq!(
        label(cx, "who").as_deref(),
        Some("Assignee: Anna"),
        "set: the name carries both"
    );
    cx.update_window(h, |_, w, cx| w.click("due", cx)).unwrap();
    cx.run_until_parked();
    let open = |cx: &mut TestAppContext, id: &'static str| {
        cx.update_window(h, move |_, window, cx| {
            window.render_frame(cx);
            window.try_find(id).is_some_and(|s| s.visible())
        })
        .unwrap()
    };
    assert!(open(cx, "due-menu"), "a menu pill opens its menu");
    cx.update_window(h, |_, w, cx| w.press("escape", cx))
        .unwrap();
    cx.run_until_parked();
    cx.update_window(h, |_, w, cx| w.click("who", cx)).unwrap();
    cx.run_until_parked();
    assert!(
        open(cx, "who-popover-surface"),
        "a popover pill opens its popover"
    );
}
