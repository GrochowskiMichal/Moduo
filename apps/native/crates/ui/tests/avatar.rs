//! NF-18 avatars: the web app's hue for an id, initials when there is no picture, group overflow,
//! team letters, presence words; and the task glyphs built on them.

use moduo_tokens::Token;
use moduo_ui::primitives::{
    avatar_hue, initials_of, team_letters_of, AppAvatar, AppKind, AssigneeAvatar, AvatarGroup,
    AvatarSize, EnergyIcon, PersonAvatar, Presence, PresenceBadge, PriorityIcon, StatusGlyph,
    StatusIcon, TeamMark,
};
use moduo_ui::rune::{self, Cx, El, Env, Runtime};
use moduo_ui::{sp, theme};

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
    assert_eq!(
        TeamMark::new("Design").letters(" qa ").shown_letters(),
        "QA"
    );
}

fn harness(_: &(), _: &mut Cx<()>) -> El {
    rune::row()
        .gap(sp(4.))
        .child(
            PersonAvatar::new("pa", Some("Anna Kowalska".into()))
                .id_key("u-1")
                // A picture that never loaded: empty pixels.
                .photo(rune::Pixels::new())
                .build(),
        )
        .child(
            PersonAvatar::new("nobody", None)
                .size(AvatarSize::Lg)
                .build(),
        )
        .child(
            AvatarGroup::new("grp")
                .max(3)
                .children((0..5).map(|i| {
                    PersonAvatar::new(format!("m{i}"), Some(format!("Person {i}"))).build()
                }))
                .build(),
        )
        .child(
            rune::el()
                .key("with-presence")
                .child(
                    PersonAvatar::new("pp", Some("Mike".into()))
                        .size(AvatarSize::Lg)
                        .build(),
                )
                .child(PresenceBadge::new(Presence::DoNotDisturb).build()),
        )
        .child(
            AppAvatar::new(AppKind::Moduo)
                .size(AvatarSize::Default)
                .build(),
        )
        .child(TeamMark::new("Design").key("team").build())
        .child(
            AssigneeAvatar::new("assignee")
                .person("u-2", "", None)
                .build(),
        )
        .child(
            StatusIcon::new(StatusGlyph::Done)
                .key("status")
                .label("Done")
                .build(),
        )
        .child(PriorityIcon::new(2).key("priority").build())
        .child(EnergyIcon::new(9).key("energy").build())
}

fn find(rt: &Runtime<()>, key: &str) -> rune::ElementInfo {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key))
        .unwrap_or_else(|| panic!("no {key}"))
}

fn mount() -> Runtime<()> {
    let mut rt = Runtime::new((), harness, (900.0, 200.0), Env::new(true, 2.0));
    rt.frame(0.0);
    rt
}

#[test]
fn falls_back_to_initials_when_the_image_fails() {
    let rt = mount();
    let initials = find(&rt, "pa-initials");
    assert_eq!(initials.label.as_deref(), Some("AK"));
    let r = rt.presented("pa-initials").unwrap().0;
    let side = theme::px(Token::Icon);
    assert_eq!((r[2], r[3]), (side, side), "the initials fill the avatar");
}

#[test]
fn a_group_shows_the_overflow_count() {
    let rt = mount();
    assert!(
        rt.presented("m0").is_some() && rt.presented("m2").is_some(),
        "the first three show"
    );
    assert!(rt.presented("m3").is_none(), "the rest fold into the count");
    assert_eq!(find(&rt, "grp-count").label.as_deref(), Some("+2"));
}

#[test]
fn presence_is_named_and_offline_says_nothing() {
    let rt = mount();
    assert!(rt
        .elements()
        .iter()
        .any(|e| e.role == "img" && e.label.as_deref() == Some("Do not disturb")));
    assert_eq!(Presence::Offline.words(), "");
}

#[test]
fn glyphs_and_assignees_draw_on_the_icon_rung() {
    let rt = mount();
    let icon = theme::px(Token::IconSm);
    for key in ["status", "priority", "energy"] {
        let r = rt.presented(key).unwrap().0;
        assert_eq!((r[2], r[3]), (icon, icon), "{key}");
    }
    assert_eq!(find(&rt, "status").label.as_deref(), Some("Done"));
    // A member with no name of their own reads "?", never "You".
    assert_eq!(find(&rt, "assignee-initials").label.as_deref(), Some("?"));
    assert_eq!(rt.presented("assignee").unwrap().0[2], sp(6.));
    assert_eq!(rt.presented("team").unwrap().0[2], theme::px(Token::Icon));
}
