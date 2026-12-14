//! Focus (TH-2, themes calls 16, 17, 21, 22, 32): the ring shows when focus came from the
//! keyboard, not from a press, at full strength; a filled control lays an inner gap in the panel
//! colour under it; a field marks focus with a full-strength 1 px edge. Ports
//! `focus-ring.test.ts`, `field-shell.test.ts`, the Switch's `--control-track`, the eyebrow's
//! tertiary tones and the selection steps from tokens.test.ts.

use moduo_tokens::{Appearance, Token, Tokens};
use moduo_ui::primitives::{
    Button, ButtonVariant, Checkbox, CompleteToggle, Eyebrow, EyebrowTone, FieldVariant, Switch,
    TextField, TextFieldState,
};
use moduo_ui::rune::{self, Color, Cx, El, ElementInfo, Env, Key, KeyEvent, Mods, Runtime};
use moduo_ui::{focus, theme};

fn view(_: &(), _: &mut Cx<()>) -> El {
    rune::row()
        .child(
            focus::ring(rune::el().key("before").size(40.0, 40.0).focusable(true)), // design-literal: test box
        )
        .child(
            focus::ring(rune::el().key("field").size(40.0, 40.0).focusable(true)), // design-literal: test box
        )
}

fn find<S>(rt: &Runtime<S>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key))
}

fn ring(rt: &Runtime<()>, key: &str) -> (bool, bool) {
    let e = find(rt, key).unwrap();
    (e.focused, e.focus_visible)
}

fn same(a: Color, b: Color) -> bool {
    (a.r - b.r).abs() < 1e-3
        && (a.g - b.g).abs() < 1e-3
        && (a.b - b.b).abs() < 1e-3
        && (a.a - b.a).abs() < 1e-3
}

#[test]
fn the_ring_shows_on_tab_not_on_click() {
    let mut rt = Runtime::new((), view, (200.0, 100.0), Env::new(true, 2.0));
    rt.set_full_keyboard_access(true);
    rt.frame(0.0);

    // Focus arrives from the keyboard: the ring shows.
    rt.click("before");
    rt.frame(0.0);
    rt.key(KeyEvent {
        key: Key::Tab,
        mods: Mods::default(),
    });
    rt.frame(0.0);
    assert_eq!(ring(&rt, "field"), (true, true), "no ring after a key");

    // The same element pressed with the pointer: focused, no ring.
    rt.click("before");
    rt.frame(0.0);
    rt.click("field");
    rt.frame(0.0);
    assert_eq!(ring(&rt, "field"), (true, false), "a ring after a click");
}

#[test]
fn the_ring_and_the_field_edge_are_the_ring_token_at_full_strength() {
    // `focus-ring.test.ts`: no ring-ring/ or border-ring/ anywhere.
    let full = theme::c(Token::Ring);
    assert!(same(focus::ring_color(), full), "a faded ring");
    assert!(same(focus::edge_color(), full), "a faded field edge");
    assert!(same(focus::ring_shadow().color, full));
    assert_eq!(focus::ring_shadow().spread, focus::RING_WIDTH);
    assert_eq!(focus::RING_WIDTH, 2.0, "ring-2");
    assert_eq!(focus::EDGE_WIDTH, 1.0, "a 1 px field edge");
    let gap = focus::inner_gap_shadow();
    assert!(gap.inset && gap.spread == focus::GAP_WIDTH);
    assert!(
        same(gap.color, theme::c(Token::Card)),
        "the gap is the panel colour"
    );
}

struct Filled {
    on: bool,
}

fn filled(s: &Filled, _: &mut Cx<Filled>) -> El {
    rune::col()
        .gap(8.0) // design-literal: test layout
        .child(Button::new("Save").key("primary").build())
        .child(
            Button::new("Delete")
                .key("destructive")
                .variant(ButtonVariant::Destructive)
                .build(),
        )
        .child(
            Button::new("Cancel")
                .key("outline")
                .variant(ButtonVariant::Outline)
                .build(),
        )
        .child(
            Button::new("Later")
                .key("ghost")
                .variant(ButtonVariant::Ghost)
                .build(),
        )
        .child(Checkbox::new("cb-on", s.on).build())
        .child(Checkbox::new("cb-off", !s.on).build())
        .child(Switch::new("sw-on", s.on).build())
        .child(Switch::new("sw-off", !s.on).build())
        .child(CompleteToggle::new("done", s.on).build())
        .child(CompleteToggle::new("open", !s.on).build())
}

#[test]
fn every_filled_control_lays_an_inner_gap_under_the_ring() {
    // `focus-ring.test.ts`: primary and destructive buttons, a checked checkbox or switch and
    // the done toggle carry the gap; outline, ghost and unfilled states do not.
    let mut rt = Runtime::new(
        Filled { on: true },
        filled,
        (300.0, 600.0),
        Env::new(true, 2.0),
    );
    rt.frame(0.0);
    for key in ["primary", "destructive", "cb-on", "sw-on", "done"] {
        let gap = find(&rt, &focus::gap_key(key)).unwrap_or_else(|| panic!("{key}: no gap"));
        let host = find(&rt, if key == "done" { "done-circle" } else { key }).unwrap();
        assert_eq!(gap.rect, host.rect, "{key}: the gap covers its control");
    }
    for key in ["outline", "ghost", "cb-off", "sw-off", "open"] {
        assert!(
            find(&rt, &focus::gap_key(key)).is_none(),
            "{key}: a gap on an unfilled control"
        );
    }
}

#[test]
fn an_off_switch_sits_on_the_control_track() {
    // Themes call 16: `data-[state=unchecked]:bg-control-track`, not the well.
    let rt = Runtime::new(
        Filled { on: true },
        filled,
        (300.0, 600.0),
        Env::new(true, 2.0),
    );
    let mut rt = rt;
    rt.frame(0.0);
    let off = find(&rt, "sw-off").unwrap();
    assert!(same(off.fill, theme::c(Token::ControlTrack)), "off track");
    assert!(!same(off.fill, theme::c(Token::Muted)));
    let on = find(&rt, "sw-on").unwrap();
    assert!(same(on.fill, theme::c(Token::Primary)), "on track");
}

#[derive(Default)]
struct Fields {
    filled: TextFieldState,
    bare: TextFieldState,
}

fn fields(s: &Fields, _: &mut Cx<Fields>) -> El {
    rune::col()
        .w(256.0) // design-literal: test layout (w-64)
        .child(TextField::new("filled", &s.filled, |s: &mut Fields| &mut s.filled).build())
        .child(
            TextField::new("bare", &s.bare, |s: &mut Fields| &mut s.bare)
                .variant(FieldVariant::Bare)
                .build(),
        )
}

#[test]
fn a_field_marks_focus_on_its_edge_and_a_frameless_one_draws_nothing() {
    // `field-shell.test.ts`: filled is `focus-visible:border-ring`; bare has no focus classes.
    let mut rt = Runtime::new(
        Fields::default(),
        fields,
        (400.0, 300.0),
        Env::new(true, 2.0),
    );
    rt.frame(0.0);
    let edge = |rt: &Runtime<Fields>, k: &str| find(rt, k).unwrap().border_color;
    let rest = edge(&rt, "filled-shell").expect("a filled field has an edge");
    assert!(same(rest, theme::c(Token::Border)), "the edge at rest");

    rt.click("filled");
    rt.frame(0.0);
    let focused = edge(&rt, "filled-shell").expect("still edged");
    assert!(
        same(focused, theme::c(Token::Ring)),
        "a full-strength focus edge"
    );

    rt.click("bare");
    rt.frame(0.0);
    assert!(rt.state.bare.edit.focused, "the bare field took focus");
    let bare = find(&rt, "bare-shell").unwrap();
    assert!(
        bare.border_color.is_none(),
        "a frameless field draws no edge"
    );
}

#[test]
fn quiet_eyebrows_sit_on_the_tertiary_text_level() {
    // `eyebrow.test.tsx`: muted and tag are `text-subtle-foreground`, never a /70 fade.
    let rt_view = |_: &(), _: &mut Cx<()>| -> El {
        rune::col()
            .child(Eyebrow::new("a").key("default").build())
            .child(
                Eyebrow::new("b")
                    .tone(EyebrowTone::Muted)
                    .key("muted")
                    .build(),
            )
            .child(Eyebrow::new("c").tone(EyebrowTone::Tag).key("tag").build())
    };
    let mut rt = Runtime::new((), rt_view, (200.0, 200.0), Env::new(true, 2.0));
    rt.frame(0.0);
    let ink = |k: &str| find(&rt, k).unwrap().text_color.unwrap();
    assert!(same(ink("muted"), theme::c(Token::SubtleForeground)));
    assert!(same(ink("tag"), theme::c(Token::SubtleForeground)));
    assert!(same(ink("default"), theme::c(Token::MutedForeground)));
}

#[test]
fn selection_steps_follow_the_surface_and_accent() {
    // tokens.test.ts / theme-model STATE_ALPHA: selected 13% on dark, 18% on Light (16% with Mono,
    // themes call 32); hovering a selected item 24% on Light.
    let tokens = Tokens::load();
    let alpha = |a: &Appearance, t: Token| tokens.resolve(a).color(t).expect("a colour").a;
    let light = Appearance::default().with("theme", "light");
    let near = |x: f32, want: f32, what: &str| assert!((x - want).abs() < 0.006, "{what}: {x}");
    near(
        alpha(&light.clone().with("accent", "mono"), Token::StateSelected),
        0.16,
        "Light Mono selected",
    );
    near(
        alpha(&light.clone().with("accent", "blue"), Token::StateSelected),
        0.18,
        "Light blue selected",
    );
    near(
        alpha(
            &light.clone().with("accent", "mono"),
            Token::StateSelectedHover,
        ),
        0.24,
        "Light selected hover",
    );
}
