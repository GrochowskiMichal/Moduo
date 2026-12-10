//! A radio group (`radio-group.tsx`): one Tab stop; the arrows move the choice and wrap, as Radix
//! does. Each item is a 16px circle with the accent dot when chosen.
//!
//! On Rune's roving focus (`focus_group`): the chosen item is the group's Tab stop, and an arrow
//! focuses the next item and chooses it (radio items follow focus).

use std::rc::Rc;

use moduo_tokens::Token;
use rune::El;

use crate::space::sp;
use crate::text::{self, Family};
use crate::{focus, theme};

type Attach = Rc<dyn Fn(El, String) -> El>;

/// A radio group (`RadioGroup` in radio-group.tsx). Controlled: the caller owns the choice.
pub struct RadioGroup {
    key: String,
    selected: String,
    options: Vec<(String, String)>,
    disabled: bool,
    on_change: Option<Attach>,
}

impl RadioGroup {
    /// Items are keyed `<key>-<value>`.
    pub fn new(key: impl Into<String>, selected: impl Into<String>) -> Self {
        Self {
            key: key.into(),
            selected: selected.into(),
            options: Vec::new(),
            disabled: false,
            on_change: None,
        }
    }

    /// One choice: its value and its label.
    pub fn option(mut self, value: impl Into<String>, label: impl Into<String>) -> Self {
        self.options.push((value.into(), label.into()));
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// Called with the chosen value.
    pub fn on_change<S: 'static>(mut self, f: impl Fn(&mut S, &str) + 'static) -> Self {
        let f = Rc::new(f);
        self.on_change = Some(Rc::new(move |el: El, value: String| {
            let f = f.clone();
            el.on_press(move |s: &mut S| f(s, &value))
        }));
        self
    }

    pub fn build(self) -> El {
        let mut group = rune::col()
            .key(self.key.clone())
            .role("radiogroup")
            .focus_group()
            .gap(sp(3.0));
        if self.disabled {
            group = group.opacity(0.5).disabled(true);
        }
        for (value, label) in self.options {
            let chosen = value == self.selected;
            let mut circle = rune::row()
                .center()
                .size(sp(4.0), sp(4.0))
                .radius(sp(2.0))
                .border(
                    1.0,
                    theme::c(if chosen {
                        Token::Primary
                    } else {
                        Token::Border
                    }),
                )
                .fill(theme::c(Token::Input));
            if chosen {
                circle = circle.child(
                    rune::el()
                        .size(sp(2.0), sp(2.0))
                        .radius(sp(1.0))
                        .fill(theme::c(Token::Primary)),
                );
            }
            let words = rune::text(label.clone())
                .font(text::font(
                    Family::Sans,
                    Token::TextSm,
                    Token::FontWeightRegular,
                ))
                .color(theme::c(Token::Foreground));
            let mut item = rune::row()
                .key(format!("{}-{value}", self.key))
                .role("radio")
                .label(label)
                .checked(chosen)
                .focus_selected(chosen)
                .items_center()
                .gap(sp(2.0))
                .child(circle)
                .child(words);
            if self.disabled {
                item = item.disabled(true);
            } else {
                item = focus::ring(item.focusable(true));
                if let Some(attach) = &self.on_change {
                    item = attach(item, value);
                }
            }
            group = group.child(item);
        }
        group
    }
}
