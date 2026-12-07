//! NF-13 SegmentedControl: a single choice, always one chosen, arrows move it.

use moduo_tokens::Token;
use moduo_ui::primitives::{SegmentedControl, SegmentedSize};
use moduo_ui::rune::{self, Cx, El, Env, Key, KeyEvent, Mods, Runtime};
use moduo_ui::theme;

struct State {
    value: String,
}

fn view(s: &State, _: &mut Cx<State>) -> El {
    rune::row().child(
        SegmentedControl::new("seg", s.value.clone())
            .size(SegmentedSize::Sm)
            .item("list", "List")
            .item("board", "Board")
            .item("cal", "Calendar")
            .on_change(|s: &mut State, v| s.value = v.to_string())
            .build(),
    )
}

fn press(rt: &mut Runtime<State>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    settle(rt);
}

fn click(rt: &mut Runtime<State>, key: &str) {
    rt.click(key);
    settle(rt);
}

/// Runs the springs out (a choice's plate fades between segments).
fn settle(rt: &mut Runtime<State>) {
    for _ in 0..90 {
        rt.frame(1.0 / 60.0);
    }
}

/// The segments drawn chosen: the raised plate is the only fill on the track.
fn chosen(rt: &Runtime<State>) -> Vec<String> {
    ["seg-list", "seg-board", "seg-cal"]
        .into_iter()
        .filter(|k| {
            rt.elements()
                .iter()
                .any(|e| e.key.as_deref() == Some(k) && e.fill.a > 0.0)
        })
        .map(str::to_string)
        .collect()
}

fn focused(rt: &Runtime<State>, key: &str) -> bool {
    rt.elements()
        .iter()
        .any(|e| e.key.as_deref() == Some(key) && e.focused)
}

#[test]
fn arrows_move_the_choice_one_is_always_chosen() {
    let mut rt = Runtime::new(
        State {
            value: "list".into(),
        },
        view,
        (400.0, 200.0),
        Env::new(true, 2.0),
    );
    rt.frame(0.0);

    assert_eq!(chosen(&rt), ["seg-list"], "exactly one is chosen");
    click(&mut rt, "seg-board");
    assert_eq!(rt.state.value, "board", "a press chooses");
    assert!(focused(&rt, "seg"), "and focuses the control");
    press(&mut rt, Key::Right);
    assert_eq!(chosen(&rt), ["seg-cal"], "Right moves the choice");
    press(&mut rt, Key::Right);
    assert_eq!(chosen(&rt), ["seg-list"], "and wraps on its own");
    press(&mut rt, Key::Left);
    assert_eq!(chosen(&rt), ["seg-cal"]);
    click(&mut rt, "seg-cal");
    assert_eq!(
        chosen(&rt),
        ["seg-cal"],
        "pressing the chosen one keeps it chosen"
    );

    let seg = rt
        .elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some("seg"))
        .unwrap();
    assert_eq!(
        seg.rect[3],
        theme::px(Token::CtrlHSm),
        "size sm is the small control height"
    );
}
