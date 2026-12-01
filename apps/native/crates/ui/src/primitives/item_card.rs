//! The item card (`item-card.tsx` :51-95): one item on a board column, a gallery or a lane. Apart
//! from `list.rs` to keep it under 32 KB; it shares the list's done fade and drop looks.

use gpui_kit::TestSupportExt as _;
use gpui_kit::{div, prelude::*, AnyElement, App, ElementId, SharedString, Window};
use moduo_tokens::Token;

use super::list::{row_surface, DONE_OPACITY, DRAG_SOURCE_OPACITY};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{style, theme};

fn name(id: &SharedString, part: &str) -> ElementId {
    ElementId::Name(format!("{id}-{part}").into())
}

/// One item on a board column, a gallery or a lane.
#[derive(IntoElement)]
pub struct ItemCard {
    id: SharedString,
    selected: bool,
    done: bool,
    drop_target: bool,
    dragging: bool,
    quiet_title: bool,
    lead: Option<AnyElement>,
    title: SharedString,
    meta: Option<AnyElement>,
}

impl ItemCard {
    pub fn new(id: impl Into<SharedString>, title: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            selected: false,
            done: false,
            drop_target: false,
            dragging: false,
            quiet_title: false,
            lead: None,
            title: title.into(),
            meta: None,
        }
    }

    pub fn selected(mut self, v: bool) -> Self {
        self.selected = v;
        self
    }

    pub fn done(mut self, v: bool) -> Self {
        self.done = v;
        self
    }

    pub fn drop_target(mut self, v: bool) -> Self {
        self.drop_target = v;
        self
    }

    pub fn dragging(mut self, v: bool) -> Self {
        self.dragging = v;
        self
    }

    /// A blocked task's title, in the muted tone (`text-muted-foreground`).
    pub fn quiet_title(mut self, v: bool) -> Self {
        self.quiet_title = v;
        self
    }

    pub fn lead(mut self, el: impl IntoElement) -> Self {
        self.lead = Some(el.into_any_element());
        self
    }

    /// The one meta line, indented past the lead control.
    pub fn meta(mut self, el: impl IntoElement) -> Self {
        self.meta = Some(el.into_any_element());
        self
    }
}

impl RenderOnce for ItemCard {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let fade = if self.done { DONE_OPACITY } else { 1.0 };
        // `SELECTED_OPTION` on a card: the tint, and the ring in the selected tone, inside the
        // transparent border as every card's ring is.
        let hairline = style::inset_ring(theme::color(
            cx,
            if self.selected && !self.drop_target {
                Token::StateSelectedRing
            } else {
                Token::Hairline
            },
        ));
        let el = div()
            .id(ElementId::Name(self.id.clone()))
            .test_support()
            .aria_selected(self.selected)
            .relative()
            .flex()
            .flex_col()
            .gap(sp(1.))
            .min_w_0()
            .px(theme::px(cx, Token::PadXSm))
            .py(theme::px(cx, Token::PadYSm))
            .rounded(theme::px(cx, Token::RadiusLg))
            .border_1()
            .border_color(gpui_kit::transparent_black())
            .bg(theme::color(cx, Token::Card))
            .text_color(theme::color(cx, Token::CardForeground));
        // `ring-1 ring-inset` under a 1px transparent border: the ring sits inside the border.
        let ring = div()
            .absolute()
            .top_0()
            .left_0()
            .right_0()
            .bottom_0()
            .rounded(theme::px(cx, Token::RadiusLg) - gpui_kit::px(1.)) // design-literal: the border's 1px
            .shadow(vec![hairline]);
        let hover = if self.selected {
            theme::color(cx, Token::StateSelectedHover)
        } else {
            theme::color(cx, Token::StateHover)
        };
        let el = if self.drop_target {
            let s = row_surface(false, true, cx);
            el.bg(s.fill.unwrap_or_default())
                .shadow(s.ring.into_iter().collect())
        } else if self.selected {
            el.bg(theme::color(cx, Token::StateSelected))
        } else {
            el
        }
        .hover(move |s| s.bg(hover))
        .when(self.dragging, |el| el.opacity(DRAG_SOURCE_OPACITY));
        let has_lead = self.lead.is_some();
        let title = text::font(
            div().flex().items_start().gap(sp(2.)).min_w_0(),
            Family::Sans,
            Token::TextBase,
            Token::FontWeightRegular,
            cx,
        );
        let title = text::snug(title, cx)
            .children(
                // `h-lh`: the lead sits centred on the title's first line.
                self.lead.map(|l| {
                    div()
                        .flex_none()
                        .h(text::snug_line(Token::TextBase, cx))
                        .flex()
                        .items_center()
                        .child(l)
                }),
            )
            .child(
                div()
                    .id(name(&self.id, "title"))
                    .test_support()
                    .min_w_0()
                    .opacity(fade)
                    .when(self.quiet_title, |el| {
                        el.text_color(theme::color(cx, Token::MutedForeground))
                    })
                    .child(self.title),
            );
        let meta = self.meta.map(|m| {
            text::font(
                div()
                    .flex()
                    .flex_wrap()
                    .items_center()
                    .gap(sp(2.5))
                    .min_w_0()
                    .opacity(fade)
                    .when(has_lead, |el| el.pl(sp(6.)))
                    .text_color(theme::color(cx, Token::MutedForeground)),
                Family::Sans,
                Token::TextXs,
                Token::FontWeightRegular,
                cx,
            )
            .child(m)
        });
        el.child(title).children(meta).child(ring)
    }
}
