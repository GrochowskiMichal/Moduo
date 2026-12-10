//! Avatars and chips (NF-18): every rung, hue, presence shape, chip size, shape and state.

use moduo_ui::primitives::{
    AppAvatar, AppKind, AvatarGroup, AvatarSize, Chip, ChipShape, ChipSize, MenuItem, MenuModel,
    MenuState, Overlays, PersonAvatar, PickerPill, Presence, PresenceBadge, TeamMark,
};
use moduo_ui::rune::{col, el, El};
use moduo_ui::IconName;

use crate::parts::{block, body, line, stack};
use crate::Gallery;

#[derive(Default)]
pub struct State {
    pub due: MenuState,
    pub priority: MenuState,
    pub who: bool,
    pub removed: u32,
}

/// The priority pill's menu, open.
pub fn scene_picker(s: &mut Gallery) {
    s.show("people");
    s.people.priority.open();
}

const PEOPLE: [&str; 6] = [
    "Anna Kowalska",
    "Maciej Grzywacz",
    "Mike",
    "Zoë Hart",
    "Łukasz Nowak",
    "Priya Shah",
];

pub fn view(s: &Gallery, overlays: &mut Overlays) -> El {
    let mut rungs = line();
    for (i, size) in AvatarSize::ALL.iter().enumerate() {
        rungs = rungs
            .child(
                PersonAvatar::new(format!("g-pa-{i}"), Some("Anna Kowalska".into()))
                    .size(*size)
                    .build(),
            )
            .child(
                TeamMark::new("Design")
                    .key(format!("g-tm-{i}"))
                    .size(if *size == AvatarSize::Feed {
                        AvatarSize::Default
                    } else {
                        *size
                    })
                    .build(),
            );
    }
    let mut hues = line();
    for (i, name) in PEOPLE.iter().enumerate() {
        hues = hues.child(
            PersonAvatar::new(format!("g-hue-{i}"), Some((*name).into()))
                .size(AvatarSize::Default)
                .build(),
        );
    }
    let others = line()
        .child(
            PersonAvatar::new("g-unassigned", None)
                .size(AvatarSize::Default)
                .build(),
        )
        .child(
            PersonAvatar::new("g-former", Some(String::new()))
                .size(AvatarSize::Default)
                .build(),
        )
        .child(
            AppAvatar::new(AppKind::App)
                .size(AvatarSize::Default)
                .build(),
        )
        .child(
            AppAvatar::new(AppKind::Moduo)
                .size(AvatarSize::Default)
                .build(),
        )
        .child(
            TeamMark::new("Customer success")
                .key("g-tm-cs")
                .size(AvatarSize::Default)
                .build(),
        )
        .child(
            TeamMark::new("Ops")
                .key("g-tm-ops")
                .letters("OP")
                .color("violet")
                .size(AvatarSize::Default)
                .build(),
        )
        .child(
            AvatarGroup::new("g-group")
                .max(3)
                .size(AvatarSize::Default)
                .children(PEOPLE.iter().enumerate().map(|(i, n)| {
                    PersonAvatar::new(format!("g-grp-{i}"), Some((*n).into()))
                        .size(AvatarSize::Default)
                        .build()
                }))
                .build(),
        );
    let mut presence = line();
    for (i, state) in Presence::ALL.iter().enumerate() {
        presence = presence.child(
            col()
                .gap(moduo_ui::sp(1.0))
                .child(
                    el().child(
                        PersonAvatar::new(
                            format!("g-pr-{i}"),
                            Some(PEOPLE[i % PEOPLE.len()].into()),
                        )
                        .size(AvatarSize::Lg)
                        .build(),
                    )
                    .child(PresenceBadge::new(*state).large(true).build()),
                )
                .child(body(state.words())),
        );
    }
    let mut chips = stack();
    for (si, size) in [ChipSize::Sm, ChipSize::Xs].iter().enumerate() {
        let mut row = line();
        for (hi, shape) in [ChipShape::Md, ChipShape::Full].iter().enumerate() {
            let key = format!("g-chip-{si}-{hi}");
            row = row
                .child(
                    Chip::new(format!("{key}-rest"), "Design")
                        .size(*size)
                        .shape(*shape)
                        .build(),
                )
                .child(
                    Chip::new(format!("{key}-active"), "Launch")
                        .size(*size)
                        .shape(*shape)
                        .active(true)
                        .icon(IconName::Circle)
                        .build(),
                )
                .child(
                    Chip::new(format!("{key}-x"), "Removable")
                        .size(*size)
                        .shape(*shape)
                        .on_remove(|s: &mut Gallery| s.people.removed += 1)
                        .build(),
                )
                .child(
                    Chip::new(format!("{key}-btn"), "Filter")
                        .size(*size)
                        .shape(*shape)
                        .on_click(|_: &mut Gallery| {})
                        .build(),
                );
        }
        chips = chips.child(row);
    }
    let p = &s.people;
    let pills = line()
        .child(PickerPill::new("g-pill-due", "Due", None).menu(
            MenuModel::new(vec![
                MenuItem::action("g-today", "Today"),
                MenuItem::action("g-tomorrow", "Tomorrow"),
            ]),
            &p.due,
            |s: &mut Gallery| &mut s.people.due,
            overlays,
        ))
        .child(
            PickerPill::new("g-pill-pri", "Priority", Some("High".into()))
                .icon(IconName::Flag)
                .menu(
                    MenuModel::new(vec![
                        MenuItem::action("g-high", "High"),
                        MenuItem::action("g-low", "Low"),
                    ]),
                    &p.priority,
                    |s: &mut Gallery| &mut s.people.priority,
                    overlays,
                ),
        )
        .child(
            PickerPill::new("g-pill-who", "Assignee", Some("Anna".into())).popover(
                p.who,
                body("People picker"),
                |s: &mut Gallery, open| s.people.who = open,
                overlays,
            ),
        );
    col()
        .child(block(
            "Avatar rungs (icon, sm, default, lg, feed) with team marks",
            rungs,
        ))
        .child(block("Hues keyed on the id, the same as the web app", hues))
        .child(block(
            "Unassigned, unknown, app, Moduo, teams, a group of six capped at three",
            others,
        ))
        .child(block("Presence (only green means reachable)", presence))
        .child(block(
            "Chips: sm and xs, md and full, rest, active, removable, button",
            chips,
        ))
        .child(block("Picker pills (unset, set, popover)", pills))
}
