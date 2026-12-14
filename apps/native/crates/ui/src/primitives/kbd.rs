//! A key hint (`kbd.tsx`: rounded (`--radius`) border bg-muted px-1 py-0.5 font-mono text-2xs muted text).
//! Inside a button it goes bare (`bg-transparent`), and on the primary fill it takes the fill's
//! text and a 30 % edge of it (`border-primary-foreground/30 text-primary-foreground`, the Focus
//! card's Done ⏎).

use gpui_kit::{div, prelude::*, App, SharedString, Window};
use moduo_tokens::Token;

use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

/// How a key hint sits on what's under it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum KbdTone {
    /// On a surface: the muted fill.
    #[default]
    Muted,
    /// Inside a quiet button: no fill.
    Bare,
    /// Inside a primary button: the fill's own text colour.
    OnPrimary,
}

#[derive(IntoElement)]
pub struct Kbd {
    keys: SharedString,
    tone: KbdTone,
    id: Option<SharedString>,
    inline: bool,
}

impl Kbd {
    pub fn new(keys: impl Into<SharedString>) -> Self {
        Self {
            keys: keys.into(),
            tone: KbdTone::Muted,
            id: None,
            inline: false,
        }
    }

    pub fn tone(mut self, tone: KbdTone) -> Self {
        self.tone = tone;
        self
    }

    /// Inline in a line of words (`<kbd>` inside a `<p>`): its box is the glyphs' own height,
    /// not the line's, padding and border around that.
    pub fn inline(mut self) -> Self {
        self.inline = true;
        self
    }

    /// Findable by this id (named by its keys).
    pub fn id(mut self, id: impl Into<SharedString>) -> Self {
        self.id = Some(id.into());
        self
    }
}

impl RenderOnce for Kbd {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let (border, fill, fg) = match self.tone {
            KbdTone::Muted => (
                theme::color(cx, Token::Border),
                Some(theme::color(cx, Token::Muted)),
                theme::color(cx, Token::MutedForeground),
            ),
            KbdTone::Bare => (
                theme::color(cx, Token::Border),
                None,
                theme::color(cx, Token::MutedForeground),
            ),
            KbdTone::OnPrimary => (
                theme::color_alpha(cx, Token::PrimaryForeground, 30.0),
                None,
                theme::color(cx, Token::PrimaryForeground),
            ),
        };
        let el = div()
            .flex_none()
            .px(sp(1.))
            .py(sp(0.5))
            .rounded(theme::px(cx, Token::Radius))
            .border_1()
            .border_color(border)
            .when_some(fill, |el, f| el.bg(f))
            .text_color(fg)
            .child(text::Label::new(self.keys.clone()));
        let el = text::font(
            el,
            Family::Mono,
            Token::Text2xs,
            Token::FontWeightRegular,
            cx,
        );
        let el = if self.inline {
            el.line_height(gpui_kit::relative(1.)) // design-literal: an inline box's content area, 1em
        } else {
            el
        };
        match self.id {
            Some(id) => crate::findable(div().id(id).aria_label(self.keys))
                .flex_none()
                .flex()
                .child(el)
                .into_any_element(),
            None => el.into_any_element(),
        }
    }
}
