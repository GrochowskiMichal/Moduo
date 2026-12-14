//! FilterBar, DisplayMenu and Feed (NF-21).

use std::cell::RefCell;
use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Entity, SharedString, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::filter::{
    FilterCondition, FilterDimension, FilterOperator, FilterOption,
};
use moduo_ui::primitives::{
    toast, AvatarSize, ComposerVariant, DisplayMenu, DisplayRow, Eyebrow, FeedCard, FeedComposer,
    FeedEvent, FeedItem, FilterBar, FilterButton, FilterMenu, FilterMenuDimension,
    FilterMenuOption, PersonAvatar, SegmentedControl, Select, Toast,
};
use moduo_ui::theme;

use crate::Page;

#[derive(Default)]
pub struct FiltersPage {
    value: Rc<RefCell<Vec<FilterCondition>>>,
    composers: RefCell<Vec<Entity<FeedComposer>>>,
    filter_menu: RefCell<Option<Entity<FilterMenu>>>,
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

impl Page for FiltersPage {
    fn name(&self) -> &'static str {
        "Filters"
    }

    fn render(&self, window: &mut Window, cx: &mut App) -> AnyElement {
        let gap = theme::px(cx, Token::PanelGap);
        if self.composers.borrow().is_empty() {
            let mut list = Vec::new();
            for (i, variant) in [ComposerVariant::Outline, ComposerVariant::Filled]
                .into_iter()
                .enumerate()
            {
                let id: SharedString = format!("g-fc-{i}").into();
                let composer = cx.new(|cx| {
                    FeedComposer::new(id, window, cx)
                        .variant(variant)
                        .placeholder("Write a comment (cmd-Enter sends)")
                });
                cx.subscribe(&composer, |_, e: &FeedEvent, cx| {
                    let FeedEvent::Send(text) = e;
                    toast(cx, Toast::new(format!("Sent: {text}")));
                })
                .detach();
                list.push(composer);
            }
            *self.composers.borrow_mut() = list;
        }
        let value = self.value.borrow().clone();
        let (a, b) = (self.value.clone(), self.value.clone());
        let set = |s: Rc<RefCell<Vec<FilterCondition>>>| {
            move |next: Vec<FilterCondition>, window: &mut Window, _: &mut App| {
                *s.borrow_mut() = next;
                window.refresh();
            }
        };
        let display = |id: &'static str| {
            DisplayMenu::new(id).content(|_, _| {
                div()
                    .flex()
                    .flex_col()
                    .child(DisplayRow::new(
                        "Layout",
                        SegmentedControl::new("g-dm-layout", "list")
                            .item("list", "List")
                            .item("board", "Board"),
                    ))
                    .child(DisplayRow::new(
                        "Group by",
                        Select::new("g-dm-group", "status")
                            .option("status", "Status")
                            .option("project", "Project"),
                    ))
                    .into_any_element()
            })
        };
        if self.filter_menu.borrow().is_none() {
            let menu = cx.new(|cx| FilterMenu::new("g-fm", window, cx));
            menu.update(cx, |m, _| {
                m.set(
                    vec![
                        FilterMenuDimension {
                            id: "priority".into(),
                            label: "Priority".into(),
                            icon: Some(IconName::Flag),
                            options: ["High", "Medium", "Low"]
                                .iter()
                                .map(|l| FilterMenuOption {
                                    value: l.to_lowercase(),
                                    label: (*l).into(),
                                })
                                .collect(),
                        },
                        FilterMenuDimension {
                            id: "tag".into(),
                            label: "Tag".into(),
                            icon: Some(IconName::Tag),
                            options: vec![FilterMenuOption {
                                value: "bug".into(),
                                label: "bug".into(),
                            }],
                        },
                    ],
                    vec![("priority".into(), "high".into())],
                );
                m.on_toggle(|dim, value, _, cx| {
                    toast(cx, Toast::new(format!("Toggled {dim} › {value}")));
                });
            });
            *self.filter_menu.borrow_mut() = Some(menu);
        }
        let filter_menu = self.filter_menu.borrow().clone();
        let composers = self.composers.borrow().clone();
        div()
            .flex()
            .flex_col()
            .gap(gap)
            .child(Eyebrow::new(
                "FilterButton and FilterBar (↓ → ↓ Enter picks by keyboard)",
            ))
            .child(Eyebrow::new(
                "FilterMenu: Filter… over the dimensions, as in a popover",
            ))
            .child(div().w(moduo_ui::space::sp(64.)).children(filter_menu))
            .child(div().flex().gap(gap).child(FilterButton::new(
                "g-fb-add",
                dims(),
                value.clone(),
                set(a),
            )))
            .child(
                FilterBar::new("g-fb", dims(), value, set(b))
                    .counts(23, 76)
                    .focus_after_remove("g-fb-add"),
            )
            .child(Eyebrow::new(
                "DisplayMenu: wide, and compact in a narrow container",
            ))
            .child(
                div()
                    .flex()
                    .gap(gap)
                    .child(
                        div()
                            .w(theme::px(cx, Token::WidthRail) * 3.)
                            .child(display("g-dm-wide")),
                    )
                    .child(
                        div()
                            .w(theme::px(cx, Token::WidthRail) / 2.)
                            .child(display("g-dm-narrow")),
                    ),
            )
            .child(Eyebrow::new("Feed"))
            .child(
                div()
                    .w(theme::px(cx, Token::WidthRail) * 2.)
                    .flex()
                    .flex_col()
                    .gap(gap)
                    .child(
                        FeedItem::new("Maciej", "set the due date")
                            .avatar(
                                PersonAvatar::new("g-fi-a", Some("Maciej Grzywacz".into()))
                                    .size(AvatarSize::Icon),
                            )
                            .time("2h"),
                    )
                    .child(
                        FeedCard::new("Anna Kowalska", div().child("Looks good, ship it."))
                            .avatar(PersonAvatar::new("g-fcard-a", Some("Anna Kowalska".into())))
                            .time("Oct 16"),
                    )
                    .children(composers),
            )
            .into_any_element()
    }
}
