//! NV-17 contract (the trap): React's sheets are `sm:max-w-sm` (384 px) by default, and the time
//! report widens its own to `sm:max-w-2xl` (672 px). The native Sheet takes its width from a token,
//! so a wide sheet is the same Sheet, never a dialog in its place.

use gpui_kit::base::Root;
use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_tokens::Token;
use moduo_ui::gpui::{
    self, div, prelude::*, px, size, Bounds, Context, Pixels, TestAppContext, Window,
};
use moduo_ui::primitives::{open_sheet, Button, Sheet, SheetSide};
use moduo_ui::theme;

struct Harness;

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .size_full()
            .flex()
            .gap_2()
            .child(Button::new("narrow", "narrow").on_click(|window, cx| {
                open_sheet(
                    window,
                    cx,
                    Sheet::new("sheet-narrow", SheetSide::Right)
                        .title("Details")
                        .content(|_, _, _| div().child("Body").into_any_element()),
                );
            }))
            .child(Button::new("wide", "wide").on_click(|window, cx| {
                open_sheet(
                    window,
                    cx,
                    Sheet::new("sheet-wide", SheetSide::Right)
                        .width(Token::SheetWLg)
                        .content(|_, _, _| div().child("Body").into_any_element()),
                );
            }))
    }
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, window, cx| f(window, cx)).unwrap();
    cx.run_until_parked();
}

fn open(
    cx: &mut TestAppContext,
    h: AnyWindowHandle,
    button: &'static str,
    sheet: &'static str,
) -> (Bounds<Pixels>, gpui::Size<Pixels>) {
    act(cx, h, |w, cx| w.click(button, cx));
    cx.update_window(h, move |_, window, cx| {
        window.render_frame(cx);
        (window.find(sheet).bounds(), window.viewport_size())
    })
    .unwrap()
}

#[gpui::test]
fn the_sheet_width_comes_from_a_token(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    assert_eq!(
        cx.update(|cx| theme::px(cx, Token::SheetW)),
        px(384.),
        "--sheet-w is sm:max-w-sm"
    );
    assert_eq!(
        cx.update(|cx| theme::px(cx, Token::SheetWLg)),
        px(672.),
        "--sheet-w-lg is sm:max-w-2xl"
    );

    let window = cx.add_window(|window, cx| {
        window.resize(size(px(1280.), px(840.)));
        let view = cx.new(|_| Harness);
        Root::new(view, window, cx)
    });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();

    let (b, v) = open(cx, h, "narrow", "sheet-narrow");
    assert!(
        (f32::from(b.size.width) - 384.).abs() <= 0.5,
        "a sheet is 384 px by default: {b:?}"
    );
    assert!(
        f32::from(b.right() - v.width).abs() <= 1.0,
        "against the right edge: {b:?}"
    );
    assert!(
        (f32::from(b.size.height - v.height)).abs() <= 1.0,
        "full height: {b:?}"
    );
    act(cx, h, |w, cx| w.press("escape", cx));

    let (b, v) = open(cx, h, "wide", "sheet-wide");
    assert!(
        (f32::from(b.size.width) - 672.).abs() <= 0.5,
        "the wide sheet is 672 px: {b:?}"
    );
    assert!(
        f32::from(b.right() - v.width).abs() <= 1.0,
        "against the right edge: {b:?}"
    );
}
