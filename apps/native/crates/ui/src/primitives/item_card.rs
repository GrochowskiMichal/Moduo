//! The item card (`item-card.tsx` :51-95): one item on a board column, a gallery or a lane. Apart
//! from `list.rs` to keep it under 32 KB; it shares the list's done fade and drop looks.

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    div, prelude::*, AnyElement, App, Bounds, ElementId, MouseButton, MouseDownEvent, Pixels,
    SharedString, StyleRefinement, Window,
};
use moduo_tokens::Token;

use super::list::{row_surface, DONE_OPACITY, DRAG_SOURCE_OPACITY};
use super::StatusIcon;
use crate::icon::IconSize;
use crate::space::sp;
use crate::text::{self, Family};
use crate::{style, theme};

/// One item on a board column, a gallery or a lane.
#[derive(IntoElement)]
pub struct ItemCard {
    id: SharedString,
    selected: bool,
    done: bool,
    drop_target: bool,
    dragging: bool,
    quiet_title: bool,
    lead: Option<(SharedString, SharedString, StatusIcon)>,
    title: SharedString,
    meta: Option<AnyElement>,
    on_press: Option<OnPress>,
    on_bounds: Option<OnBounds>,
    style: StyleRefinement,
}

type OnPress = Box<dyn Fn(&MouseDownEvent, &mut Window, &mut App) + 'static>;
type OnBounds = Box<dyn Fn(Bounds<Pixels>, &mut Window, &mut App) + 'static>;

/// Margins and the like on the card's own box (a board stack's gap), with no wrapper around it.
impl Styled for ItemCard {
    fn style(&mut self) -> &mut StyleRefinement {
        &mut self.style
    }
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
            on_press: None,
            on_bounds: None,
            style: StyleRefinement::default(),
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

    /// The status glyph before the title (`StatusGlyph`), centred on its first line; `id` and
    /// `label` name it for a reader and for tests.
    pub fn lead(
        mut self,
        id: impl Into<SharedString>,
        label: impl Into<SharedString>,
        icon: StatusIcon,
    ) -> Self {
        self.lead = Some((id.into(), label.into(), icon));
        self
    }

    /// A left press on the card.
    pub fn on_press(
        mut self,
        f: impl Fn(&MouseDownEvent, &mut Window, &mut App) + 'static,
    ) -> Self {
        self.on_press = Some(Box::new(f));
        self
    }

    /// The card's box, each time it is laid out (a board's drop targets), read with no measuring
    /// element over the card.
    pub fn on_bounds(
        mut self,
        f: impl Fn(Bounds<Pixels>, &mut Window, &mut App) + 'static,
    ) -> Self {
        self.on_bounds = Some(Box::new(f));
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
        // The card is two boxes: the outer one paints the fill over the web's 1px transparent
        // border (a 1px padding here), the inner one holds the content and the `ring-1 ring-inset`
        // inside that border. An inner box in the flow costs the layout less than an absolute ring
        // over the card (NV-13 bench).
        let edge = gpui_kit::px(1.); // design-literal: the web's 1px transparent border
        let mut root = div();
        if let Some(f) = self.on_bounds {
            // The root's one child is the inner box, the card less its 1px edge on every side.
            root = root.on_children_prepainted(move |b, w, cx| {
                if let Some(inner) = b.first() {
                    f(inner.dilate(edge), w, cx);
                }
            });
        }
        let mut el = root
            .id(ElementId::Name(self.id.clone()))
            .test_support()
            .aria_selected(self.selected)
            .min_w_0()
            .p(edge)
            .rounded(theme::px(cx, Token::RadiusLg))
            .bg(theme::color(cx, Token::Card))
            .text_color(theme::color(cx, Token::CardForeground));
        el.style().refine(&self.style);
        if let Some(f) = self.on_press {
            el = el.on_mouse_down(MouseButton::Left, f);
        }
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
        // The lead sits in the card's column, before the title, pulled back over the title's
        // indent by its own height: a second child in the title's row, or an absolute one, makes
        // the layout measure the title's text again, the Board's cost per card (NV-13 bench).
        let lead = self.lead.map(|(id, label, icon)| {
            let line = text::snug_line(Token::TextBase, cx);
            let size = gpui_kit::px(IconSize::Sm.px(theme::tokens(cx)));
            // `h-lh` and `size-icon`: the glyph centred on the title's first line, in its slot.
            let top = (line - size) / 2.;
            div()
                .id(ElementId::Name(id))
                .test_support()
                .aria_label(label)
                .size(size)
                .mt(top)
                .ml((theme::px(cx, Token::Icon) - size) / 2.)
                .mb(-(top + size + sp(1.)))
                .child(icon)
        });
        let title = text::font(
            div().min_w_0().opacity(fade),
            Family::Sans,
            Token::TextBase,
            Token::FontWeightRegular,
            cx,
        );
        let title = text::snug(title, cx)
            .when(has_lead, |el| el.pl(sp(6.)))
            .when(self.quiet_title, |el| {
                el.text_color(theme::color(cx, Token::MutedForeground))
            })
            .child(self.title);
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
        el.child(
            div()
                .flex()
                .flex_col()
                .gap(sp(1.))
                .min_w_0()
                .px(theme::px(cx, Token::PadXSm))
                .py(theme::px(cx, Token::PadYSm))
                .rounded(theme::px(cx, Token::RadiusLg) - gpui_kit::px(1.)) // design-literal: the border's 1px
                .shadow(vec![hairline])
                .children(lead)
                .child(title)
                .children(meta),
        )
    }
}
