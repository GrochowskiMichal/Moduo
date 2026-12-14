//! NF-21 DisplayMenu: the trigger compacts to an icon when its container is narrow.

use crate::overlay_support;

use moduo_ui::primitives::{root, DisplayMenu, DisplayMenuState, DisplayRow, Overlays};
use moduo_ui::rune::{self, Cx, El, Env, Runtime};
use overlay_support::*;

#[derive(Default)]
struct App {
    wide: DisplayMenuState,
    narrow: DisplayMenuState,
}

fn view(s: &App, cx: &mut Cx<App>) -> El {
    let mut ov = Overlays::new(cx);
    let row = || DisplayRow::new("Group by", rune::text("Status")).build();
    let wide = DisplayMenu::new("wide", &s.wide, |s: &mut App| &mut s.wide)
        .content(row())
        .build(&mut ov);
    let narrow = DisplayMenu::new("narrow", &s.narrow, |s: &mut App| &mut s.narrow)
        .content(row())
        .build(&mut ov);
    let body = rune::col()
        .child(rune::row().w(600.0).child(wide))
        .child(rune::row().w(100.0).child(narrow));
    root(body, ov)
}

#[test]
fn compacts_when_narrow() {
    let mut rt = Runtime::new(App::default(), view, (1024.0, 700.0), Env::new(true, 2.0));
    settle(&mut rt);
    let [_, _, w, h] = rect(&rt, "wide");
    assert!(w > h * 1.5, "wide: icon and label");
    let [_, _, w, h] = rect(&rt, "narrow");
    assert!(
        (w - h).abs() < 0.5,
        "narrow: a square icon button ({w}x{h})"
    );
    click(&mut rt, "narrow");
    assert!(
        is_open(&rt, "narrow-popover-surface"),
        "and still opens the menu"
    );
}
