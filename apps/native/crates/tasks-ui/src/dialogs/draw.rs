//! What the Tasks dialogs draw alike: the keyed title (tests and readers find it by key, so the
//! dialogs draw their own heading inside a bare `Dialog`), a line of words, a dialog's padded
//! body, and a one-line name field over a model's `rune::TextEdit`.

use moduo_ui::primitives::{Button, ButtonSize, ButtonVariant, Dialog, Overlays};
use moduo_ui::rune::{self, El, Key, KeyEvent, TextEdit, Tx};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::{theme, Token};

use crate::host::{on, on_tx, TasksHost};
use crate::ui::TasksUi;

/// A dialog's title (`DialogTitle`'s type), keyed and labelled with its words.
pub fn title(key: &str, words: &str) -> El {
    text::styled(
        words,
        text::snug(text::font(
            Family::Display,
            Token::TextLg,
            Token::FontWeightRegular,
        )),
        Token::Foreground,
    )
    .wrap()
    .key(key)
    .label(words)
}

/// A line of body words, muted or plain.
pub fn line(words: impl Into<String>, muted: bool) -> El {
    text::styled(
        words,
        text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
        if muted {
            Token::MutedForeground
        } else {
            Token::Foreground
        },
    )
    .wrap()
}

/// The same, keyed and labelled (a line a test reads).
pub fn keyed_line(key: &str, words: &str, muted: bool) -> El {
    line(words, muted).key(key).label(words)
}

/// A small text button that runs `f` on the Tasks state (a field it asks to focus takes focus).
pub fn button<S: TasksHost>(
    key: impl Into<String>,
    label: impl Into<String>,
    variant: ButtonVariant,
    f: impl Fn(&mut TasksUi) + 'static,
) -> Button {
    Button::new(label)
        .key(key)
        .variant(variant)
        .size(ButtonSize::Sm)
        .on_press_tx(on_tx::<S>(f))
}

/// A bare dialog keyed `key`, named `name`, holding `body` padded as a dialog is, closed by Esc,
/// a press outside or its ×, which run `close`.
pub fn dialog<S: TasksHost>(
    key: &str,
    name: &str,
    body: El,
    close: impl Fn(&mut TasksUi) + 'static,
    close_button: bool,
    ov: &mut Overlays,
) {
    Dialog::<S>::new(key)
        .title(name)
        .bare(sp(128.), None)
        .close_button(close_button)
        .content(rune::col().w_full().padding(sp(6.)).gap(sp(3.)).child(body))
        .on_close(on::<S>(close))
        .build(ov);
}

/// A one-line name field over a model's draft (`Input`'s filled well): Enter runs `submit`, Esc
/// runs `cancel` (and is taken, so the dialog stays open).
pub fn name_field<S: TasksHost>(
    key: &str,
    edit: &TextEdit,
    placeholder: &str,
    lens: impl for<'a> Fn(&'a mut TasksUi) -> &'a mut TextEdit + 'static,
    submit: impl Fn(&mut TasksUi) + 'static,
    cancel: impl Fn(&mut TasksUi) + 'static,
) -> El {
    let fg = theme::c(Token::Foreground);
    let (submit, cancel) = (on::<S>(submit), on::<S>(cancel));
    let mut input = rune::text_input(
        edit,
        text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
    )
    .key(key)
    .single_line()
    .color(fg)
    .placeholder(placeholder, theme::c(Token::MutedForeground))
    .caret(theme::caret(fg), theme::c(Token::TextSelection))
    .grow(1.0)
    .min_w(0.0)
    .on_edit(rune::edit_access(move |s: &mut S| lens(s.tasks())))
    .on_submit(move |s: &mut S, _: &mut Tx| submit(s))
    .on_input_key(move |s: &mut S, ev: &KeyEvent, _: &mut Tx| {
        if ev.key != Key::Escape {
            return false;
        }
        cancel(s);
        true
    });
    if !placeholder.is_empty() {
        input = input.label(placeholder);
    }
    let focused = edit.focused;
    rune::row()
        .key(format!("{key}-shell"))
        .w_full()
        .min_w(0.0)
        .items_center()
        .px(sp(3.))
        .h(theme::px(Token::CtrlHSm))
        .radius(theme::px(Token::RadiusMd))
        .fill(theme::c(Token::Input))
        .border(
            1.0,
            if focused {
                moduo_ui::focus::edge_color()
            } else {
                theme::c(Token::Border)
            },
        )
        .child(input)
}
