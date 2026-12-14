//! FilterButton, FilterBar, FilterMenu, DisplayMenu and the feed (NF-21).

use moduo_ui::primitives::filter::{
    FilterCondition, FilterDimension, FilterOperator, FilterOption,
};
use moduo_ui::primitives::{
    feed_body, feed_card, feed_item, AvatarSize, ComposerVariant, DisplayMenu, DisplayMenuState,
    DisplayRow, FeedComposer, FeedComposerState, FilterBar, FilterBarState, FilterButton,
    FilterMenu, FilterMenuDimension, FilterMenuOption, FilterMenuState, MenuState, Overlays,
    PersonAvatar, SegmentedControl, Select, Toast,
};
use moduo_ui::rune::{col, row, El};
use moduo_ui::{sp, theme, IconName, Token};

use crate::parts::{block, framed, line, rail, stack};
use crate::Gallery;

pub struct State {
    pub value: Vec<FilterCondition>,
    pub add: MenuState,
    pub bar: FilterBarState,
    pub menu: FilterMenuState,
    pub picked: Vec<(String, String)>,
    pub wide: DisplayMenuState,
    pub narrow: DisplayMenuState,
    pub layout: String,
    pub group: String,
    pub group_wide: MenuState,
    pub group_narrow: MenuState,
    pub composers: [FeedComposerState; 2],
}

impl Default for State {
    fn default() -> Self {
        Self {
            value: vec![FilterCondition::new(
                "tag",
                FilterOperator::AnyOf,
                vec!["ui".into(), "fix".into()],
            )],
            add: MenuState::default(),
            bar: FilterBarState::default(),
            menu: FilterMenuState::default(),
            picked: vec![("priority".into(), "high".into())],
            wide: DisplayMenuState::default(),
            narrow: DisplayMenuState::default(),
            layout: "list".into(),
            group: "status".into(),
            group_wide: MenuState::default(),
            group_narrow: MenuState::default(),
            composers: [FeedComposerState::new(), FeedComposerState::new()],
        }
    }
}

/// "+ Filter" open.
pub fn scene_menu(s: &mut Gallery) {
    s.show("filters");
    s.filters.add.open();
}

fn dims() -> Vec<FilterDimension> {
    vec![
        FilterDimension::new("assignee", "Assignee").options(vec![
            FilterOption::new("me", "Alex Rivera (you)").chip_label("You"),
            FilterOption::new("ola", "Ola"),
            FilterOption::new("none", "Unassigned"),
        ]),
        FilterDimension::new("tag", "Tag").options(vec![
            FilterOption::new("ui", "UI"),
            FilterOption::new("fix", "fix"),
            FilterOption::new("docs", "docs"),
        ]),
        FilterDimension::new("blocked", "Blocked")
            .operators(vec![FilterOperator::Is])
            .single()
            .options(vec![
                FilterOption::new("yes", "Yes"),
                FilterOption::new("no", "No"),
            ]),
    ]
}

fn menu_dims() -> Vec<FilterMenuDimension> {
    let opt = |l: &str| FilterMenuOption {
        value: l.to_lowercase(),
        label: l.into(),
    };
    vec![
        FilterMenuDimension {
            id: "priority".into(),
            label: "Priority".into(),
            icon: Some(IconName::Flag),
            options: ["High", "Medium", "Low"].iter().map(|l| opt(l)).collect(),
        },
        FilterMenuDimension {
            id: "tag".into(),
            label: "Tag".into(),
            icon: Some(IconName::Tag),
            options: vec![opt("bug")],
        },
    ]
}

fn display(s: &Gallery, wide: bool, overlays: &mut Overlays) -> El {
    let mut nested = Overlays::default();
    let layout = SegmentedControl::new(
        if wide {
            "g-dm-layout-w"
        } else {
            "g-dm-layout-n"
        },
        s.filters.layout.clone(),
    )
    .item("list", "List")
    .item("board", "Board")
    .on_change(|s: &mut Gallery, v| s.filters.layout = v.to_string())
    .build();
    let (state, lens): (&MenuState, fn(&mut Gallery) -> &mut MenuState) = if wide {
        (&s.filters.group_wide, |s| &mut s.filters.group_wide)
    } else {
        (&s.filters.group_narrow, |s| &mut s.filters.group_narrow)
    };
    let group = Select::new(
        if wide { "g-dm-group-w" } else { "g-dm-group-n" },
        s.filters.group.clone(),
        state,
        lens,
    )
    .option("status", "Status")
    .option("project", "Project")
    .on_change(|s: &mut Gallery, v| s.filters.group = v.to_string())
    .build(&mut nested);
    let content = col()
        .child(DisplayRow::new("Layout", layout).build())
        .child(DisplayRow::new("Group by", group).build());
    let menu = if wide {
        DisplayMenu::new("g-dm-wide", &s.filters.wide, |s: &mut Gallery| {
            &mut s.filters.wide
        })
    } else {
        DisplayMenu::new("g-dm-narrow", &s.filters.narrow, |s: &mut Gallery| {
            &mut s.filters.narrow
        })
    };
    menu.content(content).nested(nested).build(overlays)
}

pub fn view(s: &Gallery, overlays: &mut Overlays) -> El {
    let f = &s.filters;
    let add = FilterButton::new(
        "g-fb-add",
        dims(),
        f.value.clone(),
        |s: &mut Gallery, next, _| s.filters.value = next,
    )
    .build(&f.add, |s: &mut Gallery| &mut s.filters.add, overlays);
    let bar = FilterBar::new(
        "g-fb",
        dims(),
        f.value.clone(),
        |s: &mut Gallery, next, _| s.filters.value = next,
    )
    .counts(23, 76)
    .focus_after_remove("g-fb-add")
    .build(
        &f.bar,
        |s: &mut Gallery| &mut s.filters.bar,
        |s: &mut Gallery| &mut s.filters.bar.menu,
        overlays,
    );
    let menu = col().w(sp(64.0)).child(framed(
        FilterMenu::new("g-fm", &f.menu, |s: &mut Gallery| &mut s.filters.menu)
            .dimensions(menu_dims())
            .picked(f.picked.clone())
            .on_toggle(|s: &mut Gallery, d, v, _| {
                let pair = (d.to_string(), v.to_string());
                match s.filters.picked.iter().position(|p| *p == pair) {
                    Some(i) => {
                        s.filters.picked.remove(i);
                    }
                    None => s.filters.picked.push(pair),
                }
                s.toasts.show(Toast::new(format!("Toggled {d} › {v}")));
            })
            .build(),
    ));
    let displays = row()
        .gap(theme::px(Token::PanelGap))
        .child(col().w(rail() * 2.0).child(display(s, true, overlays)))
        .child(col().w(rail() / 2.0).child(display(s, false, overlays)));
    let mut feed = stack()
        .w(rail() * 2.0)
        .child(feed_item(
            Some(
                PersonAvatar::new("g-fi-a", Some("Maciej Grzywacz".into()))
                    .size(AvatarSize::Icon)
                    .build(),
            ),
            "Maciej",
            "set the due date",
            Some("2h"),
        ))
        .child(feed_card(
            Some(PersonAvatar::new("g-fcard-a", Some("Anna Kowalska".into())).build()),
            "Anna Kowalska",
            Some("Oct 16"),
            feed_body("Looks good, ship it."),
            None,
        ));
    for (i, variant) in [ComposerVariant::Outline, ComposerVariant::Filled]
        .into_iter()
        .enumerate()
    {
        feed = feed.child(
            FeedComposer::new(
                format!("g-fc-{i}"),
                &f.composers[i],
                move |s: &mut Gallery| &mut s.filters.composers[i],
            )
            .variant(variant)
            .placeholder("Write a comment (cmd-Enter sends)")
            .on_send(|s: &mut Gallery, text| {
                s.toasts.show(Toast::new(format!("Sent: {text}")));
            })
            .build(),
        );
    }
    col()
        .child(block(
            "FilterButton and FilterBar (↓ → ↓ Enter picks by keyboard)",
            stack().child(line().child(add)).child(bar),
        ))
        .child(block(
            "FilterMenu: Filter… over the dimensions, as in a popover",
            menu,
        ))
        .child(block(
            "DisplayMenu: wide, and compact in a narrow container",
            displays,
        ))
        .child(block(
            "Feed: an activity line, a comment, both composers",
            feed,
        ))
}
