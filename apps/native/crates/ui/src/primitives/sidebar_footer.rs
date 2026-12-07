//! A module sidebar's quiet footer (`sidebar-footer.tsx`, MOD-140): a few destinations side by
//! side under the scrolling rows (Tasks: Archived · Recently deleted). Each item is its icon, with
//! its label beside it when `words` is on; always named, always with its tooltip.
//!
//! The item you're on is a destination, not a selection: the neutral `state-active`.

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{row, text, Color, Current, El};

use crate::icon::{icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self as type_, Family};
use crate::{style, theme};

type Handler<S> = Rc<dyn Fn(&mut S)>;

/// One footer destination, keyed `id`.
pub struct SidebarFooterItem<S> {
    id: String,
    icon: IconName,
    label: String,
    active: bool,
    on_select: Option<Handler<S>>,
}

impl<S: 'static> SidebarFooterItem<S> {
    pub fn new(id: impl Into<String>, icon: IconName, label: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            icon,
            label: label.into(),
            active: false,
            on_select: None,
        }
    }

    /// The destination you're on.
    pub fn active(mut self, v: bool) -> Self {
        self.active = v;
        self
    }

    pub fn on_select(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_select = Some(Rc::new(f));
        self
    }

    fn build(self, words: bool) -> El {
        let h = theme::px(Token::CtrlHSm);
        let (fg, rest) = if self.active {
            (Token::Foreground, theme::c(Token::StateActive))
        } else {
            (Token::MutedForeground, Color::default())
        };
        let mut el = row()
            .key(self.id)
            .role("button")
            .label(self.label.clone())
            .help(self.label.clone())
            .focusable(true)
            .press_on_return()
            .h(h)
            .min_w(h)
            .items_center()
            .justify_center()
            .gap(sp(1.5))
            .px(sp(1.5))
            .radius(theme::px(Token::RadiusMd))
            .fill(rest)
            .child(
                icon(self.icon, IconSize::Sm, theme::c(fg))
                    .group_color(theme::c(Token::Foreground)),
            );
        if self.active {
            el = el.current(Current::Page);
        } else {
            el = el.hover_group().hover_fill(theme::c(Token::StateHover));
        }
        if words {
            el = el.child(
                text(self.label)
                    .font(type_::font(
                        Family::Display,
                        Token::TextSm,
                        Token::FontWeightRegular,
                    ))
                    .color(theme::c(fg))
                    .group_color(theme::c(Token::Foreground))
                    .truncate(),
            );
        }
        if let Some(f) = self.on_select {
            el = el.on_press(move |s: &mut S| f(s));
        }
        style::ring(el)
    }
}

/// The footer (`SidebarFooter`).
pub struct SidebarFooter<S> {
    items: Vec<SidebarFooterItem<S>>,
    words: bool,
}

impl<S: 'static> SidebarFooter<S> {
    pub fn new(items: Vec<SidebarFooterItem<S>>) -> Self {
        Self {
            items,
            words: false,
        }
    }

    /// Show each label beside its icon (only when every label fits whole).
    pub fn words(mut self, v: bool) -> Self {
        self.words = v;
        self
    }

    pub fn build(self) -> El {
        let words = self.words;
        row()
            .items_center()
            .gap(sp(1.0))
            .children(self.items.into_iter().map(|i| i.build(words)))
    }
}
