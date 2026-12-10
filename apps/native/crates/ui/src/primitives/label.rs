//! A field's label (`label.tsx`: font-sans text-sm font-medium leading-none). Pressing it focuses
//! the control it names, as a `<label for>` does.

use moduo_tokens::Token;
use rune::El;

use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

/// A field's label (`<Label>`).
#[derive(Clone, Debug)]
pub struct Label {
    text: String,
    control: Option<String>,
    disabled: bool,
    key: Option<String>,
}

impl Label {
    pub fn new(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            control: None,
            disabled: false,
            key: None,
        }
    }

    /// The key of the control a press on the label focuses.
    pub fn for_control(mut self, key: impl Into<String>) -> Self {
        self.control = Some(key.into());
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// The element key (default `label-<text>`).
    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    pub fn build(self) -> El {
        let style = text::font(Family::Sans, Token::TextSm, Token::FontWeightMedium);
        // leading-none: one line is the size itself.
        let style = style.lh(style.size);
        let key = self.key.unwrap_or_else(|| format!("label-{}", self.text));
        let el = rune::row()
            .key(key)
            .role("label")
            .center_y()
            .gap(sp(2.))
            .child(
                rune::text(self.text)
                    .font(style)
                    .color(theme::c(Token::Foreground)),
            );
        let el = if self.disabled { el.opacity(0.5) } else { el };
        match self.control {
            Some(control) if !self.disabled => {
                el.on_press_tx_any(move |tx| tx.focus(control.clone(), false))
            }
            _ => el,
        }
    }
}
