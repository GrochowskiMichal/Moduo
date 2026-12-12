//! The small drawing parts Templates and Import share: a one-line field over a model's
//! `rune::TextEdit` (the `Input` look of `moduo_ui`'s `TextField`, which keeps its own state
//! instead), muted and plain lines, and a labelled block.

use std::rc::Rc;

use moduo_ui::focus;
use moduo_ui::primitives::FieldSize;
use moduo_ui::rune::{self, El, TextEdit, Tx};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::{theme, Token};

type Hook<S> = Rc<dyn Fn(&mut S)>;

/// A one-line field over a `TextEdit` the model keeps (`lens` finds it in the window's state).
pub struct EditField<S> {
    key: String,
    placeholder: String,
    disabled: bool,
    weight: Token,
    size: Token,
    lens: Rc<dyn for<'a> Fn(&'a mut S) -> &'a mut TextEdit>,
    on_change: Option<Hook<S>>,
    on_submit: Option<Hook<S>>,
}

impl<S: 'static> EditField<S> {
    pub fn new(
        key: impl Into<String>,
        lens: impl for<'a> Fn(&'a mut S) -> &'a mut TextEdit + 'static,
    ) -> Self {
        Self {
            key: key.into(),
            placeholder: String::new(),
            disabled: false,
            weight: Token::FontWeightRegular,
            size: Token::TextSm,
            lens: Rc::new(lens),
            on_change: None,
            on_submit: None,
        }
    }

    pub fn placeholder(mut self, p: impl Into<String>) -> Self {
        self.placeholder = p.into();
        self
    }

    pub fn disabled(mut self, d: bool) -> Self {
        self.disabled = d;
        self
    }

    /// The text in another size and weight (the editor's name).
    pub fn face(mut self, size: Token, weight: Token) -> Self {
        self.size = size;
        self.weight = weight;
        self
    }

    /// After each edit.
    pub fn on_change(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_change = Some(Rc::new(f));
        self
    }

    /// Enter.
    pub fn on_submit(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_submit = Some(Rc::new(f));
        self
    }

    pub fn build(self, edit: &TextEdit) -> El {
        let fg = theme::c(Token::Foreground);
        let mut input = rune::text_input(edit, text::font(Family::Sans, self.size, self.weight))
            .key(self.key.clone())
            .single_line()
            .color(fg)
            .placeholder(self.placeholder.clone(), theme::c(Token::MutedForeground))
            .caret(theme::caret(fg), theme::c(Token::TextSelection))
            .grow(1.0)
            .shrink()
            .min_w(0.0);
        if !self.placeholder.is_empty() {
            input = input.label(self.placeholder.clone());
        }
        if self.disabled {
            input = input.disabled(true);
        } else {
            let lens = self.lens.clone();
            input = input.on_edit(rune::edit_access(move |s: &mut S| lens(s)));
            if let Some(f) = self.on_change.clone() {
                input = input.on_input_change(move |s: &mut S, _: &mut Tx| f(s));
            }
            if let Some(f) = self.on_submit.clone() {
                input = input.on_submit(move |s: &mut S, _: &mut Tx| f(s));
            }
        }
        let focused = edit.focused && !self.disabled;
        let mut shell = rune::row()
            .key(format!("{}-shell", self.key))
            .w_full()
            .min_w(0.0)
            .items_center()
            .px(sp(3.0))
            .h(theme::px(FieldSize::Md.height()))
            .radius(theme::px(Token::RadiusMd))
            .fill(theme::c(Token::Input))
            .border(
                1.0,
                if focused {
                    focus::edge_color()
                } else {
                    theme::c(Token::Border)
                },
            );
        if self.disabled {
            shell = shell.opacity(0.5);
        }
        shell.child(input)
    }
}

/// A line of text in the dialog's size, in a colour token.
pub fn line(s: impl Into<String>, color: Token) -> El {
    text::styled(
        s,
        text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
        color,
    )
    .wrap()
}

/// A keyed line a test (and a reader) finds by its words.
pub fn keyed_line(key: impl Into<String>, s: impl Into<String>, color: Token) -> El {
    let s = s.into();
    line(s.clone(), color).key(key).label(s)
}

/// A small (xs) line.
pub fn small(s: impl Into<String>, color: Token) -> El {
    text::styled(
        s,
        text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular),
        color,
    )
    .wrap()
}

/// A field's label over it (`gap-1.5`).
pub fn labelled(label: &str, field: El) -> El {
    rune::col()
        .gap(sp(1.5))
        .child(line(label, Token::MutedForeground))
        .child(field)
}

/// Buttons at a footer's end (`gap-2`).
pub fn footer(buttons: Vec<El>) -> El {
    rune::row().justify_end().gap(sp(2.)).children(buttons)
}
