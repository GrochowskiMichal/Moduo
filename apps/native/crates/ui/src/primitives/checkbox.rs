//! A checkbox (`checkbox.tsx`): 16px, rounded-sm, filled with the accent when checked. A press,
//! Space or Return toggles it; a disabled one sits at half opacity and answers nothing.

use moduo_tokens::Token;
use rune::El;

use crate::icon::{icon_px, IconName};
use crate::space::sp;
use crate::{focus, theme};

type Attach = Box<dyn FnOnce(El) -> El>;

/// A checkbox (`Checkbox` in checkbox.tsx). Controlled: the caller owns `checked`.
pub struct Checkbox {
    key: String,
    checked: bool,
    disabled: bool,
    invalid: bool,
    label: Option<String>,
    on_change: Option<Attach>,
}

impl Checkbox {
    pub fn new(key: impl Into<String>, checked: bool) -> Self {
        Self {
            key: key.into(),
            checked,
            disabled: false,
            invalid: false,
            label: None,
            on_change: None,
        }
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    pub fn invalid(mut self, invalid: bool) -> Self {
        self.invalid = invalid;
        self
    }

    /// Its accessible name, when no visible label names it.
    pub fn label(mut self, label: impl Into<String>) -> Self {
        self.label = Some(label.into());
        self
    }

    /// Called with the new value.
    pub fn on_change<S: 'static>(mut self, f: impl Fn(&mut S, bool) + 'static) -> Self {
        let next = !self.checked;
        self.on_change = Some(Box::new(move |el: El| {
            el.on_press(move |s: &mut S| f(s, next))
        }));
        self
    }

    pub fn build(self) -> El {
        let edge = if self.invalid {
            Token::Destructive
        } else if self.checked {
            Token::Primary
        } else {
            Token::Border
        };
        let fill = if self.checked {
            Token::Primary
        } else {
            Token::Input
        };
        let key = self.key;
        let mut el = rune::row()
            .key(key.clone())
            .role("checkbox")
            .checked(self.checked)
            .center()
            .size(sp(4.0), sp(4.0))
            .radius(theme::px(Token::RadiusSm))
            .border(1.0, theme::c(edge))
            .fill(theme::c(fill));
        if let Some(label) = self.label {
            el = el.label(label);
        }
        if self.checked {
            el = el.child(icon_px(
                IconName::Check,
                sp(3.5),
                theme::c(Token::PrimaryForeground),
            ));
        }
        if self.disabled {
            return el.opacity(0.5).disabled(true);
        }
        // Filled when checked: the inner gap keeps the full ring visible (TH-2).
        if self.checked {
            el = el.child(focus::inner_gap(&key, theme::px(Token::RadiusSm)));
        }
        let el = focus::ring(el.focusable(true).press_on_return());
        match self.on_change {
            Some(attach) => attach(el),
            None => el,
        }
    }
}
