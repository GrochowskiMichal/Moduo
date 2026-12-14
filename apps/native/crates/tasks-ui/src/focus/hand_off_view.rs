//! The hand-off form's drawing (old `focus_hand_off.rs` `impl Render for HandOffForm`,
//! `pick_step`, `details_step`; app `tasks_focus.rs` `open_hand_off`'s dialog "Hand off"): pick who
//! or what it waits on, then the check-back, a note, and Hand off.

use moduo_tokens::Token;
use moduo_ui::primitives::{
    Button, ButtonVariant, Dialog, Overlays, SegmentedControl, SegmentedSize,
};
use moduo_ui::rune::{self, El, TextEdit};
use moduo_ui::{sp, text, theme};

use super::hand_off::{
    HandOffForm, CHECK_BACKS, INTRO, NOTE_KEY, NOTE_PLACEHOLDER, QUERY_KEY, QUERY_PLACEHOLDER,
    TYPE_HINT,
};
use crate::capture::field::EditField;
use crate::host::{on, on_tx, TasksHost};
use crate::ui::TasksUi;

fn sm(words: impl Into<String>, ink: Token) -> El {
    text::styled(words, text::body(Token::TextSm), ink)
}

fn form_field<S: TasksHost>(
    s: &mut S,
    pick: impl FnOnce(&mut HandOffForm) -> &mut TextEdit,
) -> &mut TextEdit {
    let f = &mut s.tasks().focus;
    match f.hand_off.as_mut() {
        Some(form) => pick(form),
        None => &mut f.scratch,
    }
}

/// Pushes the "Hand off" dialog (`focus-hand-off`) while the form is open.
pub fn hand_off_dialog<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) {
    if t.focus.hand_off.is_none() {
        return;
    }
    Dialog::new("focus-hand-off")
        .title("Hand off")
        .content(hand_off_view::<S>(t))
        .on_close(on::<S>(|t| t.focus.hand_off_cancel()))
        .build(ov);
}

fn pick_step<S: TasksHost>(form: &HandOffForm) -> El {
    let query = EditField::new(QUERY_KEY, &form.query, |s: &mut S| {
        form_field(s, |f| &mut f.query)
    })
    .placeholder(QUERY_PLACEHOLDER)
    .on_submit(on_tx::<S>(|t| t.focus.hand_off_commit_query(&mut t.out)))
    .on_cancel(on_tx::<S>(|t| t.focus.hand_off_cancel()))
    .build();
    let typed = form.typed();
    let col = rune::col().w_full().gap(sp(2.)).child(query);
    if typed.is_empty() {
        return col.child(sm(TYPE_HINT, Token::MutedForeground));
    }
    let pick = typed.clone();
    col.child(sm("Something else", Token::MutedForeground))
        .child(moduo_ui::style::ring(
            rune::el()
                .key("hand-off-typed")
                .role("button")
                .label(typed.clone())
                .focusable(true)
                .press_on_return()
                .px(sp(2.))
                .py(sp(1.))
                .radius(theme::px(Token::RadiusMd))
                .hover_fill(theme::c(Token::StateHover))
                .child(sm(typed, Token::Foreground))
                .on_press_tx(on_tx::<S>(move |t| {
                    t.focus.hand_off_choose(&pick, &mut t.out)
                })),
        ))
}

fn details_step<S: TasksHost>(form: &HandOffForm, target: &str) -> El {
    let mut segments = SegmentedControl::new("hand-off-check-back", form.check_back.clone())
        .size(SegmentedSize::Sm)
        .on_change(on_value::<S>());
    for (value, label) in CHECK_BACKS {
        segments = segments.item(value, label);
    }
    let note = EditField::new(NOTE_KEY, &form.note, |s: &mut S| {
        form_field(s, |f| &mut f.note)
    })
    .placeholder(NOTE_PLACEHOLDER)
    .on_submit(on_tx::<S>(|t| t.focus.hand_off_submit(&t.ctx, &mut t.out)))
    .on_cancel(on_tx::<S>(|t| t.focus.hand_off_cancel()))
    .build();
    rune::col()
        .w_full()
        .gap(sp(3.))
        .child(
            rune::row()
                .w_full()
                .items_center()
                .gap(sp(1.5))
                .child(
                    rune::row()
                        .key("hand-off-target")
                        .label(format!("Waiting on {target}"))
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(sp(1.5))
                        .child(sm("Waiting on", Token::MutedForeground))
                        .child(sm(target.to_string(), Token::Foreground)),
                )
                .child(
                    Button::new("Change")
                        .key("hand-off-change")
                        .variant(ButtonVariant::Ghost)
                        .on_press_tx(on_tx::<S>(|t| t.focus.hand_off_change(&mut t.out)))
                        .build(),
                ),
        )
        .child(
            rune::col()
                .gap(sp(1.5))
                .child(sm("Check back", Token::MutedForeground))
                .child(segments.build()),
        )
        .child(note)
        .child(
            rune::row()
                .w_full()
                .items_center()
                .justify_end()
                .gap(sp(2.))
                .child(
                    Button::new("Cancel")
                        .key("hand-off-cancel")
                        .variant(ButtonVariant::Ghost)
                        .on_press(on::<S>(|t| t.focus.hand_off_cancel()))
                        .build(),
                )
                .child(
                    Button::new("Hand off")
                        .key("hand-off-submit")
                        .on_press(on::<S>(|t| t.focus.hand_off_submit(&t.ctx, &mut t.out)))
                        .build(),
                ),
        )
}

fn on_value<S: TasksHost>() -> impl Fn(&mut S, &str) + 'static {
    |s: &mut S, v: &str| {
        let v = v.to_string();
        on::<S>(move |t| t.focus.hand_off_check_back(&v))(s)
    }
}

/// The form's body: "Keep it going while you wait", then the step it is on.
pub fn hand_off_view<S: TasksHost>(t: &TasksUi) -> El {
    let Some(form) = t.focus.hand_off.as_ref() else {
        return rune::el();
    };
    let body = match form.target.as_deref() {
        None => pick_step::<S>(form),
        Some(target) => details_step::<S>(form, target),
    };
    rune::col()
        .key("hand-off-form")
        .w_full()
        .gap(sp(2.))
        .child(sm(INTRO, Token::MutedForeground))
        .child(body)
}
