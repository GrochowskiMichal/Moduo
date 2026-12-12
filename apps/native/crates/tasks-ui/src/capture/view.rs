//! The capture dialogs' drawing (old `capture.rs`; app `tasks_focus.rs` `open_capture`, old
//! `quick_add.rs` `open_quick_add`): whichever is open goes on the modal layer, its field takes the
//! keyboard (`CaptureState::open` asks for it).

use moduo_tokens::Token;
use moduo_ui::primitives::{Dialog, Overlays};
use moduo_ui::rune::{self, El};
use moduo_ui::text;
use moduo_ui::{sp, theme};

use super::field::EditField;
use super::{paste_label, queue_label, quick_add_view, FIELD_KEY};
use crate::host::{on, on_tx, TasksHost};
use crate::ui::TasksUi;

fn sm(words: impl Into<String>, ink: Token) -> El {
    text::styled(words, text::body(Token::TextSm), ink)
}

/// Whichever capture is open, pushed onto the modal layer (nothing when none is): quick add
/// (`quick-add`, `sm:max-w-xl`, its top at 12 % of the window) or Focus's ("New task",
/// `focus-capture`). Esc, ✕ or a press outside closes it.
pub fn capture_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) {
    if t.capture.quick.is_some() {
        let mut nested = Overlays::default();
        let body = quick_add_view::<S>(t, &mut nested);
        Dialog::new("quick-add")
            .title("Capture")
            .bare(sp(144.), Some(0.12)) // design-literal: top-[12%]
            .close_button(false)
            .content(body)
            .nested(nested)
            .on_close(on::<S>(|t| t.capture.close()))
            .build(ov);
    } else if t.capture.dialog.is_some() {
        Dialog::new("focus-capture")
            .title("New task")
            .content(capture_dialog_view::<S>(t))
            .on_close(on::<S>(|t| t.capture.close()))
            .build(ov);
    }
}

/// Focus's capture: the field and the "Add to Focus" toggle (`capture_bar`). ⏎ adds and keeps the
/// field for the next one; Esc closes.
pub fn capture_dialog_view<S: TasksHost>(t: &TasksUi) -> El {
    let Some(d) = t.capture.dialog.as_ref() else {
        return rune::el();
    };
    let field = EditField::new(FIELD_KEY, &d.field, |s: &mut S| {
        let c = &mut s.tasks().capture;
        match c.dialog.as_mut() {
            Some(d) => &mut d.field,
            None => &mut c.scratch,
        }
    })
    .placeholder("Task name")
    .on_submit(on_tx::<S>(|t| t.capture.dialog_commit(&t.ctx, &mut t.out)))
    .on_cancel(on_tx::<S>(|t| t.capture.close()))
    .build();
    let label = queue_label(d.queue);
    let ink = if d.queue {
        Token::Foreground
    } else {
        Token::MutedForeground
    };
    let toggle = rune::row()
        .key("capture-queue")
        .role("button")
        .label(label)
        .focusable(true)
        .press_on_return()
        .child(sm(label, ink))
        .on_press(on::<S>(|t| t.capture.dialog_toggle_queue()));
    rune::col().gap(sp(1.)).child(
        rune::row()
            .items_center()
            .gap(sp(2.))
            .px(sp(2.))
            .py(sp(1.))
            .child(rune::el().grow(1.0).min_w(0.0).child(field))
            .child(moduo_ui::style::ring(toggle)),
    )
}

/// A recognised part of the words, with its × (`capture-pill-<i>`, `capture-pill-<i>-remove`).
pub fn pill_view<S: TasksHost>(
    i: usize,
    words: &str,
    on_remove: impl Fn(&mut TasksUi) + 'static,
) -> El {
    let remove = rune::el()
        .key(format!("capture-pill-{i}-remove"))
        .role("button")
        .label(format!("Remove {words}"))
        .child(sm("×", Token::MutedForeground))
        .hover_fill(theme::c(Token::StateHover))
        .radius(theme::px(Token::RadiusSm))
        .on_press_tx(on_tx::<S>(on_remove));
    rune::row()
        .items_center()
        .gap(sp(1.))
        .px(sp(1.5))
        .radius(theme::px(Token::RadiusSm))
        .fill(theme::c(Token::Muted))
        .child(
            rune::el()
                .key(format!("capture-pill-{i}"))
                .label(words.to_string())
                .child(text::styled(
                    words.to_string(),
                    text::body(Token::TextXs),
                    Token::Foreground,
                )),
        )
        .child(remove)
}

/// "Add 3 tasks" · "Keep as one" for a pasted list (`capture-paste`, `capture-paste-one`).
pub fn paste_offer_view<S: TasksHost>(
    count: usize,
    on_add: impl Fn(&mut TasksUi) + 'static,
    on_one: impl Fn(&mut TasksUi) + 'static,
) -> El {
    let label = paste_label(count);
    let link = |key: &str, words: &str, ink: Token| {
        moduo_ui::style::ring(
            rune::el()
                .key(key.to_string())
                .role("button")
                .label(words.to_string())
                .focusable(true)
                .press_on_return()
                .child(sm(words.to_string(), ink)),
        )
    };
    rune::row()
        .items_center()
        .gap(sp(2.))
        .child(link("capture-paste", &label, Token::Foreground).on_press(on::<S>(on_add)))
        .child(
            link("capture-paste-one", "Keep as one", Token::MutedForeground)
                .on_press(on::<S>(on_one)),
        )
}
