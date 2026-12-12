//! Checkbox, switch, radio group and the done circle: a press, Space and Return toggle; the radio
//! group's arrows move the choice and wrap; the check pops only with motion on; switch sizes.

use moduo_tokens::Appearance;
use moduo_ui::primitives::{Checkbox, CompleteToggle, RadioGroup, Switch, SwitchSize};
use moduo_ui::rune::{self, Cx, El, Env, Key, KeyEvent, Mods, Runtime};
use moduo_ui::theme;

struct State {
    checked: bool,
    on: bool,
    done: bool,
    choice: String,
}

fn view(s: &State, _: &mut Cx<State>) -> El {
    rune::col()
        .items_start()
        .gap(16.0) // design-literal: test layout
        .child(
            Checkbox::new("cb", s.checked)
                .label("Agree")
                .on_change(|s: &mut State, v| s.checked = v)
                .build(),
        )
        .child(
            Switch::new("sw", s.on)
                .label("Notify")
                .on_change(|s: &mut State, v| s.on = v)
                .build(),
        )
        .child(
            CompleteToggle::new("done", s.done)
                .label("Complete")
                .on_toggle(|s: &mut State| s.done = !s.done)
                .build(),
        )
        .child(
            RadioGroup::new("radio", s.choice.clone())
                .option("list", "List")
                .option("board", "Board")
                .option("timeline", "Timeline")
                .on_change(|s: &mut State, v| s.choice = v.to_string())
                .build(),
        )
        .child(Switch::new("sw-sm", true).size(SwitchSize::Sm).build())
        .child(Switch::new("sw-off", false).disabled(true).build())
}

fn mount() -> Runtime<State> {
    let state = State {
        checked: false,
        on: false,
        done: false,
        choice: "list".into(),
    };
    let mut rt = Runtime::new(state, view, (400.0, 400.0), Env::new(true, 2.0));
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

fn size(rt: &Runtime<State>, key: &str) -> (f32, f32) {
    let e = rt
        .elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key))
        .unwrap_or_else(|| panic!("no {key}"));
    (e.rect[2], e.rect[3])
}

#[test]
fn checkbox_and_switch_toggle_on_press_space_and_return() {
    let mut rt = mount();
    // A press focuses the control and toggles it; Space toggles it back, Return again.
    click(&mut rt, "cb");
    assert!(rt.state.checked);
    press(&mut rt, Key::Text(" ".into()));
    assert!(!rt.state.checked);
    press(&mut rt, Key::Enter);
    assert!(rt.state.checked);

    click(&mut rt, "sw");
    assert!(rt.state.on);
    press(&mut rt, Key::Text(" ".into()));
    assert!(!rt.state.on);
}

#[test]
fn a_disabled_switch_answers_nothing() {
    let mut rt = mount();
    click(&mut rt, "sw-off");
    let focused = rt
        .elements()
        .into_iter()
        .any(|e| e.key.as_deref() == Some("sw-off") && e.focused);
    assert!(!focused, "a disabled switch takes no focus");
}

#[test]
fn radio_arrows_move_and_select() {
    let mut rt = mount();
    click(&mut rt, "radio-list");
    assert_eq!(rt.state.choice, "list");
    press(&mut rt, Key::Down);
    assert_eq!(rt.state.choice, "board");
    press(&mut rt, Key::Down);
    assert_eq!(rt.state.choice, "timeline");
    press(&mut rt, Key::Down);
    assert_eq!(rt.state.choice, "list", "arrows wrap");
    press(&mut rt, Key::Up);
    assert_eq!(rt.state.choice, "timeline");
}

#[test]
fn the_complete_toggle_pops_once() {
    let mut rt = mount();
    click(&mut rt, "done");
    assert!(rt.state.done);
    assert!(
        rt.elements()
            .iter()
            .any(|e| e.key.as_deref() == Some("done-check")),
        "the check shows"
    );
    assert!(CompleteToggle::pops(), "the check pops when it appears");
    theme::set_appearance(Appearance::default().with("motion", "reduced"));
    assert!(
        !CompleteToggle::pops(),
        "and just appears under reduced motion"
    );
    theme::set_appearance(Appearance::default());
}

#[test]
fn renders_both_switch_sizes() {
    let rt = mount();
    // h-4 w-7 and h-5 w-9.
    assert_eq!(size(&rt, "sw-sm"), (28.0, 16.0));
    assert_eq!(size(&rt, "sw"), (36.0, 20.0));
    assert_eq!(size(&rt, "cb"), (16.0, 16.0));
}
