//! NF-11 the floating layer: a popover from a button, a second popover inside it, the trigger
//! placed at the bottom (it flips) and a window narrower than the surface (it stays inside).

use crate::overlay_support;

use moduo_ui::primitives::{root, Align, Button, Overlays, Popover, Side};
use moduo_ui::rune::{self, Cx, El, Env, Key, Runtime};
use overlay_support::*;

#[derive(Default)]
struct App {
    at_bottom: bool,
    wide: bool,
    outer: bool,
    inner: bool,
}

fn view(s: &App, cx: &mut Cx<App>) -> El {
    let mut ov = Overlays::new(cx);
    let mut nested = Overlays::default();
    let inner = Popover::new("inner", Button::new("More").key("open-inner").build())
        .open(s.inner)
        .on_open_change(|s: &mut App, open| s.inner = open)
        .content(rune::el().key("inner-content").w(128.0).h(64.0))
        .build(&mut nested);
    let content = rune::col()
        .key("content")
        .w(if s.wide { 1400.0 } else { 192.0 })
        .h(128.0)
        .child(inner);
    let popover = Popover::new("outer", Button::new("Open").key("open").build())
        .side(Side::Bottom)
        .align(Align::Start)
        .open(s.outer)
        .on_open_change(|s: &mut App, open| s.outer = open)
        .content(content)
        .nested(nested)
        .build(&mut ov);
    let mut body = rune::col().w_full().h_full();
    if s.at_bottom {
        body = body.justify_end();
    }
    root(body.child(rune::row().child(popover)), ov)
}

fn mount(at_bottom: bool) -> Runtime<App> {
    let app = App {
        at_bottom,
        ..App::default()
    };
    let mut rt = Runtime::new(app, view, (1024.0, 700.0), Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

#[test]
fn outside_press_closes_press_inside_does_not() {
    let mut rt = mount(false);
    click(&mut rt, "open");
    assert!(is_open(&rt, "content"), "the press opens it");
    click(&mut rt, "content");
    assert!(is_open(&rt, "content"), "a press inside keeps it");
    click_at(&mut rt, 1000.0, 680.0);
    assert!(!is_open(&rt, "content"), "a press outside closes it");
}

#[test]
fn esc_closes_the_top_surface_and_returns_focus() {
    let mut rt = mount(false);
    click(&mut rt, "open");
    assert!(is_open(&rt, "content"));
    key(&mut rt, Key::Escape);
    assert!(!is_open(&rt, "content"), "Esc closes it");
    assert!(focused(&rt, "open"), "focus is back on the trigger");
}

#[test]
fn nested_surfaces_close_innermost_first() {
    let mut rt = mount(false);
    click(&mut rt, "open");
    click(&mut rt, "open-inner");
    assert!(is_open(&rt, "inner-content"));
    key(&mut rt, Key::Escape);
    assert!(!is_open(&rt, "inner-content"), "the inner one closes first");
    assert!(is_open(&rt, "content"), "the outer one stays");
    key(&mut rt, Key::Escape);
    assert!(!is_open(&rt, "content"));
}

#[test]
fn flips_at_the_window_edge_and_stays_inside() {
    let mut rt = mount(true);
    click(&mut rt, "open");
    let content = rect(&rt, "content");
    let trigger = rect(&rt, "open");
    assert!(
        content[1] + content[3] <= 700.0,
        "{content:?} leaves the window"
    );
    assert!(
        content[1] + content[3] <= trigger[1],
        "with no room below, it opens above: {content:?} vs {trigger:?}"
    );
}

#[test]
fn a_surface_wider_than_the_window_stays_inside_it() {
    let mut rt = mount(false);
    rt.update(|s, _| s.wide = true);
    click(&mut rt, "open");
    let surface = rect(&rt, "outer-surface");
    assert!(
        surface[0] >= 0.0 && surface[0] + surface[2] <= 1024.0 + 0.5,
        "{surface:?} leaves the window"
    );
}
