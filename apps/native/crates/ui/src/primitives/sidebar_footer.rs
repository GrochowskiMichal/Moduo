//! A module sidebar's quiet footer (`sidebar-footer.tsx`, MOD-140): a few destinations side by
//! side under the scrolling rows (Tasks: Archived · Recently deleted). Each item is its icon, with
//! its label beside it when `words` is on; always named, always with its tooltip.
//!
//! The item you're on is a destination, not a selection: the neutral `state-active`.

use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{div, prelude::*, App, ElementId, SharedString, Window};
use moduo_tokens::Token;

use crate::icon::{Icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

type OnPress = Rc<dyn Fn(&mut Window, &mut App)>;

/// One footer destination.
pub struct SidebarFooterItem {
    id: SharedString,
    icon: IconName,
    label: SharedString,
    active: bool,
    on_select: Option<OnPress>,
}

impl SidebarFooterItem {
    pub fn new(
        id: impl Into<SharedString>,
        icon: IconName,
        label: impl Into<SharedString>,
    ) -> Self {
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

    pub fn on_select(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_select = Some(Rc::new(f));
        self
    }
}

#[derive(IntoElement)]
pub struct SidebarFooter {
    items: Vec<SidebarFooterItem>,
    words: bool,
}

impl SidebarFooter {
    pub fn new(items: Vec<SidebarFooterItem>) -> Self {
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
}

impl RenderOnce for SidebarFooter {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let hover = theme::color(cx, Token::StateHover);
        let active_bg = theme::color(cx, Token::StateActive);
        let h = theme::px(cx, Token::CtrlHSm);
        let radius = theme::px(cx, Token::RadiusMd);
        let words = self.words;
        div()
            .flex_none()
            .flex()
            .items_center()
            .gap(sp(1.))
            .children(self.items.into_iter().map(|item| {
                let select = item.on_select.clone();
                text::font(
                    div()
                        .id(ElementId::Name(item.id.clone()))
                        .test_support()
                        .aria_label(item.label.clone())
                        .h(h)
                        .min_w(h)
                        .flex()
                        .items_center()
                        .justify_center()
                        .gap(sp(1.5))
                        .px(sp(1.5))
                        .rounded(radius)
                        .cursor_pointer()
                        .text_color(if item.active { fg } else { muted })
                        .when(item.active, |el| el.bg(active_bg))
                        .when(!item.active, |el| {
                            el.hover(move |s| s.bg(hover).text_color(fg))
                        })
                        .tooltip(super::tooltip::tooltip(item.label.clone()))
                        .tooltip_show_delay(super::tooltip::TOOLTIP_DELAY)
                        .when_some(select, |el, f| el.on_click(move |_, w, cx| f(w, cx))),
                    Family::Display,
                    Token::TextSm,
                    Token::FontWeightRegular,
                    cx,
                )
                .child(Icon::new(item.icon).size(IconSize::Sm))
                .when(words, |el| el.child(div().truncate().child(item.label)))
            }))
    }
}
