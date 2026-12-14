//! NF-21 Feed: the composer grows with its text, Enter is a new line and cmd-Enter sends.

use moduo_ui::primitives::{feed_body, feed_card, feed_item, FeedComposer, FeedComposerState};
use moduo_ui::rune::{col, Cx, El, Env, Key, KeyEvent, Mods, Runtime};

#[derive(Default)]
struct S {
    composer: FeedComposerState,
    sent: Vec<String>,
}

fn view(s: &S, _: &mut Cx<S>) -> El {
    col()
        .w(400.0)
        .child(feed_item(None, "Maciej", "set the due date", Some("2h")))
        .child(feed_card(
            None,
            "Mike",
            Some("Oct 16"),
            feed_body("Looks good"),
            None,
        ))
        .child(
            FeedComposer::new("fc", &s.composer, |s: &mut S| &mut s.composer)
                .placeholder("Write a comment")
                .on_send(|s: &mut S, text| s.sent.push(text))
                .build(),
        )
}

fn settle(rt: &mut Runtime<S>) {
    for _ in 0..20 {
        rt.frame(1.0 / 60.0);
    }
    rt.settle_all();
    rt.frame(1.0 / 60.0);
}

fn height(rt: &Runtime<S>) -> f32 {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some("fc"))
        .expect("the composer")
        .rect[3]
}

fn key(rt: &mut Runtime<S>, key: Key, cmd: bool) {
    rt.key(KeyEvent {
        key,
        mods: Mods {
            cmd,
            ..Mods::default()
        },
    });
    settle(rt);
}

#[test]
fn the_composer_grows_and_sends_on_cmd_enter() {
    let mut rt = Runtime::new(S::default(), view, (600.0, 600.0), Env::new(true, 2.0));
    settle(&mut rt);
    let rest = height(&rt);
    rt.click("fc-text");
    settle(&mut rt);
    for step in ["one", "\n", "two", "\n", "three"] {
        match step {
            "\n" => key(&mut rt, Key::Enter, false),
            text => key(&mut rt, Key::Text(text.into()), false),
        }
    }
    assert_eq!(rt.state.composer.text(), "one\ntwo\nthree");
    assert!(height(&rt) > rest, "three lines make it taller");
    assert!(rt.state.sent.is_empty(), "Enter is a new line, not a send");
    key(&mut rt, Key::Enter, true);
    assert_eq!(rt.state.sent, ["one\ntwo\nthree"], "cmd-Enter sends");
    assert_eq!(rt.state.composer.text(), "", "the box empties");
    assert_eq!(height(&rt), rest, "and shrinks back");
    key(&mut rt, Key::Enter, true);
    assert_eq!(rt.state.sent.len(), 1, "an empty box sends nothing");
}
