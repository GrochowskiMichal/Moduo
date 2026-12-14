//! NF-15, LC-4 toasts: a host at the bottom centre (above the bottom bar where there is one), two
//! at once stacked upward, timed, with an action; pressable over dialogs (`sonner.test.tsx`).

use crate::overlay_support;

use std::time::Duration;

use moduo_ui::primitives::{
    root, Button, Dialog, Overlays, Toast, ToastPlace, Toasts, TOAST_DURATION, UNDO_TOAST_DURATION,
};
use moduo_ui::rune::{self, Cx, El, Env, Runtime, Tx};
use overlay_support::*;

#[derive(Default)]
struct App {
    dialog: bool,
    toasts: Toasts<App>,
    undone: u32,
}

fn view(s: &App, cx: &mut Cx<App>) -> El {
    let mut ov = Overlays::new(cx);
    if s.dialog {
        Dialog::new("dlg")
            .title("Edit")
            .on_close(|s: &mut App| s.dialog = false)
            .build(&mut ov);
    }
    ov.toasts(&s.toasts, |s| &mut s.toasts);
    let body = rune::col()
        .gap(8.0)
        .child(
            Button::new("Open")
                .key("open")
                .on_press(|s: &mut App| s.dialog = true)
                .build(),
        )
        .child(Button::new("Elsewhere").key("elsewhere").build());
    root(body, ov)
}

fn poll(s: &mut App, clock: f64, tx: &mut Tx) -> bool {
    s.toasts.poll(clock, tx)
}

fn mount() -> Runtime<App> {
    let mut rt = Runtime::new(App::default(), view, (1024.0, 700.0), Env::new(true, 2.0));
    rt.poll = Some(poll);
    settle(&mut rt);
    rt
}

fn show(rt: &mut Runtime<App>, t: Toast<App>) {
    rt.update(move |s, _| {
        s.toasts.show(t);
    });
    rt.frame(1.0 / 60.0);
}

/// Runs frames for `d` of the window's clock.
fn wait(rt: &mut Runtime<App>, d: Duration) {
    let frames = (d.as_secs_f64() * 60.0).ceil() as usize;
    for _ in 0..frames {
        rt.frame(1.0 / 60.0);
    }
}

#[test]
fn a_toast_press_over_a_dialog_reaches_the_toast_and_keeps_the_dialog() {
    let mut rt = mount();
    click(&mut rt, "open");
    assert!(is_open(&rt, "dlg"));
    show(
        &mut rt,
        Toast::new("Task deleted")
            .id("t1")
            .action("Undo", |s: &mut App| s.undone += 1),
    );
    settle(&mut rt);
    assert!(is_open(&rt, "t1"), "the toast shows over the dialog");
    click(&mut rt, "t1-action");
    assert_eq!(rt.state.undone, 1, "the press reaches the toast");
    assert!(is_open(&rt, "dlg"), "and does not close the dialog");
}

#[test]
fn toasts_stack_newest_on_top_and_leave_after_their_time() {
    let mut rt = mount();
    show(&mut rt, Toast::new("First").id("t1"));
    wait(&mut rt, Duration::from_secs(1));
    show(&mut rt, Toast::new("Second").id("t2"));
    settle(&mut rt);
    let a = rect(&rt, "t1");
    let b = rect(&rt, "t2");
    assert!(
        (b[0] + b[2] / 2.0 - 512.0).abs() < 1.0,
        "the host sits at the centre"
    );
    assert!(
        (700.0 - (b[1] + b[3]) - 16.0).abs() < 1.0,
        "16 px up from the window's edge without a bar"
    );
    assert!(
        b[1] > a[1],
        "the newest sits nearest the corner, older ones above"
    );

    // Two seconds have passed (one, then the settle); the first has about one left.
    wait(&mut rt, TOAST_DURATION - Duration::from_millis(2500));
    assert!(!is_open(&rt, "t1"), "the first leaves after its time");
    assert!(is_open(&rt, "t2"), "the second still has time left");
    wait(&mut rt, Duration::from_secs(2));
    assert!(!is_open(&rt, "t2"));
}

#[test]
fn hovering_pauses_the_timer() {
    let mut rt = mount();
    show(&mut rt, Toast::new("Saved").id("t1"));
    settle(&mut rt);
    hover(&mut rt, "t1");
    wait(&mut rt, TOAST_DURATION * 3);
    assert!(is_open(&rt, "t1"), "a hovered toast stays");
    hover(&mut rt, "elsewhere");
    wait(&mut rt, TOAST_DURATION + Duration::from_secs(1));
    assert!(
        !is_open(&rt, "t1"),
        "the clock runs again once the pointer leaves"
    );
}

#[test]
fn undo_runs_once_and_dismisses() {
    let mut rt = mount();
    let mut id = None;
    rt.update(|s, _| id = Some(s.toasts.undo("Task deleted", |s: &mut App| s.undone += 1)));
    settle(&mut rt);
    let id = id.unwrap();
    let action = format!("{}-action", id.element_id());
    assert!(is_open(&rt, &action), "Undo is the action");
    click(&mut rt, &action);
    assert_eq!(rt.state.undone, 1, "Undo ran");
    assert!(!is_open(&rt, &id.element_id()), "and the toast left");
    assert!(
        UNDO_TOAST_DURATION > TOAST_DURATION,
        "the undo window is the long one"
    );
}

#[derive(Default)]
struct Barred {
    toasts: Toasts<Barred>,
    under: bool,
}

fn barred_view(s: &Barred, cx: &mut Cx<Barred>) -> El {
    let mut ov = Overlays::new(cx);
    ov.toasts_at(
        &s.toasts,
        |s| &mut s.toasts,
        ToastPlace::AboveBar {
            under_surface: s.under,
        },
    );
    root(rune::el(), ov)
}

/// LC-4 (`sonner.test.tsx`): just above the bottom bar's centre, two at once, the newest nearest
/// the bar, 6 px apart.
#[test]
fn above_the_bar_two_show_and_the_newest_is_nearest_it() {
    let mut rt = Runtime::new(
        Barred::default(),
        barred_view,
        (1024.0, 700.0),
        Env::new(true, 2.0),
    );
    rt.frame(0.0);
    rt.update(|s, _| {
        for id in ["t1", "t2", "t3"] {
            s.toasts.show(Toast::new(id).id(id));
        }
    });
    for _ in 0..60 {
        rt.frame(1.0 / 60.0);
    }
    assert!(
        !is_open(&rt, "t1"),
        "a third pushes the oldest out of sight"
    );
    let (b, c) = (rect(&rt, "t2"), rect(&rt, "t3"));
    let bar_h = moduo_ui::theme::px(moduo_ui::Token::BarH);
    let gap = moduo_ui::theme::px(moduo_ui::Token::PanelGap);
    assert!(
        (700.0 - (c[1] + c[3]) - (bar_h + gap)).abs() < 1.0,
        "the newest sits just above the bar"
    );
    assert!(((c[1] - (b[1] + b[3])) - 6.0).abs() < 1.0, "6 px apart");
    assert!(
        (c[0] + c[2] / 2.0 - 512.0).abs() < 1.0,
        "over the bar's centre"
    );
}
