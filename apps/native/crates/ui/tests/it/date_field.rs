//! NF-20 DateField: a typed date commits on Enter, Esc restores and closes once, Up and Down nudge
//! by a day, a pick saves and closes, and the time parser reads what people type.

use crate::overlay_support;

use moduo_ui::civil::{date, Date};
use moduo_ui::dates::parse_time;
use moduo_ui::primitives::{root, DateField, DateFieldState, Overlays};
use moduo_ui::rune::{self, Cx, El, Env, Key, KeyEvent, Mods, Runtime};
use overlay_support::{click, is_open, live, settle};

struct State {
    field: DateFieldState,
    changes: Vec<Option<Date>>,
}

fn view(s: &State, cx: &mut Cx<State>) -> El {
    let mut overlays = Overlays::new(cx);
    let field = DateField::new("df", &s.field, |s: &mut State| &mut s.field)
        .today(date(2026, 11, 20))
        .on_change(|s: &mut State, v| s.changes.push(v))
        .build(&mut overlays);
    root(rune::col().padding(16.0).child(field), overlays) // design-literal: test layout
}

fn mount() -> Runtime<State> {
    let state = State {
        field: DateFieldState::new(Some(date(2026, 11, 28))),
        changes: Vec::new(),
    };
    let mut rt = Runtime::new(state, view, (600.0, 600.0), Env::new(true, 2.0));
    rt.set_full_keyboard_access(true);
    rt.frame(0.0);
    rt
}

fn key(rt: &mut Runtime<State>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    settle(rt);
}

fn select_all(rt: &mut Runtime<State>) {
    rt.key(KeyEvent {
        key: Key::Command('a'),
        mods: Mods {
            cmd: true,
            logo: cfg!(target_os = "macos"),
            ctrl: !cfg!(target_os = "macos"),
            ..Mods::default()
        },
    });
    rt.frame(1.0 / 60.0);
}

fn retype(rt: &mut Runtime<State>, text: &str) {
    click(rt, "df-text");
    select_all(rt);
    key(rt, Key::Text(text.into()));
}

fn shown(rt: &Runtime<State>) -> Option<String> {
    live(rt, "df-input").and_then(|e| e.label)
}

#[test]
fn shows_the_value_as_words() {
    let rt = mount();
    assert_eq!(shown(&rt).as_deref(), Some("Nov 28"));
    assert_eq!(
        live(&rt, "df-text").and_then(|e| e.text).as_deref(),
        Some("Nov 28"),
        "the text shows the value before anyone types"
    );
}

#[test]
fn typing_a_date_commits_on_enter() {
    let mut rt = mount();
    retype(&mut rt, "2026-12-03");
    assert!(rt.state.changes.is_empty(), "nothing saves while typing");
    key(&mut rt, Key::Enter);
    assert_eq!(
        rt.state.changes,
        [Some(date(2026, 12, 3))],
        "Enter saves once"
    );
    retype(&mut rt, "Dec 24");
    key(&mut rt, Key::Enter);
    assert_eq!(
        rt.state.changes.last(),
        Some(&Some(date(2026, 12, 24))),
        "a month and a day read in the current year"
    );
    retype(&mut rt, "not a date");
    key(&mut rt, Key::Enter);
    assert_eq!(
        rt.state.changes.len(),
        2,
        "text that is no date saves nothing"
    );
    assert_eq!(
        rt.state.field.field.value(),
        "Dec 24",
        "and the value comes back"
    );
}

#[test]
fn esc_restores_the_value_and_closes_once() {
    let mut rt = mount();
    retype(&mut rt, "2027-01-01");
    key(&mut rt, Key::Escape);
    assert!(rt.state.changes.is_empty(), "Esc saves nothing");
    assert_eq!(
        rt.state.field.field.value(),
        "Nov 28",
        "the field shows the value again"
    );

    click(&mut rt, "df-pick-button");
    assert!(is_open(&rt, "df-picker"), "the picker opens");
    key(&mut rt, Key::Escape);
    assert!(!is_open(&rt, "df-picker"), "Esc closes it");
    assert!(rt.state.changes.is_empty(), "and saves nothing, once");
}

#[test]
fn up_and_down_nudge_by_a_day() {
    let mut rt = mount();
    click(&mut rt, "df-text");
    key(&mut rt, Key::Up);
    key(&mut rt, Key::Up);
    key(&mut rt, Key::Down);
    assert_eq!(
        rt.state.changes,
        [
            Some(date(2026, 11, 29)),
            Some(date(2026, 11, 30)),
            Some(date(2026, 11, 29))
        ],
        "each nudge moves the date a day"
    );
}

#[test]
fn a_pick_or_a_preset_saves_and_closes() {
    let mut rt = mount();
    click(&mut rt, "df-pick-button");
    assert!(
        live(&rt, "df-cal").is_some_and(|e| e.focused),
        "the grid takes focus"
    );
    key(&mut rt, Key::Right);
    key(&mut rt, Key::Enter);
    assert_eq!(rt.state.changes, [Some(date(2026, 11, 29))]);
    assert!(!is_open(&rt, "df-picker"), "a pick closes the picker");

    click(&mut rt, "df-pick-button");
    click(&mut rt, "df-tomorrow");
    assert_eq!(rt.state.changes.last(), Some(&Some(date(2026, 11, 21))));
    click(&mut rt, "df-pick-button");
    click(&mut rt, "df-clear");
    assert_eq!(rt.state.changes.last(), Some(&None), "Clear empties it");
    assert_eq!(shown(&rt).as_deref(), Some(""));
}

#[test]
fn a_value_set_elsewhere_shows() {
    let mut rt = mount();
    rt.state
        .field
        .set_value(Some(date(2026, 11, 21)), date(2026, 11, 20));
    rt.invalidate();
    rt.frame(1.0 / 60.0);
    assert_eq!(shown(&rt).as_deref(), Some("Tomorrow"));
    assert!(rt.state.changes.is_empty(), "nothing is reported");
}

#[test]
fn time_parses_9_9_30_930_9pm() {
    assert_eq!(parse_time("9"), Some((9, 0)));
    assert_eq!(parse_time("9:30"), Some((9, 30)));
    assert_eq!(parse_time("930"), Some((9, 30)));
    assert_eq!(parse_time("1530"), Some((15, 30)));
    assert_eq!(parse_time("9pm"), Some((21, 0)));
    assert_eq!(parse_time("3:30 PM"), Some((15, 30)));
    assert_eq!(parse_time("12am"), Some((0, 0)));
    assert_eq!(parse_time("noon"), Some((12, 0)));
    assert_eq!(parse_time("midnight"), Some((0, 0)));
    assert_eq!(parse_time("25"), None);
    assert_eq!(parse_time("9:75"), None);
    assert_eq!(parse_time("13pm"), None);
}
