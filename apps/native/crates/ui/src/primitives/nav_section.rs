//! A rail section's header (`NavSectionHeader` in `nav-row.tsx`): the group header's type,
//! sentence case, optionally collapsible, with a hover "+" and a ⋯ menu that swap with the count.

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{row, text, El};

use super::menu::{MenuLens, MenuModel, MenuState};
use super::nav_row::{count_slot, slot_at, slot_button, RowMenu};
use super::popover::Overlays;
use crate::icon::{icon_in, IconName, IconSize};
use crate::space::sp;
use crate::text::{self as type_, Family};
use crate::{style, theme};

type Handler<S> = Rc<dyn Fn(&mut S)>;

/// A rail section's header (`NavSectionHeader`). Keys: `<id>` (the toggle, when collapsible),
/// `<id>-header`, `<id>-count`, `<id>-add`, `<id>-more` (menu `<id>-more-menu`), `<id>-ctx-menu`.
pub struct NavSectionHeader<S> {
    id: String,
    label: String,
    count: Option<u32>,
    collapsed: bool,
    on_toggle: Option<Handler<S>>,
    on_add: Option<(String, Handler<S>)>,
    menu: Option<RowMenu<S>>,
}

impl<S: 'static> NavSectionHeader<S> {
    pub fn new(id: impl Into<String>, label: impl Into<String>) -> Self {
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
    pub fn on_toggle(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_toggle = Some(Rc::new(f));
        self
    }

    pub fn on_add(mut self, label: impl Into<String>, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_add = Some((label.into(), Rc::new(f)));
        self
    }

    /// The header's actions: the ⋯ dropdown (`more`) and the right-press menu (`context`).
    pub fn menu(
        mut self,
        model: MenuModel<S>,
        more: (&MenuState, MenuLens<S>),
        context: (&MenuState, MenuLens<S>),
    ) -> Self {
        self.menu = Some(RowMenu {
            model,
            more: (more.0.clone(), more.1),
            context: (context.0.clone(), context.1),
        });
        self
    }

    /// The header; its open menus go into `overlays`.
    pub fn build(self, overlays: &mut Overlays) -> El {
        let id = self.id.clone();
        let mut part = row()
            .grow(1.0)
            .min_w(0.0)
            .h_full()
            .items_center()
            .gap(sp(1.0))
            .child(
                text(self.label.clone())
                    .font(type_::font(
                        Family::Display,
                        Token::TextSm,
                        Token::FontWeightMedium,
                    ))
                    .color(theme::c(Token::MutedForeground))
                    .group_color(theme::c(Token::Foreground))
                    .truncate(),
            );
        if self.on_toggle.is_some() {
            part = part.child(icon_in(
                if self.collapsed {
                    IconName::ChevronRight
                } else {
                    IconName::ChevronDown
                },
                IconSize::Xs,
                Token::MutedForeground,
            ));
        }
        let main = match self.on_toggle {
            Some(f) => style::ring(
                part.key(id.clone())
                    .role("button")
                    .label(self.label.clone())
                    .expanded(!self.collapsed)
                    .focusable(true)
                    .press_on_return()
                    .on_press(move |s: &mut S| f(s)),
            ),
            None => part,
        };
        let actions = usize::from(self.menu.is_some()) + usize::from(self.on_add.is_some());
        let mut slot = count_slot(&id, self.count, actions);
        if let Some((label, add)) = self.on_add {
            let right = if self.menu.is_some() { sp(5.0) } else { 0.0 };
            slot = slot.child(slot_at(
                slot_button(format!("{id}-add"), IconName::Plus, label)
                    .on_press(move |s: &mut S| add(s)),
                right,
            ));
        }
        if let Some(menu) = &self.menu {
            slot = slot.child(menu.dropdown(&id, &self.label, overlays));
        }
        let header = row()
            .key(format!("{id}-header"))
            .hover_group()
            .items_center()
            .gap(sp(2.5))
            .min_w(0.0)
            .h(theme::px(Token::RowHSm))
            .pl(sp(2.0))
            .pr(sp(1.5))
            .radius(theme::px(Token::RadiusMd))
            .child(main)
            .child(slot);
        match self.menu {
            Some(menu) => menu.context(&id, header, overlays),
            None => header,
        }
    }
}
