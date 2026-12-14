//! The item card (`item-card.tsx` :51-95): one item on a board column, a gallery or a lane. Apart
//! from `list.rs` to keep it under 32 KB; it shares the list's done fade and drop looks. Margins
//! and the like (a board stack's gap) go on the element `build` returns.

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{col, el, text, El};

use super::list::{row_surface, DONE_OPACITY, DRAG_SOURCE_OPACITY};
use crate::icon::IconSize;
use crate::space::sp;
use crate::text::{self as type_, Family};
use crate::{style, theme};

type OnPress<S> = Rc<dyn Fn(&mut S)>;
type OnBounds<S> = Rc<dyn Fn(&mut S, [f32; 4])>;

/// One item on a board column, a gallery or a lane (`ItemCard`). Keyed `id`.
pub struct ItemCard<S> {
    id: String,
    selected: bool,
    done: bool,
    drop_target: bool,
    dragging: bool,
    quiet_title: bool,
    lead: Option<(String, String, El)>,
    title: String,
    meta: Option<El>,
    on_press: Option<OnPress<S>>,
    on_bounds: Option<OnBounds<S>>,
}

impl<S: 'static> ItemCard<S> {
    pub fn new(id: impl Into<String>, title: impl Into<String>) -> Self {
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
    pub fn lead(mut self, id: impl Into<String>, label: impl Into<String>, glyph: El) -> Self {
        self.lead = Some((id.into(), label.into(), glyph));
        self
    }

    /// A press on the card.
    pub fn on_press(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_press = Some(Rc::new(f));
        self
    }

    /// The card's box (`[x, y, w, h]` in window points), each time it is laid out somewhere new
    /// (a board's drop targets).
    pub fn on_bounds(mut self, f: impl Fn(&mut S, [f32; 4]) + 'static) -> Self {
        self.on_bounds = Some(Rc::new(f));
        self
    }

    /// The one meta line, indented past the lead control.
    pub fn meta(mut self, el: El) -> Self {
        self.meta = Some(el);
        self
    }

    pub fn build(self) -> El {
        let fade = if self.done { DONE_OPACITY } else { 1.0 };
        // `SELECTED_OPTION` on a card: the tint, and the ring in the selected tone, inside the
        // transparent border as every card's ring is.
        let ring = style::inset_ring(theme::c(if self.selected && !self.drop_target {
            Token::StateSelectedRing
        } else {
            Token::Hairline
        }));
        let radius = theme::px(Token::RadiusLg);
        let hover = theme::c(if self.selected {
            Token::StateSelectedHover
        } else {
            Token::StateHover
        });
        // The card is two boxes: the outer one paints the fill over the web's 1px transparent
        // border, the inner one holds the content and the `ring-1 ring-inset` inside that border.
        let mut card = col()
            .key(self.id.clone())
            .label(self.title.clone())
            .a11y_selected(self.selected)
            .min_w(0.0)
            .padding(1.0) // design-literal: the web's 1px transparent border
            .radius(radius)
            .fill(theme::c(Token::Card))
            .hover_fill(hover);
        if self.drop_target {
            let s = row_surface(false, true);
            card = card.fill(s.fill.unwrap_or_default());
            if let Some(r) = s.ring {
                card = card.box_shadow(r);
            }
        } else if self.selected {
            card = card.fill(theme::c(Token::StateSelected));
        }
        if self.dragging {
            card = card.opacity(DRAG_SOURCE_OPACITY);
        }
        if let Some(f) = self.on_press {
            card = style::ring(card).on_press(move |s: &mut S| f(s));
        }
        if let Some(f) = self.on_bounds {
            card = card.on_layout(move |s: &mut S, r: [f32; 4]| f(s, r));
        }
        let has_lead = self.lead.is_some();
        let indent = if has_lead { sp(6.0) } else { 0.0 };
        let title_style = type_::snug(type_::font(
            Family::Sans,
            Token::TextBase,
            Token::FontWeightRegular,
        ));
        // `h-lh` and `size-icon`: the glyph centred on the title's first line, in its slot.
        let lead = self.lead.map(|(id, label, glyph)| {
            let size = IconSize::Sm.px();
            let top = (title_style.line_px() - size) / 2.0;
            let left = (theme::px(Token::Icon) - size) / 2.0;
            el().key(id)
                .label(label)
                .absolute(
                    left + theme::px(Token::PadXSm),
                    top + theme::px(Token::PadYSm),
                )
                .size(size, size)
                .child(glyph)
        });
        let title = text(self.title)
            .font(title_style)
            .color(theme::c(if self.quiet_title {
                Token::MutedForeground
            } else {
                Token::CardForeground
            }))
            .min_w(0.0)
            .pl(indent)
            .opacity(fade);
        let meta = self.meta.map(|m| {
            rune::row()
                .flex_wrap()
                .items_center()
                .gap(sp(2.5))
                .min_w(0.0)
                .pl(indent)
                .opacity(fade)
                .child(m)
        });
        card.child(
            col()
                .gap(sp(1.0))
                .min_w(0.0)
                .px(theme::px(Token::PadXSm))
                .py(theme::px(Token::PadYSm))
                .radius(radius - 1.0) // design-literal: inside the border's 1px
                .box_shadow(ring)
                .child(title)
                .children(meta)
                .children(lead),
        )
    }
}

/// Quiet text for a card's meta line (`text-xs text-muted-foreground`).
pub fn card_meta(content: impl Into<String>) -> El {
    type_::styled(
        content,
        type_::font(Family::Sans, Token::TextXs, Token::FontWeightRegular),
        Token::MutedForeground,
    )
}
