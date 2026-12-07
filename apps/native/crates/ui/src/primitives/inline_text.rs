//! Text with chips in it (`CommentBody`: a comment's references as inline chips), laid out as one
//! run the way the browser lays out an inline-flex chip in a paragraph: breaks only at spaces, a
//! space at a line's end hangs, a chip never breaks inside and stays glued to the text it
//! touches, `\n` breaks as written (`whitespace-pre-wrap`).
//!
//! On Rune this is one text element whose chips are its pills (`El::pills`): Rune shapes and
//! wraps the run and keeps each pill's label whole. A chip is the `xs` chip
//! (`chipClasses({ size: "xs" })` with `mx-px`): the display face at text-sm, a hairline ring,
//! radius md, `px-1.5`, its icon before the words.

use std::ops::Range;

use moduo_tokens::Token;
use rune::{El, PillStyle, Span, TextStyle};

use crate::icon::IconName;
use crate::space::sp;
use crate::text;
use crate::theme;

/// One piece of the run.
#[derive(Clone, Debug, PartialEq)]
pub enum Inline {
    Text(String),
    /// A chip: its icon and words; `quiet` sets both in the subtle colour ("Private item").
    Chip {
        icon: IconName,
        label: String,
        quiet: bool,
    },
}

impl Inline {
    pub fn text(s: impl Into<String>) -> Self {
        Inline::Text(s.into())
    }

    pub fn chip(icon: IconName, label: impl Into<String>) -> Self {
        Inline::Chip {
            icon,
            label: label.into(),
            quiet: false,
        }
    }

    /// A chip in the subtle colour (a reference you can't open).
    pub fn quiet_chip(icon: IconName, label: impl Into<String>) -> Self {
        Inline::Chip {
            icon,
            label: label.into(),
            quiet: true,
        }
    }
}

/// Text with inline chips, wrapping as one run.
pub struct InlineText {
    key: Option<String>,
    pieces: Vec<Inline>,
    font: TextStyle,
    color: Token,
}

impl InlineText {
    /// In the body face at text-base, foreground, unless told otherwise.
    pub fn new(pieces: Vec<Inline>) -> Self {
        Self {
            key: None,
            pieces,
            font: text::body(Token::TextBase),
            color: Token::Foreground,
        }
    }

    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    /// The run's text style (the chips keep theirs).
    pub fn font(mut self, font: TextStyle) -> Self {
        self.font = font;
        self
    }

    /// The run's text colour.
    pub fn color(mut self, color: Token) -> Self {
        self.color = color;
        self
    }

    /// The run as one string, and each chip's byte range in it with the chip's piece.
    pub fn layout(&self) -> (String, Vec<(Range<usize>, &Inline)>) {
        let mut s = String::new();
        let mut chips = Vec::new();
        for p in &self.pieces {
            match p {
                Inline::Text(t) => s.push_str(t),
                Inline::Chip { label, .. } => {
                    let start = s.len();
                    s.push_str(label);
                    chips.push((start..s.len(), p));
                }
            }
        }
        (s, chips)
    }

    pub fn build(self) -> El {
        let (content, chips) = self.layout();
        let chip_font = text::font(
            text::Family::Display,
            Token::TextSm,
            Token::FontWeightRegular,
        );
        let spans: Vec<Span> = chips
            .iter()
            .map(|(r, _)| {
                Span::new(r.start, r.end)
                    .size(chip_font.size)
                    .weight(chip_font.weight)
            })
            .collect();
        let ring = theme::c(Token::Hairline);
        let pills: Vec<(Range<usize>, PillStyle)> = chips
            .iter()
            .filter_map(|(r, p)| match p {
                Inline::Chip { icon, quiet, .. } => {
                    let fg = if *quiet {
                        Token::SubtleForeground
                    } else {
                        Token::Foreground
                    };
                    let style = PillStyle::new()
                        .bg(rune::Color::TRANSPARENT)
                        .fg(theme::c(fg))
                        .icon(icon.icon())
                        .ring(ring, 1.0) // design-literal: ring-1
                        .radius(theme::px(Token::RadiusMd))
                        .pad_x(sp(1.5))
                        .margin_x(sp(0.25));
                    Some((r.clone(), style))
                }
                Inline::Text(_) => None,
            })
            .collect();
        let el = rune::text(content)
            .font(self.font)
            .color(theme::c(self.color))
            .wrap()
            .spans(spans)
            .pills(pills);
        match self.key {
            Some(k) => el.key(k),
            None => el,
        }
    }
}
