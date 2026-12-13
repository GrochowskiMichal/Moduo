//! NF-13 Toolbar: one Tab stop with roving focus; a nested roving widget counts as one stop.

use moduo_ui::primitives::{
    Button, Roving, RovingState, SegmentedControl, Toolbar, ToolbarGroup, ToolbarPrimary,
    ToolbarSeparator, ToolbarSpacer,
};
use moduo_ui::rune::{self, Cx, El, Env, Key, KeyEvent, Mods, Runtime};

struct State {
    view: String,
    roving: RovingState,
}

fn view(s: &State, _: &mut Cx<State>) -> El {
    let roving = Roving::new(&s.roving, |s: &mut State| &mut s.roving);
    rune::row()
        .gap(16.0) // design-literal: test layout
        .child(Button::new("Before").key("before").build())
        .child(
            Toolbar::new("tb")
                .child(
                    ToolbarGroup::new()
                        .child(roving.item("a", Button::new("Filter").key("a").build()))
                        .child(
                            SegmentedControl::new("seg", s.view.clone())
                                .item("list", "List")
                                .item("board", "Board")
                                .item("cal", "Calendar")
                                .roving(&roving)
                                .on_change(|s: &mut State, v| s.view = v.to_string())
                                .build(),
                        )
                        .build(),
                )
                .child(ToolbarSeparator::new("sep").build())
                .child(ToolbarSpacer::new().build())
                .child(
                    ToolbarPrimary::new()
                        .child(roving.item("b", Button::new("New").key("b").build()))
                        .build(),
                )
                .build(),
        )
        .child(Button::new("After").key("after").build())
}

fn mount() -> Runtime<State> {
    let mut rt = Runtime::new(
        State {
            view: "list".into(),
            roving: RovingState::default(),
        },
        view,
        (900.0, 200.0),
        Env::new(true, 2.0),
    );
    // Tab visits every control (macOS's Keyboard navigation on).
    rt.set_full_keyboard_access(true);
    rt.frame(0.0);
    rt
}

fn press(rt: &mut Runtime<State>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
}

fn click(rt: &mut Runtime<State>, key: &str) {
    rt.click(key);
    rt.frame(1.0 / 60.0);
}

fn focused(rt: &Runtime<State>, key: &str) -> bool {
    rt.elements()
        .iter()
        .any(|e| e.key.as_deref() == Some(key) && e.focused)
}

#[test]
fn one_tab_stop_arrows_move_a_nested_group_counts_once() {
    let mut rt = mount();
    click(&mut rt, "before");
    press(&mut rt, Key::Tab);
    assert!(
        focused(&rt, "a"),
        "Tab enters the toolbar at its first control"
    );
    press(&mut rt, Key::Tab);
    assert!(focused(&rt, "after"), "the next Tab leaves it: one stop");

    click(&mut rt, "a");
    press(&mut rt, Key::Right);
    assert!(focused(&rt, "seg"), "Right moves to the segmented control");
    press(&mut rt, Key::Right);
    assert!(focused(&rt, "seg"), "inside it, Right moves its choice");
    assert_eq!(rt.state.view, "board");
    press(&mut rt, Key::Right);
    assert_eq!(rt.state.view, "cal");
    press(&mut rt, Key::Right);
    assert!(
        focused(&rt, "b"),
        "at its edge Right goes on: the group is one stop"
    );
    press(&mut rt, Key::Left);
    assert!(focused(&rt, "seg"));

    // The toolbar remembers its stop: Tab comes back to the segmented control.
    click(&mut rt, "before");
    press(&mut rt, Key::Tab);
    assert!(focused(&rt, "seg"), "Tab returns to the last control used");
}

#[test]
fn home_and_end_jump() {
    let mut rt = mount();
    click(&mut rt, "a");
    press(&mut rt, Key::End);
    assert!(focused(&rt, "b"), "End jumps to the last control");
    press(&mut rt, Key::Home);
    assert!(focused(&rt, "a"), "Home jumps to the first");
}
