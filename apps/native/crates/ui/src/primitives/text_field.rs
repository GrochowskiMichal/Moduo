//! Text fields (`input.tsx`, `textarea.tsx`, `field-shell.ts`): one draft-and-commit field on
//! Rune's text engine (`rune::TextEdit`: selection, clipboard, undo, input methods, the Edit
//! shortcuts). The draft commits on Enter (⌘Enter in a multi-line field) or when focus leaves,
//! and Esc puts back the last committed text (`useDraftField`).
//!
//! The caller keeps a [`TextFieldState`] in its window state, passes it to the view, and hands
//! the builder a lens that finds it again in handlers:
//!
//! ```ignore
//! TextField::new("name", &s.name, |s: &mut App| &mut s.name)
//!     .on_commit(|s: &mut App, text| s.rename(text))
//!     .build()
//! ```

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{edit_access, El, Key, KeyEvent, TextEdit, Tx};

use crate::space::sp;
use crate::text::{self, Family};
use crate::{focus, theme};

/// The field's surface (`field-shell.ts`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum FieldVariant {
    /// A visible well: the input fill and a border (standalone forms).
    #[default]
    Filled,
    /// Transparent at rest; a hairline and the hover fill on hover (inline edits).
    Ghost,
    /// No chrome at all, until focused (inline titles and renames).
    Bare,
}

/// The control rung: `--ctrl-h-sm` or `--ctrl-h`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum FieldSize {
    Sm,
    #[default]
    Md,
}

impl FieldSize {
    pub fn height(self) -> Token {
        match self {
            FieldSize::Sm => Token::CtrlHSm,
            FieldSize::Md => Token::CtrlH,
        }
    }
}

/// What a field keeps between view passes: Rune's editor (the draft, caret, selection, undo,
/// composition) and the last committed text.
#[derive(Clone, Debug, Default)]
pub struct TextFieldState {
    /// The editor. Read `edit.text` for the draft; set text through [`Self::set_value`].
    pub edit: TextEdit,
    committed: String,
}

impl TextFieldState {
    /// A field holding `value`, committed.
    pub fn new(value: impl Into<String>) -> Self {
        let value = value.into();
        Self {
            edit: TextEdit::new(value.clone()),
            committed: value,
        }
    }

    /// The text in the field now (the draft).
    pub fn value(&self) -> &str {
        &self.edit.text
    }

    /// The last committed text.
    pub fn committed(&self) -> &str {
        &self.committed
    }

    /// Puts a value in, committed (the owner's value changed). Undo starts afresh.
    pub fn set_value(&mut self, value: impl Into<String>) {
        let value = value.into();
        self.edit.replace_text(value.clone());
        self.committed = value;
    }

    /// Whether the field has focus.
    pub fn is_focused(&self) -> bool {
        self.edit.focused
    }

    /// Asks for focus on the next view pass (or use `Tx::focus(key)` in a handler).
    pub fn focus(&mut self) {
        self.edit.focused = true;
    }

    /// Commits the draft: the new committed text when it changed (or always, `force`).
    pub fn commit(&mut self, force: bool) -> Option<String> {
        if force || self.edit.text != self.committed {
            self.committed = self.edit.text.clone();
            return Some(self.committed.clone());
        }
        None
    }

    /// Drops the draft and puts the committed text back.
    pub fn cancel(&mut self) {
        let committed = self.committed.clone();
        let focused = self.edit.focused;
        self.edit.replace_text(committed);
        self.edit.focused = focused;
    }
}

/// Pins a closure to the lens signature, so Rust ties the returned borrow to the state:
/// `field_access(move |s: &mut App| &mut s.rows[i].title)`.
pub fn field_access<S, F: for<'a> Fn(&'a mut S) -> &'a mut TextFieldState>(f: F) -> F {
    f
}

type Lens<S> = Rc<dyn for<'a> Fn(&'a mut S) -> &'a mut TextFieldState>;
type OnText<S> = Rc<dyn Fn(&mut S, &str)>;
type OnTextTx<S> = Rc<dyn Fn(&mut S, &str, &mut Tx)>;
type OnUnit<S> = Rc<dyn Fn(&mut S)>;

/// A text field (`Input`, `Textarea`). One line unless [`Self::multi_line`].
pub struct TextField<'a, S> {
    key: String,
    state: &'a TextFieldState,
    lens: Lens<S>,
    multi: Option<(usize, usize)>,
    variant: FieldVariant,
    size: FieldSize,
    invalid: bool,
    disabled: bool,
    placeholder: String,
    ring: bool,
    flush: bool,
    face: (Family, Token),
    text_size: Token,
    on_change: Option<OnText<S>>,
    on_submit: Option<OnTextTx<S>>,
    on_commit: Option<OnText<S>>,
    on_cancel: Option<OnUnit<S>>,
    on_blur: Option<OnText<S>>,
    input_hook: Option<Box<dyn FnOnce(El) -> El>>,
}

impl<'a, S: 'static> TextField<'a, S> {
    /// A one-line field keyed `key` (the editor's key; its box is `<key>-shell`).
    pub fn new(
        key: impl Into<String>,
        state: &'a TextFieldState,
        lens: impl for<'b> Fn(&'b mut S) -> &'b mut TextFieldState + 'static,
    ) -> Self {
        Self {
            key: key.into(),
            state,
            lens: Rc::new(lens),
            multi: None,
            variant: FieldVariant::default(),
            size: FieldSize::default(),
            invalid: false,
            disabled: false,
            placeholder: String::new(),
            ring: false,
            flush: false,
            face: (Family::Sans, Token::FontWeightRegular),
            text_size: Token::TextBase,
            on_change: None,
            on_submit: None,
            on_commit: None,
            on_cancel: None,
            on_blur: None,
            input_hook: None,
        }
    }

    /// A field that grows from `min_rows` to `max_rows`, then scrolls. Return breaks a line;
    /// ⌘Return submits.
    pub fn multi_line(mut self, min_rows: usize, max_rows: usize) -> Self {
        self.multi = Some((min_rows, max_rows));
        self
    }

    pub fn variant(mut self, variant: FieldVariant) -> Self {
        self.variant = variant;
        self
    }

    pub fn size(mut self, size: FieldSize) -> Self {
        self.size = size;
        self
    }

    pub fn invalid(mut self, invalid: bool) -> Self {
        self.invalid = invalid;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    pub fn placeholder(mut self, placeholder: impl Into<String>) -> Self {
        self.placeholder = placeholder.into();
        self
    }

    /// On: a frameless (`Bare`) field draws the controls' ring while focused. Off by default:
    /// a frameless field's caret is its focus mark (themes call 22); only a read-only one, which
    /// draws no caret, keeps the ring. Edged fields always mark focus on their edge.
    pub fn focus_ring(mut self, on: bool) -> Self {
        self.ring = on;
        self
    }

    /// No inset on a multi-line field: its text sits on the column's edge, as a bare
    /// `<textarea class="p-0">` does.
    pub fn flush(mut self, on: bool) -> Self {
        self.flush = on;
        self
    }

    /// Its text in another face and weight: a field standing in for a label's text (a rail row's
    /// `font-display font-medium`, `NavRowInput`).
    pub fn face(mut self, family: Family, weight: Token) -> Self {
        self.face = (family, weight);
        self
    }

    /// Its text in another size token (a comment box's `text-sm`, `FeedComposerInput`).
    pub fn text_size(mut self, size: Token) -> Self {
        self.text_size = size;
        self
    }

    /// The draft changed (each edit).
    pub fn on_change(mut self, f: impl Fn(&mut S, &str) + 'static) -> Self {
        self.on_change = Some(Rc::new(f));
        self
    }

    /// Enter (⌘Enter in a multi-line field): the draft is committed first.
    pub fn on_submit(mut self, f: impl Fn(&mut S, &str) + 'static) -> Self {
        self.on_submit = Some(Rc::new(move |s: &mut S, t: &str, _: &mut Tx| f(s, t)));
        self
    }

    /// [`Self::on_submit`] with the transaction (to move focus on).
    pub fn on_submit_tx(mut self, f: impl Fn(&mut S, &str, &mut Tx) + 'static) -> Self {
        self.on_submit = Some(Rc::new(f));
        self
    }

    /// The draft was committed: Enter, or focus leaving with a change (`TextFieldEvent::Commit`).
    pub fn on_commit(mut self, f: impl Fn(&mut S, &str) + 'static) -> Self {
        self.on_commit = Some(Rc::new(f));
        self
    }

    /// Esc: the draft was dropped and the committed text put back.
    pub fn on_cancel(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_cancel = Some(Rc::new(f));
        self
    }

    /// Focus left the field (after any commit), with the committed text.
    pub fn on_blur(mut self, f: impl Fn(&mut S, &str) + 'static) -> Self {
        self.on_blur = Some(Rc::new(f));
        self
    }

    /// Something more on the editor element itself (a number field's arrow steps).
    pub(crate) fn input_hook(mut self, f: impl FnOnce(El) -> El + 'static) -> Self {
        self.input_hook = Some(Box::new(f));
        self
    }

    pub fn build(self) -> El {
        let focused = self.state.edit.focused && !self.disabled;
        let style = text::font(self.face.0, self.text_size, self.face.1);
        let fg = theme::c(Token::Foreground);
        let mut input = rune::text_input(&self.state.edit, style)
            .key(self.key.clone())
            .color(fg)
            .placeholder(self.placeholder.clone(), theme::c(Token::MutedForeground))
            .caret(theme::caret(fg), theme::c(Token::TextSelection))
            .grow(1.0)
            .shrink()
            .min_w(0.0);
        if !self.placeholder.is_empty() {
            input = input.label(self.placeholder.clone());
        }
        input = match self.multi {
            None => input.single_line(),
            Some(_) => input.return_inserts_newline(true),
        };
        if self.invalid {
            input = input.invalid(true);
        }
        if self.disabled {
            input = input.disabled(true);
        } else {
            input = self.wire(input);
        }
        if let Some(hook) = self.input_hook {
            input = hook(input);
        }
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
        let edge_focus = focus::edge_color();
        shell = match self.variant {
            FieldVariant::Filled => shell
                .border(
                    1.0,
                    if focused {
                        edge_focus
                    } else {
                        theme::c(Token::Border)
                    },
                )
                .fill(theme::c(Token::Input)),
            FieldVariant::Ghost => {
                let hover_fill = theme::c(Token::StateHover);
                let shell = if focused {
                    shell.border(1.0, edge_focus).fill(hover_fill)
                } else {
                    shell.border(1.0, rune::Color::TRANSPARENT)
                };
                shell
                    .hover_border(theme::c(Token::Hairline))
                    .hover_fill(hover_fill)
            }
            FieldVariant::Bare if focused && self.ring => shell.box_shadow(focus::ring_shadow()),
            FieldVariant::Bare => shell,
        };
        if self.invalid {
            shell = shell
                .border(1.0, theme::c(Token::Destructive))
                .box_shadow(focus::invalid_ring_shadow());
        }
        if self.disabled {
            shell = shell.opacity(0.5);
        }
        shell.child(input)
    }

    /// The editor's handlers: edits, Enter, Esc and blur.
    fn wire(&self, input: El) -> El {
        let lens = self.lens.clone();
        let mut input = input.on_edit(edit_access(move |s: &mut S| &mut lens(s).edit));

        if let Some(f) = self.on_change.clone() {
            let lens = self.lens.clone();
            input = input.on_input_change(move |s: &mut S, _| {
                let text = lens(s).value().to_string();
                f(s, &text);
            });
        }

        let (lens, commit, submit) = (
            self.lens.clone(),
            self.on_commit.clone(),
            self.on_submit.clone(),
        );
        input = input.on_submit(move |s: &mut S, tx: &mut Tx| {
            let text = lens(s).commit(true).unwrap_or_default();
            if let Some(f) = &commit {
                f(s, &text);
            }
            if let Some(f) = &submit {
                f(s, &text, tx);
            }
        });

        let (lens, cancel) = (self.lens.clone(), self.on_cancel.clone());
        input = input.on_input_key(move |s: &mut S, ev: &KeyEvent, _| {
            if ev.key != Key::Escape || ev.mods != Default::default() {
                return false;
            }
            lens(s).cancel();
            if let Some(f) = &cancel {
                f(s);
            }
            true
        });

        let (lens, commit, blur) = (
            self.lens.clone(),
            self.on_commit.clone(),
            self.on_blur.clone(),
        );
        input.on_focus_lost(move |s: &mut S, _| {
            if let Some(text) = lens(s).commit(false) {
                if let Some(f) = &commit {
                    f(s, &text);
                }
            }
            if let Some(f) = &blur {
                let text = lens(s).committed().to_string();
                f(s, &text);
            }
        })
    }
}
