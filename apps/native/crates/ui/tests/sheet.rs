//! NF-14 Sheet: slides in from each of four sides; under reduced motion it only fades.

use gpui_kit::base::Root;
use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_tokens::Appearance;
use moduo_ui::gpui::{self, div, prelude::*, Context, TestAppContext, Window};
use moduo_ui::primitives::{open_sheet, sheet_entrance, Button, Sheet, SheetSide};
use moduo_ui::theme;

struct Harness;

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let mut row = div().flex().gap_2();
        for (id, side) in [
            ("top", SheetSide::Top),
            ("right", SheetSide::Right),
            ("bottom", SheetSide::Bottom),
            ("left", SheetSide::Left),
        ] {
            row = row.child(Button::new(id, id).on_click(move |window, cx| {
                open_sheet(
                    window,
                    cx,
                    Sheet::new(format!("sheet-{id}"), side)
                        .title("Details")
                        .content(|_, _, _| div().child("Body").into_any_element()),
                );
            }));
        }
        row
    }
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, window, cx| f(window, cx)).unwrap();
    cx.run_until_parked();
}

#[gpui::test]
fn slides_from_each_of_four_sides_and_fades_under_reduced_motion(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);

    // With motion on, each side slides in from its own edge.
    for side in [
        SheetSide::Top,
        SheetSide::Right,
        SheetSide::Bottom,
        SheetSide::Left,
    ] {
        let e = cx.update(|cx| sheet_entrance(side, cx));
        assert!(!e.movement.is_zero(), "{side:?} slides");
        assert_eq!(e.from, Some(side), "{side:?} slides from its own edge");
    }

    // Reduced motion: no slide, only the fade.
    cx.update(|cx| theme::set_appearance(cx, Appearance::default().with("motion", "reduced")));
    for side in [
        SheetSide::Top,
        SheetSide::Right,
        SheetSide::Bottom,
        SheetSide::Left,
    ] {
        let e = cx.update(|cx| sheet_entrance(side, cx));
        assert!(
            e.movement.is_zero() && e.from.is_none(),
            "{side:?} does not move"
        );
        assert!(!e.fade.is_zero(), "{side:?} still fades");
    }

    // Each sheet sits against its edge.
    let window = cx.add_window(|window, cx| {
        let view = cx.new(|_| Harness);
        Root::new(view, window, cx)
    });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    for id in ["top", "right", "bottom", "left"] {
        act(cx, h, |w, cx| w.click(id, cx));
        let sheet: &'static str = Box::leak(format!("sheet-{id}").into_boxed_str());
        let (b, v) = cx
            .update_window(h, move |_, window, cx| {
                window.render_frame(cx);
                (window.find(sheet).bounds(), window.viewport_size())
            })
            .unwrap();
        let edge = match id {
            "top" => f32::from(b.top()).abs(),
            "right" => f32::from(b.right() - v.width).abs(),
            "bottom" => f32::from(b.bottom() - v.height).abs(),
            _ => f32::from(b.left()).abs(),
        };
        assert!(
            edge <= 1.0,
            "{id} sheet {b:?} is not against its edge ({v:?})"
        );
        act(cx, h, |w, cx| w.press("escape", cx));
        let gone = cx
            .update_window(h, move |_, window, cx| {
                window.render_frame(cx);
                window.try_find(sheet).is_none_or(|s| !s.visible())
            })
            .unwrap();
        assert!(gone, "Esc closes the {id} sheet");
    }
}
