//! The add-filter menu: dimensions open their values, typing narrows and jumps to values,
//! Backspace on an empty field steps back, and each pick is reported as (dimension, value).

use crate::overlay_support;

use moduo_ui::primitives::{
    filter_menu_rows, FilterMenu, FilterMenuDimension, FilterMenuOption, FilterMenuRow,
    FilterMenuState,
};
use moduo_ui::rune::{self, Cx, El, Env, Key, KeyEvent, Mods, Runtime};
use moduo_ui::IconName;
use overlay_support::{click, live, settle};

#[derive(Default)]
struct State {
    menu: FilterMenuState,
    picked: Vec<(String, String)>,
}

fn opt(value: &str, label: &str) -> FilterMenuOption {
    FilterMenuOption {
        value: value.into(),
        label: label.into(),
    }
}

fn dims() -> Vec<FilterMenuDimension> {
    vec![
        FilterMenuDimension {
            id: "priority".into(),
            label: "Priority".into(),
            icon: Some(IconName::ListFilter),
            options: vec![opt("high", "High"), opt("low", "Low")],
        },
        FilterMenuDimension {
            id: "tag".into(),
            label: "Tag".into(),
            icon: None,
            options: vec![opt("ui", "UI"), opt("highway", "Highway")],
        },
    ]
}

fn view(s: &State, _: &mut Cx<State>) -> El {
    rune::el().w(256.0).child(
        // design-literal: test layout (w-64)
        FilterMenu::new("fm", &s.menu, |s: &mut State| &mut s.menu)
            .dimensions(dims())
            .picked(s.picked.clone())
            .on_toggle(|s: &mut State, d, v, _| {
                let pair = (d.to_string(), v.to_string());
                match s.picked.iter().position(|p| *p == pair) {
                    Some(i) => {
                        s.picked.remove(i);
                    }
                    None => s.picked.push(pair),
                }
            })
            .build(),
    )
}

fn mount() -> Runtime<State> {
    let mut rt = Runtime::new(State::default(), view, (400.0, 500.0), Env::new(true, 2.0));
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

fn pair(d: &str, v: &str) -> (String, String) {
    (d.into(), v.into())
}

#[test]
fn rows_narrow_and_jump_by_the_query() {
    let d = dims();
    assert_eq!(filter_menu_rows(&d, None, "").len(), 2, "the dimensions");
    assert_eq!(
        filter_menu_rows(&d, None, "high"),
        [
            FilterMenuRow::Value {
                dimension: "priority".into(),
                value: "high".into(),
                jump: true
            },
            FilterMenuRow::Value {
                dimension: "tag".into(),
                value: "highway".into(),
                jump: true
            },
        ],
        "typing finds every dimension's values"
    );
    assert_eq!(filter_menu_rows(&d, Some("tag"), "u").len(), 1);
}

#[test]
fn a_dimension_opens_its_values_and_backspace_steps_back() {
    let mut rt = mount();
    click(&mut rt, "fm-input");
    key(&mut rt, Key::Enter); // Priority
    assert!(
        live(&rt, "fm-opt-priority-high").is_some(),
        "its values show"
    );
    key(&mut rt, Key::Down);
    key(&mut rt, Key::Enter);
    assert_eq!(rt.state.picked, [pair("priority", "low")]);
    key(&mut rt, Key::Backspace);
    assert!(live(&rt, "fm-dim-tag").is_some(), "back to the dimensions");

    click(&mut rt, "fm-dim-tag");
    click(&mut rt, "fm-opt-tag-ui");
    assert_eq!(
        rt.state.picked,
        [pair("priority", "low"), pair("tag", "ui")]
    );
}

#[test]
fn typing_jumps_to_a_value() {
    let mut rt = mount();
    click(&mut rt, "fm-input");
    key(&mut rt, Key::Text("high".into()));
    assert_eq!(
        live(&rt, "fm-jump-priority-high")
            .and_then(|e| e.label)
            .as_deref(),
        Some("Priority › High")
    );
    key(&mut rt, Key::Down);
    key(&mut rt, Key::Enter);
    assert_eq!(rt.state.picked, [pair("tag", "highway")]);
    key(&mut rt, Key::Text("zzz".into()));
    assert!(rt
        .elements()
        .iter()
        .any(|e| e.text.as_deref() == Some("No matches.")));
}
