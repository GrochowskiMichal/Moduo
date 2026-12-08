//! NV-20 round 2: plain text through `text::Text` sits where Chromium sets it. GPUI's own text
//! element rounds a line's height to a whole pixel (a 13 px body's 19.5 px line to 20) and its
//! width up to one; `Text` keeps Chromium's exact line height and breaks at the same widths
//! `Label` measures.

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::gpui::{self, div, prelude::*, px, relative, Context, TestAppContext, Window};
use moduo_ui::{findable, text};

struct Harness;

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .items_start()
            .text_size(px(13.))
            .line_height(relative(1.5))
            .child(findable(div().id("one")).child(text::Text::new("Bring a project over")))
            .child(
                div()
                    .w(px(120.))
                    .child(findable(div().id("wrapped")).child(text::Text::new(
                        "Bring a project over from Todoist and Trello",
                    ))),
            )
    }
}

#[gpui::test]
fn text_keeps_exact_line_heights_and_widths(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    let window = cx.add_window(|_, _| Harness);
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        let one = w.find("one").bounds();
        assert_eq!(one.size.height, px(19.5), "one exact line, not GPUI's 20");
        let wrapped = w.find("wrapped").bounds();
        let lines = f32::from(wrapped.size.height) / 19.5;
        assert!(
            lines >= 2. && lines.fract() == 0.,
            "whole exact lines: {:?}",
            wrapped.size.height
        );
        assert!(wrapped.size.width <= px(120.), "it wraps inside its box");
    })
    .unwrap();
}
