//! A rail section's header (`NavSectionHeader` in `nav-row.tsx`): the group header's type,
//! sentence case, optionally collapsible, with a hover "+" and a ⋯ menu that swap with the count.

use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{div, prelude::*, App, ElementId, Role, SharedString, Window};
use moduo_tokens::Token;

use super::menu::{ContextMenu, DropdownMenu, MenuModel};
use super::nav_row::{count_slot, slot_action, slot_button};
use crate::icon::{Icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

type OnPress = Rc<dyn Fn(&mut Window, &mut App)>;
type BuildMenu = Rc<dyn Fn() -> MenuModel>;

#[derive(IntoElement)]
pub struct NavSectionHeader {
    id: SharedString,
    label: SharedString,
    count: Option<u32>,
    collapsed: bool,
    on_toggle: Option<OnPress>,
    on_add: Option<(SharedString, OnPress)>,
    menu: Option<BuildMenu>,
}

impl NavSectionHeader {
    pub fn new(id: impl Into<SharedString>, label: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            count: None,
            collapsed: false,
            on_toggle: None,
            on_add: None,
            menu: None,
        }
    }

    pub fn count(mut self, n: u32) -> Self {
        self.count = Some(n);
        self
    }

    pub fn collapsed(mut self, v: bool) -> Self {
        self.collapsed = v;
        self
    }

    /// Makes the header collapsible.
    pub fn on_toggle(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_toggle = Some(Rc::new(f));
        self
    }

    pub fn on_add(
        mut self,
        label: impl Into<SharedString>,
        f: impl Fn(&mut Window, &mut App) + 'static,
    ) -> Self {
        self.on_add = Some((label.into(), Rc::new(f)));
        self
    }

    /// The header's actions: the ⋯ dropdown and the right-press menu.
    pub fn menu(mut self, build: impl Fn() -> MenuModel + 'static) -> Self {
        self.menu = Some(Rc::new(build));
        self
    }
}

impl RenderOnce for NavSectionHeader {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let group = SharedString::from(format!("nav-{}", self.id));
        let fg = theme::color(cx, Token::Foreground);
        let text_part = text::font(
            div()
                .flex_1()
                .min_w_0()
                .h_full()
                .flex()
                .items_center()
                .gap(sp(1.)),
            Family::Display,
            Token::TextSm,
            Token::FontWeightMedium,
            cx,
        )
        .child(div().min_w_0().truncate().child(self.label.clone()))
        .when(self.on_toggle.is_some(), |el| {
            el.child(
                Icon::new(if self.collapsed {
                    IconName::ChevronRight
                } else {
                    IconName::ChevronDown
                })
                .size(IconSize::Xs),
            )
        });
        let main: gpui_kit::AnyElement = match self.on_toggle.clone() {
            Some(f) => crate::focus::ring(
                text_part
                    .id(ElementId::Name(self.id.clone()))
                    .test_support()
                    .role(Role::Button)
                    .aria_expanded(!self.collapsed)
                    .tab_index(0)
                    .hover(move |s| s.text_color(fg))
                    .on_click(move |_, w, cx| f(w, cx)),
                cx,
            )
            .into_any_element(),
            None => text_part.into_any_element(),
        };
        let actions = usize::from(self.menu.is_some()) + usize::from(self.on_add.is_some());
        let mut slot = count_slot(&self.id, self.count, &group, actions, false, cx);
        if let Some((label, add)) = self.on_add.clone() {
            let right = if self.menu.is_some() { sp(5.) } else { sp(0.) };
            slot = slot.child(slot_action(
                format!("{}-add", self.id).into(),
                IconName::Plus,
                label,
                group.clone(),
                right,
                Some(add),
                false,
                window,
                cx,
            ));
        }
        if let Some(build) = self.menu.clone() {
            let trigger = slot_button(
                format!("{}-more", self.id).into(),
                IconName::Ellipsis,
                format!("{} options", self.label).into(),
                group.clone(),
                false,
                window,
                cx,
            );
            slot = slot.child(div().absolute().top_0().right_0().child(DropdownMenu::new(
                format!("{}-more", self.id),
                trigger,
                move |_, _| build(),
            )));
        }
        let header = div()
            .id(ElementId::Name(format!("{}-header", self.id).into()))
            .group(group)
            .relative()
            .flex()
            .items_center()
            .gap(sp(2.5))
            .min_w_0()
            .h(theme::px(cx, Token::RowHSm))
            .pl(sp(2.))
            .pr(sp(1.5))
            .rounded(theme::px(cx, Token::RadiusMd))
            .text_color(theme::color(cx, Token::MutedForeground))
            .child(main)
            .child(slot);
        match self.menu {
            Some(build) => {
                ContextMenu::new(format!("{}-ctx", self.id), header, move |_, _| build())
                    .grow(false)
                    .into_any_element()
            }
            None => header.into_any_element(),
        }
    }
}
