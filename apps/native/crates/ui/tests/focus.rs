//! The focus ring shows when focus came from the keyboard, not from a press.

use moduo_tokens::Token;
use moduo_ui::rune::{self, Cx, El, Env, Key, KeyEvent, Mods, Runtime};
use moduo_ui::{focus, theme};

fn view(_: &(), _: &mut Cx<()>) -> El {
    rune::row()
        .child(
            focus::ring(rune::el().key("before").size(40.0, 40.0).focusable(true)), // design-literal: test box
        )
        .child(
            focus::ring(rune::el().key("field").size(40.0, 40.0).focusable(true)), // design-literal: test box
        )
}

fn ring(rt: &Runtime<()>, key: &str) -> (bool, bool) {
    let e = rt
        .elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key))
        .unwrap();
    (e.focused, e.focus_visible)
}

#[test]
fn the_ring_shows_on_tab_not_on_click() {
    let mut rt = Runtime::new((), view, (200.0, 100.0), Env::new(true, 2.0));
    rt.set_full_keyboard_access(true);
    rt.frame(0.0);

    // Focus arrives from the keyboard: the ring shows.
    rt.click("before");
    rt.frame(0.0);
    rt.key(KeyEvent {
        key: Key::Tab,
        mods: Mods::default(),
    });
    rt.frame(0.0);
    assert_eq!(ring(&rt, "field"), (true, true), "no ring after a key");

    // The same element pressed with the pointer: focused, no ring.
    rt.click("before");
    rt.frame(0.0);
    rt.click("field");
    rt.frame(0.0);
    assert_eq!(ring(&rt, "field"), (true, false), "a ring after a click");
}

#[test]
fn the_ring_is_the_ring_token_at_half_strength() {
    let c = focus::ring_color();
    assert!((c.a - theme::c(Token::Ring).a * 0.5).abs() < 1e-3);
    assert_eq!(focus::ring_shadow().spread, focus::RING_WIDTH);
}
