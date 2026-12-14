//! NV-12 follow-up contract: a line of text with chips in it (a comment's references,
//! `CommentBody`) wraps as one run, the way the browser wraps an inline chip: a word that fits
//! without its trailing space stays on the line (the space hangs), a chip never breaks inside and
//! stays glued to the text it touches.

use moduo_ui::gpui::{self, div, prelude::*, px, Context, TestAppContext, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::inline_text::{Inline, InlineText};

struct Host;

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
    }
}

fn with_window<R>(cx: &mut TestAppContext, f: impl FnOnce(&mut Window, &mut gpui::App) -> R) -> R {
    cx.update(moduo_ui::init);
    let window = cx.add_window(|_, _| Host);
    window.update(cx, |_, w, cx| f(w, cx)).unwrap()
}

#[gpui::test]
fn a_word_that_fits_without_its_space_stays_on_the_line(cx: &mut TestAppContext) {
    let lines = with_window(cx, |w, cx| {
        let wrap = InlineText::new(vec![Inline::text("aaa bbb")], cx).width(w);
        InlineText::new(vec![Inline::text("aaa bbb ccc")], cx).lines(wrap, w)
    });
    assert_eq!(lines, vec!["aaa bbb", "ccc"]);
}

#[gpui::test]
fn a_chip_wraps_inline_and_whole(cx: &mut TestAppContext) {
    let (fits, short) = with_window(cx, |w, cx| {
        let pieces = || {
            vec![
                Inline::text("aaa "),
                Inline::chip(IconName::Lock, "x y"),
                Inline::text(") bbb"),
            ]
        };
        let wrap = InlineText::new(
            vec![
                Inline::text("aaa "),
                Inline::chip(IconName::Lock, "x y"),
                Inline::text(")"),
            ],
            cx,
        )
        .width(w);
        (
            InlineText::new(pieces(), cx).lines(wrap, w),
            InlineText::new(pieces(), cx).lines(wrap - px(1.), w),
        )
    });
    assert_eq!(fits, vec!["aaa [x y])", "bbb"]);
    // One pixel short: the chip and the ")" it touches go down together, the chip unbroken.
    assert_eq!(short, vec!["aaa", "[x y])", "bbb"]);
}

#[gpui::test]
fn line_breaks_as_written_stay(cx: &mut TestAppContext) {
    let lines = with_window(cx, |w, cx| {
        InlineText::new(vec![Inline::text("one\ntwo")], cx).lines(px(1000.), w)
    });
    assert_eq!(lines, vec!["one", "two"]);
}
