//! NF-10 tooltips: Moduo's look on Rune's help tooltips, shown after the delay; an icon button's
//! label is its tooltip and its accessible name.

use crate::overlay_support;

use std::time::Duration;

use moduo_ui::icon::IconName;
use moduo_ui::primitives::{root, Button, IconButton, Overlays, TOOLTIP_DELAY};
use moduo_ui::rune::{self, Cx, El, Env, Runtime};
use overlay_support::*;

struct App;

fn view(_: &App, cx: &mut Cx<App>) -> El {
    let ov = Overlays::new(cx);
    let body = rune::row()
        .gap(16.0)
        .padding(16.0)
        .child(
            Button::new("Save")
                .key("save")
                .tooltip("Save the task")
                .build(),
        )
        .child(
            IconButton::new(IconName::Plus, "Add a task")
                .key("add")
                .build(),
        )
        .child(rune::el().key("away").w(32.0).h(32.0));
    root(body, ov)
}

fn mount() -> Runtime<App> {
    let mut rt = Runtime::new(App, view, (1024.0, 700.0), Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

/// Runs frames for `d` of the window's clock.
fn wait(rt: &mut Runtime<App>, d: Duration) {
    let frames = (d.as_secs_f64() * 60.0).ceil() as usize;
    for _ in 0..frames {
        rt.frame(1.0 / 60.0);
    }
}

#[test]
fn opens_after_the_delay() {
    assert_eq!(TOOLTIP_DELAY, Duration::from_millis(150));
    let mut rt = mount();
    hover(&mut rt, "save");
    assert!(rt.help_tooltip().is_none(), "not before the delay");
    wait(&mut rt, TOOLTIP_DELAY + Duration::from_millis(50));
    assert_eq!(
        rt.help_tooltip().map(|(t, _)| t.to_string()).as_deref(),
        Some("Save the task"),
        "after the delay"
    );
}

#[test]
fn the_icon_buttons_label_is_its_tooltip_and_accessible_name() {
    let mut rt = mount();
    let label = live(&rt, "add").and_then(|e| e.label);
    assert_eq!(label.as_deref(), Some("Add a task"));
    hover(&mut rt, "add");
    wait(&mut rt, TOOLTIP_DELAY + Duration::from_millis(50));
    assert_eq!(
        rt.help_tooltip().map(|(t, _)| t.to_string()).as_deref(),
        Some("Add a task")
    );
}
