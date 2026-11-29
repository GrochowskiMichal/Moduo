//! NF-21 Feed: the composer grows with its text and sends on cmd-Enter.

use std::cell::RefCell;
use std::rc::Rc;

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::gpui::{self, div, prelude::*, px, Context, Entity, TestAppContext, Window};
use moduo_ui::primitives::{FeedComposer, FeedEvent};

struct Harness {
    composer: Entity<FeedComposer>,
    _sub: gpui::Subscription,
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(400.)).child(self.composer.clone())
    }
}

#[gpui::test]
fn the_composer_grows_and_sends_on_cmd_enter(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    let sent = Rc::new(RefCell::new(Vec::<String>::new()));
    let s = sent.clone();
    let window = cx.add_window(move |window, cx| {
        let composer =
            cx.new(|cx| FeedComposer::new("fc", window, cx).placeholder("Write a comment"));
        let sub = cx.subscribe(&composer, move |_, _, e: &FeedEvent, _| {
            let FeedEvent::Send(text) = e;
            s.borrow_mut().push(text.to_string());
        });
        Harness {
            composer,
            _sub: sub,
        }
    });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    let height = |cx: &mut TestAppContext| {
        cx.update_window(h, |_, window, cx| {
            window.render_frame(cx);
            window.find("fc").bounds().size.height
        })
        .unwrap()
    };
    let rest = height(cx);
    cx.update_window(h, |_, w, cx| w.click("fc-text", cx))
        .unwrap();
    cx.run_until_parked();
    for step in ["one", "enter", "two", "enter", "three"] {
        cx.update_window(h, |_, w, cx| match step {
            "enter" => w.press("enter", cx),
            text => w.input(text, cx),
        })
        .unwrap();
        cx.run_until_parked();
    }
    assert!(height(cx) > rest, "three lines make it taller");
    assert!(sent.borrow().is_empty(), "Enter is a new line, not a send");
    cx.update_window(h, |_, w, cx| w.press("cmd-enter", cx))
        .unwrap();
    cx.run_until_parked();
    assert_eq!(*sent.borrow(), ["one\ntwo\nthree"], "cmd-Enter sends");
    assert_eq!(height(cx), rest, "and the emptied composer shrinks back");
}
