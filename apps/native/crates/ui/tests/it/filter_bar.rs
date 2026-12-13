//! NF-21 FilterBar: a field, a value and an operator picked from keyboard-complete menus; a chip
//! removes its condition and focus goes to "+ Filter".

use crate::overlay_support;

use moduo_ui::primitives::filter::{
    FilterCondition, FilterDimension, FilterOperator, FilterOption,
};
use moduo_ui::primitives::{root, FilterBar, FilterBarState, FilterButton, MenuState, Overlays};
use moduo_ui::rune::{self, Cx, El, Env, Key, KeyEvent, Mods, Runtime};
use overlay_support::{click, focused_key, live, settle};

#[derive(Default)]
struct State {
    value: Vec<FilterCondition>,
    add: MenuState,
    bar: FilterBarState,
}

fn dims() -> Vec<FilterDimension> {
    vec![
        FilterDimension::new("assignee", "Assignee").options(vec![
            FilterOption::new("me", "Alex Rivera (you)").chip_label("You"),
            FilterOption::new("ola", "Ola"),
        ]),
        FilterDimension::new("tag", "Tag").options(vec![
            FilterOption::new("ui", "UI"),
            FilterOption::new("fix", "fix"),
        ]),
    ]
}

fn view(s: &State, cx: &mut Cx<State>) -> El {
    let mut ov = Overlays::new(cx);
    let add = FilterButton::new(
        "fb-add",
        dims(),
        s.value.clone(),
        |s: &mut State, next, _| s.value = next,
    )
    .build(&s.add, |s: &mut State| &mut s.add, &mut ov);
    let bar = FilterBar::new("fb", dims(), s.value.clone(), |s: &mut State, next, _| {
        s.value = next
    })
    .counts(23, 76)
    .focus_after_remove("fb-add")
    .build(
        &s.bar,
        |s: &mut State| &mut s.bar,
        |s: &mut State| &mut s.bar.menu,
        &mut ov,
    );
    root(
        rune::col().gap(8.0).padding(16.0).child(add).child(bar), // design-literal: test layout
        ov,
    )
}

fn mount(value: Vec<FilterCondition>) -> Runtime<State> {
    let state = State {
        value,
        ..State::default()
    };
    let mut rt = Runtime::new(state, view, (800.0, 600.0), Env::new(true, 2.0));
    rt.set_full_keyboard_access(true);
    rt.frame(0.0);
    rt
}

fn press(rt: &mut Runtime<State>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    settle(rt);
}

fn cond(d: &str, op: FilterOperator, v: &[&str]) -> FilterCondition {
    FilterCondition::new(d, op, v.iter().map(|s| s.to_string()).collect())
}

#[test]
fn pick_a_field_a_value_and_an_operator_by_keyboard() {
    let mut rt = mount(vec![]);
    click(&mut rt, "fb-add");
    press(&mut rt, Key::Down); // Assignee
    press(&mut rt, Key::Right); // its values, the first highlighted
    press(&mut rt, Key::Down); // Ola
    press(&mut rt, Key::Enter);
    assert_eq!(
        rt.state.value,
        [cond("assignee", FilterOperator::Is, &["ola"])],
        "a value picked from the keyboard"
    );
    press(&mut rt, Key::Escape);
    press(&mut rt, Key::Escape);

    click(&mut rt, "fb-assignee-op");
    press(&mut rt, Key::Down); // is
    press(&mut rt, Key::Down); // is not
    press(&mut rt, Key::Enter);
    assert_eq!(
        rt.state.value,
        [cond("assignee", FilterOperator::IsNot, &["ola"])],
        "the operator too"
    );

    click(&mut rt, "fb-assignee-values");
    click(&mut rt, "fb-assignee-v-me");
    assert_eq!(
        rt.state.value,
        [cond("assignee", FilterOperator::IsNot, &["ola", "me"])],
        "and more values, the menu staying open"
    );
    assert!(live(&rt, "fb-assignee-v-ola").is_some());
}

#[test]
fn a_chip_removes_its_condition() {
    let mut rt = mount(vec![
        cond("assignee", FilterOperator::Is, &["me"]),
        cond("tag", FilterOperator::Is, &["ui"]),
    ]);
    assert_eq!(
        live(&rt, "fb-assignee").and_then(|e| e.label).as_deref(),
        Some("Assignee is You"),
        "a chip reads as a sentence"
    );
    assert!(live(&rt, "fb-counts").is_some(), "N of M follows");
    click(&mut rt, "fb-assignee-remove");
    assert_eq!(rt.state.value, [cond("tag", FilterOperator::Is, &["ui"])]);
    assert_eq!(
        focused_key(&rt).as_deref(),
        Some("fb-add"),
        "focus goes to + Filter"
    );
    click(&mut rt, "fb-clear");
    assert!(rt.state.value.is_empty(), "Clear drops them all");
    assert!(live(&rt, "fb-clear").is_none(), "and the bar goes");
}
