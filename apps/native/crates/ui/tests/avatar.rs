//! NF-18 avatars: the web app's hue for an id, initials when there is no picture, group overflow.

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::gpui::{self, div, prelude::*, Context, TestAppContext, Window};
use moduo_ui::primitives::{avatar_hue, initials_of, team_letters_of, AvatarGroup, PersonAvatar};

/// `avatarHue` (avatar.tsx) run on these ids in Bun, 2026-11-28.
const VECTORS: [(&str, &str); 10] = [
    ("", "green"),
    ("a", "teal"),
    ("Anna Kowalska", "teal"),
    ("9b2c6a1e-3f4d-4e5a-8b7c-1d2e3f4a5b6c", "amber"),
    ("maciej@moduo.app", "green"),
    ("Zoë", "green"),
    ("Łukasz", "teal"),
    ("team-design", "pink"),
    ("00000000-0000-0000-0000-000000000000", "violet"),
    ("Mike", "green"),
];

#[test]
fn the_hue_for_an_id_equals_the_web_apps() {
    for (id, hue) in VECTORS {
        assert_eq!(avatar_hue(id).name(), hue, "avatarHue({id:?})");
    }
    assert_eq!(initials_of("Maciej Grzywacz"), "MG");
    assert_eq!(initials_of("Mike"), "MI");
    assert_eq!(initials_of("maciej.grzywacz@moduo.app"), "MG");
    assert_eq!(initials_of("  "), "?");
    assert_eq!(team_letters_of("Customer success"), "CS");
    assert_eq!(team_letters_of("Design"), "DS");
}

struct Harness;

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .gap_4()
            .child(
                PersonAvatar::new("pa", Some("Anna Kowalska".into()))
                    .id_key("u-1")
                    .src("/nonexistent/moduo-avatar.png"),
            )
            .child(AvatarGroup::new("grp").max(3).children(
                (0..5).map(|i| {
                    PersonAvatar::new(format!("m{i}"), Some(format!("Person {i}").into()))
                }),
            ))
    }
}

fn mount(cx: &mut TestAppContext) -> AnyWindowHandle {
    cx.update(moduo_ui::init);
    let window = cx.add_window(|_, _| Harness);
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    window.into()
}

fn visible(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> bool {
    cx.update_window(h, move |_, window, cx| {
        window.render_frame(cx);
        window.try_find(id).is_some_and(|s| s.visible())
    })
    .unwrap()
}

#[gpui::test]
fn falls_back_to_initials_when_the_image_fails(cx: &mut TestAppContext) {
    let h = mount(cx);
    cx.run_until_parked();
    assert!(
        visible(cx, h, "pa-initials"),
        "the initials stand in for a picture that failed"
    );
    let label = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            window.find("pa-initials").label().map(|l| l.to_string())
        })
        .unwrap();
    assert_eq!(label.as_deref(), Some("AK"));
}

#[gpui::test]
fn a_group_shows_the_overflow_count(cx: &mut TestAppContext) {
    let h = mount(cx);
    assert!(
        visible(cx, h, "m0") && visible(cx, h, "m2"),
        "the first three show"
    );
    assert!(!visible(cx, h, "m3"), "the rest fold into the count");
    let label = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            window.find("grp-count").label().map(|l| l.to_string())
        })
        .unwrap();
    assert_eq!(label.as_deref(), Some("+2"));
}
