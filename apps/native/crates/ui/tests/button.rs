//! The button: variants and sizes from the control rungs, a press from the pointer, Space and
//! Enter firing once, disabled answering nothing, the toggle fill, icon buttons named and square.

use moduo_tokens::{Appearance, Token};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{Button, ButtonSize, ButtonVariant, IconButton, IconButtonSize};
use moduo_ui::rune::{self, Cx, El, Env, Key, KeyEvent, Mods, Runtime};
use moduo_ui::theme;

const VARIANTS: [&str; 6] = [
    "v-default",
    "v-secondary",
    "v-outline",
    "v-ghost",
    "v-destructive",
    "v-link",
];
const SIZES: [&str; 4] = ["size-sm", "size-md", "size-lg", "size-icon"];

fn all(_: &(), _: &mut Cx<()>) -> El {
    let mut col = rune::col().items_start();
    for (i, variant) in ButtonVariant::ALL.iter().enumerate() {
        col = col.child(
            Button::new("Save")
                .variant(*variant)
                .key(VARIANTS[i])
                .build(),
        );
    }
    for (i, size) in ButtonSize::ALL.iter().enumerate() {
        let b = if *size == ButtonSize::Icon {
            Button::icon_only(IconName::Plus, "Add")
        } else {
            Button::new("Save").size(*size)
        };
        col = col.child(b.key(SIZES[i]).build());
    }
    col.child(Button::new("Saving").loading(true).key("loading").build())
        .child(Button::new("Saving").key("idle").build())
        .child(
            IconButton::new(IconName::Plus, "Add task")
                .key("icon-sm")
                .build(),
        )
        .child(
            IconButton::new(IconName::Plus, "Search")
                .hint("⌘K")
                .size(IconButtonSize::Md)
                .key("icon-md")
                .build(),
        )
}

fn rect<S: 'static>(rt: &Runtime<S>, key: &str) -> [f32; 4] {
    rt.presented(key)
        .unwrap_or_else(|| panic!("{key} drew nothing"))
        .0
}

#[test]
fn renders_every_variant_and_size() {
    for density in ["comfortable", "dense"] {
        theme::set_appearance(Appearance::default().with("density", density));
        let mut rt = Runtime::new((), all, (800.0, 900.0), Env::new(true, 2.0));
        rt.frame(0.0);
        for name in VARIANTS {
            let r = rect(&rt, name);
            assert!(r[2] > 0.0 && r[3] > 0.0, "{name} drew nothing");
        }
        let (sm, md, lg) = (
            theme::px(Token::CtrlHSm),
            theme::px(Token::CtrlH),
            theme::px(Token::CtrlHLg),
        );
        assert_eq!(rect(&rt, "size-sm")[3], sm);
        assert_eq!(rect(&rt, "size-md")[3], md);
        assert_eq!(rect(&rt, "size-lg")[3], lg);
        let icon = rect(&rt, "size-icon");
        assert_eq!((icon[2], icon[3]), (md, md), "an icon button is square");
        let icon_sm = rect(&rt, "icon-sm");
        assert_eq!(
            (icon_sm[2], icon_sm[3]),
            (sm, sm),
            "the icon button's default rung is sm"
        );
        assert_eq!(rect(&rt, "icon-md")[3], md);
        // Loading keeps the button's width: the label stays laid out.
        assert_eq!(rect(&rt, "loading")[2], rect(&rt, "idle")[2]);
    }
    theme::set_appearance(Appearance::default());
}

#[test]
fn an_icon_button_is_named_by_its_label_and_hint() {
    let mut rt = Runtime::new((), all, (800.0, 900.0), Env::new(true, 2.0));
    rt.frame(0.0);
    let els = rt.elements();
    let find = |k: &str| els.iter().find(|e| e.key.as_deref() == Some(k)).unwrap();
    assert_eq!(find("icon-sm").role, "button");
    assert_eq!(find("icon-sm").label.as_deref(), Some("Add task"));
    assert_eq!(find("icon-md").label.as_deref(), Some("Search (⌘K)"));
    assert!(find("icon-sm")
        .help
        .as_deref()
        .is_some_and(|h| h.contains("Add task")));
}

struct Counter {
    presses: u32,
    disabled: bool,
}

fn counter(s: &Counter, _: &mut Cx<Counter>) -> El {
    rune::col().child(
        Button::new("Count")
            .key("count")
            .disabled(s.disabled)
            .on_press(|s: &mut Counter| s.presses += 1)
            .build(),
    )
}

fn key(rt: &mut Runtime<Counter>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
}

#[test]
fn a_click_space_and_enter_fire_once_each() {
    let mut rt = Runtime::new(
        Counter {
            presses: 0,
            disabled: false,
        },
        counter,
        (400.0, 200.0),
        Env::new(true, 2.0),
    );
    rt.frame(0.0);
    rt.click("count");
    assert_eq!(rt.state.presses, 1, "a click fires once");
    key(&mut rt, Key::Text(" ".into()));
    assert_eq!(rt.state.presses, 2, "space fires once");
    key(&mut rt, Key::Enter);
    assert_eq!(rt.state.presses, 3, "enter fires once");
}

#[test]
fn disabled_ignores_press_and_keys() {
    let mut rt = Runtime::new(
        Counter {
            presses: 0,
            disabled: true,
        },
        counter,
        (400.0, 200.0),
        Env::new(true, 2.0),
    );
    rt.frame(0.0);
    rt.click("count");
    key(&mut rt, Key::Tab);
    key(&mut rt, Key::Text(" ".into()));
    key(&mut rt, Key::Enter);
    assert_eq!(rt.state.presses, 0);
    let els = rt.elements();
    let b = els
        .iter()
        .find(|e| e.key.as_deref() == Some("count"))
        .unwrap();
    assert!(!b.focusable, "a disabled button is no Tab stop");
}

#[test]
fn a_button_inside_a_pressable_row_does_not_press_the_row() {
    #[derive(Default)]
    struct S {
        row: u32,
        button: u32,
    }
    fn view(_: &S, _: &mut Cx<S>) -> El {
        rune::row()
            .key("row")
            .padding(moduo_ui::sp(4.))
            .on_press(|s: &mut S| s.row += 1)
            .child(
                Button::new("Go")
                    .key("go")
                    .on_press(|s: &mut S| s.button += 1)
                    .build(),
            )
    }
    let mut rt = Runtime::new(S::default(), view, (400.0, 200.0), Env::new(true, 2.0));
    rt.frame(0.0);
    rt.click("go");
    assert_eq!((rt.state.button, rt.state.row), (1, 0));
}

#[test]
fn pressed_shows_the_toggle_fill() {
    let active = theme::c(Token::StateActive);
    for variant in [ButtonVariant::Outline, ButtonVariant::Ghost] {
        assert_eq!(
            Button::fill(variant, false),
            None,
            "{variant:?} rests transparent"
        );
        assert_eq!(
            Button::fill(variant, true),
            Some(active),
            "{variant:?} pressed"
        );
    }
    assert_eq!(
        Button::fill(ButtonVariant::Default, false),
        Some(theme::c(Token::Primary))
    );
}

#[test]
fn a_toggle_and_a_key_hint_are_found_and_named() {
    fn view(_: &(), _: &mut Cx<()>) -> El {
        rune::col()
            .child(
                Button::new("Bold")
                    .variant(ButtonVariant::Outline)
                    .pressed(true)
                    .key("bold")
                    .build(),
            )
            .child(
                Button::new("Done")
                    .key_hint("done-key", "⏎")
                    .key("done")
                    .build(),
            )
            .child(Button::new("Filter").count("3").key("filter").build())
    }
    let mut rt = Runtime::new((), view, (400.0, 300.0), Env::new(true, 2.0));
    rt.frame(0.0);
    let els = rt.elements();
    let find = |k: &str| els.iter().find(|e| e.key.as_deref() == Some(k)).unwrap();
    assert_eq!(find("bold").fill, theme::c(Token::StateActive));
    assert_eq!(find("done-key").label.as_deref(), Some("⏎"));
    assert_eq!(find("filter").label.as_deref(), Some("Filter 3"));
    assert!(rt.a11y_json().contains("Bold"));
}
