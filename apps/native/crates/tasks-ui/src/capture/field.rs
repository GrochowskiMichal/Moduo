//! A text field over a bare `rune::TextEdit` held in a Tasks sub-state (Focus's capture, quick
//! add, the hand-off form, the time entries). `moduo_ui`'s `TextField` keeps its draft in a
//! `TextFieldState`; the Tasks models keep plain `TextEdit`s (the commit is the surface's method,
//! never the field's), so this draws the same shell (`field-shell.ts`: Filled, Bare) around Rune's
//! editor and reports ⏎, ⌘⏎ and Esc to the surface.
//!
//! Lenses land on a `TextEdit` that may live in an `Option` (an open dialog): the surface keeps a
//! `scratch` edit for the pass after it closed.

use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::primitives::{FieldSize, FieldVariant};
use moduo_ui::rune::{self, edit_access, El, Key, KeyEvent, TextEdit, Tx};
use moduo_ui::text::{self, Family};
use moduo_ui::{focus, sp, theme};

type Lens<S> = Rc<dyn for<'a> Fn(&'a mut S) -> &'a mut TextEdit>;
type OnTx<S> = Rc<dyn Fn(&mut S, &mut Tx)>;

/// A field drawn over a `TextEdit` (see the module doc).
pub struct EditField<'a, S> {
    key: String,
    edit: &'a TextEdit,
    lens: Lens<S>,
    variant: FieldVariant,
    size: FieldSize,
    placeholder: String,
    ring: bool,
    face: (Family, Token),
    text_size: Token,
    multi: Option<(usize, usize)>,
    flush: bool,
    on_submit: Option<OnTx<S>>,
    on_more: Option<OnTx<S>>,
    on_cancel: Option<OnTx<S>>,
}

impl<'a, S: 'static> EditField<'a, S> {
    /// A one-line Filled field keyed `key` (its box is `<key>-shell`).
    pub fn new(
        key: impl Into<String>,
        edit: &'a TextEdit,
        lens: impl for<'b> Fn(&'b mut S) -> &'b mut TextEdit + 'static,
    ) -> Self {
        Self {
            key: key.into(),
            edit,
            lens: Rc::new(lens),
            variant: FieldVariant::Filled,
            size: FieldSize::Md,
            placeholder: String::new(),
            ring: false,
            face: (Family::Sans, Token::FontWeightRegular),
            text_size: Token::TextBase,
            multi: None,
            flush: false,
            on_submit: None,
            on_more: None,
            on_cancel: None,
        }
    }

    pub fn variant(mut self, variant: FieldVariant) -> Self {
        self.variant = variant;
        self
    }

    pub fn size(mut self, size: FieldSize) -> Self {
        self.size = size;
        self
    }

    pub fn placeholder(mut self, placeholder: impl Into<String>) -> Self {
        self.placeholder = placeholder.into();
        self
    }

    pub fn focus_ring(mut self, on: bool) -> Self {
        self.ring = on;
        self
    }

    pub fn face(mut self, family: Family, weight: Token) -> Self {
        self.face = (family, weight);
        self
    }

    pub fn text_size(mut self, size: Token) -> Self {
        self.text_size = size;
        self
    }

    /// Grows from `min` to `max` lines; ⇧⏎ breaks a line, ⏎ submits.
    pub fn multi_line(mut self, min: usize, max: usize) -> Self {
        self.multi = Some((min, max));
        self
    }

    /// No inset on a multi-line field (a bare `<textarea class="p-0">`).
    pub fn flush(mut self, on: bool) -> Self {
        self.flush = on;
        self
    }

    /// ⏎.
    pub fn on_submit(mut self, f: impl Fn(&mut S, &mut Tx) + 'static) -> Self {
        self.on_submit = Some(Rc::new(f));
        self
    }

    /// ⌘⏎ (quick add's Create more).
    pub fn on_more(mut self, f: impl Fn(&mut S, &mut Tx) + 'static) -> Self {
        self.on_more = Some(Rc::new(f));
        self
    }

    /// Esc.
    pub fn on_cancel(mut self, f: impl Fn(&mut S, &mut Tx) + 'static) -> Self {
        self.on_cancel = Some(Rc::new(f));
        self
    }

    pub fn build(self) -> El {
        let focused = self.edit.focused;
        let style = text::font(self.face.0, self.text_size, self.face.1);
        let fg = theme::c(Token::Foreground);
        let lens = self.lens.clone();
        let mut input = rune::text_input(self.edit, style)
            .key(self.key.clone())
            .color(fg)
            .placeholder(self.placeholder.clone(), theme::c(Token::MutedForeground))
            .caret(theme::caret(fg), theme::c(Token::TextSelection))
            .grow(1.0)
            .shrink()
            .min_w(0.0)
            .on_edit(edit_access(move |s: &mut S| lens(s)));
        if !self.placeholder.is_empty() {
            input = input.label(self.placeholder.clone());
        }
        if self.multi.is_none() {
            input = input.single_line();
        }
        if let Some(f) = self.on_submit.clone() {
            input = input.on_submit(move |s: &mut S, tx: &mut Tx| f(s, tx));
        }
        let (more, cancel) = (self.on_more.clone(), self.on_cancel.clone());
        input = input.on_input_key(move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
            let plain = !ev.mods.shift && !ev.mods.alt && !ev.mods.ctrl;
            match (&ev.key, &more, &cancel) {
                (Key::Enter, Some(f), _) if ev.mods.cmd && plain => {
                    f(s, tx);
                    true
                }
                (Key::Escape, _, Some(f)) if ev.mods == Default::default() => {
                    f(s, tx);
                    true
                }
                _ => false,
            }
        });
        let input = match self.multi {
            Some((min, max)) => rune::auto_grow(input, min, max),
            None => input,
        };

        let pad = match (self.variant, self.size) {
            (FieldVariant::Bare, _) => 0.0,
            (_, FieldSize::Sm) => sp(2.5),
            (_, FieldSize::Md) => sp(3.0),
        };
        let mut shell = rune::row()
            .key(format!("{}-shell", self.key))
            .w_full()
            .min_w(0.0)
            .items_center()
            .px(pad)
            .radius(theme::px(Token::RadiusMd));
        shell = match self.multi {
            None => shell.h(theme::px(self.size.height())),
            Some(_) if self.flush => shell,
            Some(_) => shell.py(sp(2.0)),
        };
        shell = match self.variant {
            FieldVariant::Filled => shell
                .border(
                    1.0,
                    if focused {
                        focus::edge_color()
                    } else {
                        theme::c(Token::Border)
                    },
                )
                .fill(theme::c(Token::Input)),
            FieldVariant::Ghost => {
                let hover = theme::c(Token::StateHover);
                let shell = if focused {
                    shell.border(1.0, focus::edge_color()).fill(hover)
                } else {
                    shell.border(1.0, rune::Color::TRANSPARENT)
                };
                shell
                    .hover_border(theme::c(Token::Hairline))
                    .hover_fill(hover)
            }
            FieldVariant::Bare if focused && self.ring => shell.box_shadow(focus::ring_shadow()),
            FieldVariant::Bare => shell,
        };
        shell.child(input)
    }
}
