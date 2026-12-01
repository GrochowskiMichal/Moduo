//! NavRow (NF-19): rail rows in every state and section headers.

use std::cell::{Cell, RefCell};
use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Window};
use moduo_ui::icon::{Icon, IconName};
use moduo_ui::primitives::{
    toast, AvatarHue, Eyebrow, MenuItem, MenuModel, NavRow, NavRowDot, NavSectionHeader,
    SidebarFooter, SidebarFooterItem, Toast,
};
use moduo_ui::theme;

use crate::Page;

pub struct NavPage {
    name: Rc<RefCell<String>>,
    current: Rc<Cell<u8>>,
    folded: Rc<Cell<bool>>,
}

impl Default for NavPage {
    fn default() -> Self {
        Self {
            name: Rc::new(RefCell::new("Marketing launch".into())),
            current: Rc::new(Cell::new(0)),
            folded: Rc::new(Cell::new(false)),
        }
    }
}

/// The sidebar's footer (Tasks: Archived · Recently deleted).
fn footer(words: bool) -> SidebarFooter {
    let tag = if words { "words" } else { "icons" };
    SidebarFooter::new(vec![
        SidebarFooterItem::new(
            format!("g-foot-archived-{tag}"),
            IconName::Archive,
            "Archived",
        )
        .active(words)
        .on_select(|_, cx| {
            toast(cx, Toast::new("Archived"));
        }),
        SidebarFooterItem::new(
            format!("g-foot-trash-{tag}"),
            IconName::Trash2,
            "Recently deleted",
        )
        .on_select(|_, cx| {
            toast(cx, Toast::new("Recently deleted"));
        }),
    ])
    .words(words)
}

impl Page for NavPage {
    fn name(&self) -> &'static str {
        "Nav"
    }

    fn render(&self, _: &mut Window, cx: &mut App) -> AnyElement {
        let pick = |n: u8, current: &Rc<Cell<u8>>| {
            let current = current.clone();
            move |window: &mut Window, _: &mut App| {
                current.set(n);
                window.refresh();
            }
        };
        let name = self.name.clone();
        let folded = self.folded.clone();
        let at = self.current.get();
        let rail = div()
            .w(theme::px(cx, Token::WidthRail))
            .flex()
            .flex_col()
            .child(
                NavRow::new("g-nav-inbox", "Inbox")
                    .icon(Icon::new(IconName::Inbox))
                    .count(12)
                    .current(at == 0)
                    .on_select(pick(0, &self.current)),
            )
            .child(
                NavRow::new("g-nav-unread", "Design review")
                    .icon(Icon::new(IconName::MessageSquare))
                    .count(2)
                    .unread(true)
                    .current(at == 1)
                    .on_select(pick(1, &self.current)),
            )
            .child(
                NavSectionHeader::new("g-nav-sec", "Projects")
                    .count(3)
                    .collapsed(self.folded.get())
                    .on_toggle(move |window, _| {
                        folded.set(!folded.get());
                        window.refresh();
                    })
                    .on_add("New project", |_, cx| {
                        toast(cx, Toast::new("New project"));
                    })
                    .menu(|| {
                        MenuModel::new(vec![MenuItem::action("g-sec-rename", "Rename section")])
                    }),
            )
            .when(!self.folded.get(), |el| {
                el.child(
                    NavRow::new("g-nav-proj", self.name.borrow().clone())
                        .icon(NavRowDot::new(AvatarHue::Violet))
                        .count(5)
                        .current(at == 2)
                        .on_select(pick(2, &self.current))
                        .on_rename(move |next, window, _| {
                            *name.borrow_mut() = next.to_string();
                            window.refresh();
                        })
                        .on_add("Add to project", |_, cx| {
                            toast(cx, Toast::new("Capture into the project"));
                        })
                        .menu(|rename| {
                            MenuModel::new(vec![
                                MenuItem::action("g-nav-rename", "Rename")
                                    .shortcut("F2")
                                    .after_close()
                                    .on_select(move |w, cx| rename.start(w, cx)),
                                MenuItem::action("g-nav-archive", "Archive"),
                            ])
                        }),
                )
                .child(
                    NavRow::new("g-nav-sub", "Launch checklist")
                        .level(1)
                        .icon(NavRowDot::new(AvatarHue::Teal))
                        .count(1),
                )
                .child(
                    NavRow::new("g-nav-drop", "Drop target")
                        .icon(NavRowDot::new(AvatarHue::Amber))
                        .drop_target(true),
                )
                .child(
                    NavRow::new("g-nav-drag", "Drag source")
                        .icon(NavRowDot::new(AvatarHue::Blue))
                        .dragging(true),
                )
            })
            .child(
                NavRow::new("g-nav-off", "Disabled")
                    .icon(Icon::new(IconName::Inbox))
                    .disabled(true),
            );
        div()
            .flex()
            .flex_col()
            .gap(theme::px(cx, Token::PanelGap))
            .child(Eyebrow::new(
                "Rail rows: F2 or a double press renames; right-press for the menu",
            ))
            .child(rail)
            .child(Eyebrow::new(
                "Sidebar footer: icons alone, then with their words",
            ))
            .child(footer(false))
            .child(footer(true))
            .into_any_element()
    }
}
