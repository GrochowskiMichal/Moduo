//! Avatars and chips (NF-18): every rung, hue, presence shape, chip size, shape and state.

use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    AppAvatar, AppKind, AvatarGroup, AvatarSize, Chip, ChipShape, ChipSize, Eyebrow, MenuItem,
    MenuModel, PersonAvatar, PickerPill, Presence, PresenceBadge, TeamMark,
};
use moduo_ui::theme;

use crate::Page;

#[derive(Default)]
pub struct PeoplePage;

fn block(title: &'static str, body: impl IntoElement, cx: &App) -> impl IntoElement {
    div()
        .flex()
        .flex_col()
        .gap(theme::px(cx, Token::PanelGap))
        .pb(theme::px(cx, Token::PanelInset))
        .child(Eyebrow::new(title))
        .child(body)
}

const PEOPLE: [&str; 6] = [
    "Anna Kowalska",
    "Maciej Grzywacz",
    "Mike",
    "Zoë Hart",
    "Łukasz Nowak",
    "Priya Shah",
];

impl Page for PeoplePage {
    fn name(&self) -> &'static str {
        "People"
    }

    fn render(&self, _: &mut Window, cx: &mut App) -> AnyElement {
        let gap = theme::px(cx, Token::PanelGap);
        let row = || div().flex().items_center().gap(gap);
        let mut rungs = row();
        for (i, size) in AvatarSize::ALL.iter().enumerate() {
            rungs = rungs
                .child(
                    PersonAvatar::new(
                        SharedString::from(format!("g-pa-{i}")),
                        Some("Anna Kowalska".into()),
                    )
                    .size(*size),
                )
                .child(TeamMark::new("Design").size(if *size == AvatarSize::Feed {
                    AvatarSize::Default
                } else {
                    *size
                }));
        }
        let mut hues = row();
        for (i, name) in PEOPLE.iter().enumerate() {
            hues = hues.child(
                PersonAvatar::new(
                    SharedString::from(format!("g-hue-{i}")),
                    Some((*name).into()),
                )
                .size(AvatarSize::Default),
            );
        }
        let others = row()
            .child(PersonAvatar::new("g-unassigned", None).size(AvatarSize::Default))
            .child(PersonAvatar::new("g-former", Some("".into())).size(AvatarSize::Default))
            .child(
                PersonAvatar::new("g-broken", Some("Broken Picture".into()))
                    .src("/nonexistent.png")
                    .size(AvatarSize::Default),
            )
            .child(AppAvatar::new(AppKind::App).size(AvatarSize::Default))
            .child(AppAvatar::new(AppKind::Moduo).size(AvatarSize::Default))
            .child(TeamMark::new("Customer success").size(AvatarSize::Default))
            .child(
                TeamMark::new("Ops")
                    .letters("OP")
                    .color("violet")
                    .size(AvatarSize::Default),
            )
            .child(
                AvatarGroup::new("g-group")
                    .max(3)
                    .children(PEOPLE.iter().enumerate().map(|(i, n)| {
                        PersonAvatar::new(
                            SharedString::from(format!("g-grp-{i}")),
                            Some((*n).into()),
                        )
                        .size(AvatarSize::Default)
                    })),
            );
        let mut presence = row();
        for (i, state) in Presence::ALL.iter().enumerate() {
            presence = presence.child(
                div()
                    .relative()
                    .child(
                        PersonAvatar::new(
                            SharedString::from(format!("g-pr-{i}")),
                            Some((*PEOPLE.get(i).unwrap_or(&"A")).into()),
                        )
                        .size(AvatarSize::Lg),
                    )
                    .child(PresenceBadge::new(*state).large(true)),
            );
        }
        let mut chips = div().flex().flex_col().gap(gap);
        for (si, size) in [ChipSize::Sm, ChipSize::Xs].iter().enumerate() {
            let mut line = row();
            for (hi, shape) in [ChipShape::Md, ChipShape::Full].iter().enumerate() {
                let key = format!("g-chip-{si}-{hi}");
                line = line
                    .child(
                        Chip::new(SharedString::from(format!("{key}-rest")), "Design")
                            .size(*size)
                            .shape(*shape),
                    )
                    .child(
                        Chip::new(SharedString::from(format!("{key}-active")), "Launch")
                            .size(*size)
                            .shape(*shape)
                            .active(true)
                            .icon(IconName::Circle),
                    )
                    .child(
                        Chip::new(SharedString::from(format!("{key}-x")), "Removable")
                            .size(*size)
                            .shape(*shape)
                            .on_remove(|_, _| {}),
                    )
                    .child(
                        Chip::new(SharedString::from(format!("{key}-btn")), "Filter")
                            .size(*size)
                            .shape(*shape)
                            .on_click(|_, _| {}),
                    );
            }
            chips = chips.child(line);
        }
        let pills = row()
            .child(PickerPill::menu("g-pill-due", "Due", None, |_, _| {
                MenuModel::new(vec![
                    MenuItem::action("g-today", "Today"),
                    MenuItem::action("g-tomorrow", "Tomorrow"),
                ])
            }))
            .child(PickerPill::menu(
                "g-pill-pri",
                "Priority",
                Some("High".into()),
                |_, _| {
                    MenuModel::new(vec![
                        MenuItem::action("g-high", "High"),
                        MenuItem::action("g-low", "Low"),
                    ])
                },
            ))
            .child(PickerPill::popover(
                "g-pill-who",
                "Assignee",
                Some("Anna".into()),
                |_, _| div().child("People picker").into_any_element(),
            ));
        div()
            .flex()
            .flex_col()
            .child(block(
                "Avatar rungs (icon, sm, default, lg, feed) with team marks",
                rungs,
                cx,
            ))
            .child(block(
                "Hues keyed on the id, the same as the web app",
                hues,
                cx,
            ))
            .child(block(
                "Unassigned, unknown, failed picture, app, Moduo, teams, a group",
                others,
                cx,
            ))
            .child(block("Presence (only green means reachable)", presence, cx))
            .child(block(
                "Chips: sm and xs, md and full, rest, active, removable, button",
                chips,
                cx,
            ))
            .child(block("Picker pills (unset, set, popover)", pills, cx))
            .into_any_element()
    }
}
