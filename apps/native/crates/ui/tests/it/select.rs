//! NF-13 Select: a list under its trigger, typeahead, the check on the chosen item.

use crate::overlay_support;

use moduo_ui::primitives::{root, MenuState, Overlays, Select};
use moduo_ui::rune::{self, Cx, El, Env, Key, Runtime};
use overlay_support::*;

struct App {
    value: String,
    menu: MenuState,
}

fn view(s: &App, cx: &mut Cx<App>) -> El {
    let mut ov = Overlays::new(cx);
    let select = Select::new("fruit", s.value.clone(), &s.menu, |s: &mut App| &mut s.menu)
        .full_width()
        .option("apple", "Apple")
        .option("banana", "Banana")
        .option("cherry", "Cherry")
        .on_change(|s: &mut App, v| s.value = v.to_string())
        .build(&mut ov);
    root(
        rune::col()
            .padding(16.0)
            .child(rune::col().w(300.0).child(select)),
        ov,
    )
}

fn mount(start: &str) -> Runtime<App> {
    let app = App {
        value: start.into(),
        menu: MenuState::default(),
    };
    let mut rt = Runtime::new(app, view, (1024.0, 700.0), Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

#[test]
fn opens_under_the_trigger_at_least_as_wide() {
    let mut rt = mount("apple");
    click(&mut rt, "fruit");
    assert!(is_open(&rt, "fruit-menu"));
    let t = rect(&rt, "fruit");
    let m = rect(&rt, "fruit-menu");
    assert!((m[0] - t[0]).abs() <= 1.0, "{m:?} is not aligned to {t:?}");
    assert!(m[1] >= t[1] + t[3], "the list opens under the trigger");
    assert!(
        m[2] >= t[2] - 1.0,
        "the list is at least as wide as the trigger"
    );
}

#[test]
fn typeahead_picks() {
    let mut rt = mount("apple");
    click(&mut rt, "fruit");
    type_text(&mut rt, "b");
    key(&mut rt, Key::Enter);
    assert_eq!(rt.state.value, "banana", "typing jumps, Enter picks");
    assert!(!is_open(&rt, "fruit-menu"), "picking closes the list");
    let label = live(&rt, "fruit").and_then(|e| e.label);
    assert!(
        label.is_some_and(|l| l.contains("Banana")),
        "the trigger shows the choice"
    );
}

#[test]
fn the_chosen_item_carries_the_check() {
    let mut rt = mount("cherry");
    click(&mut rt, "fruit");
    assert_eq!(
        (checked(&rt, "fruit-apple"), checked(&rt, "fruit-cherry")),
        (Some(false), Some(true)),
        "only the chosen item is checked"
    );
    assert!(
        highlighted(&rt, "fruit-cherry"),
        "and it is highlighted when the list opens"
    );
}
