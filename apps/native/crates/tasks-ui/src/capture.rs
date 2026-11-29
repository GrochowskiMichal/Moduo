//! Quick add (`capture/task-capture.tsx`, its core path, NT-27): c from the List or ⌘N from anywhere
//! in Tasks opens a field for the place being looked at; "Add to Focus" captures into my queue;
//! Enter adds and keeps the field for the next one; Esc closes and keeps the draft. Parsing the
//! text is NT-28.

use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Entity, SharedString, Window};
use moduo_ui::primitives::TextField;
use moduo_ui::space::sp;
use moduo_ui::theme;

/// The capture bar: the field and the "Add to Focus" toggle.
pub fn capture_bar(
    field: Entity<TextField>,
    queue: bool,
    on_queue: impl Fn(&mut Window, &mut App) + 'static,
    extra: Vec<AnyElement>,
    cx: &App,
) -> AnyElement {
    let tone = if queue {
        Token::Foreground
    } else {
        Token::MutedForeground
    };
    let label = if queue {
        "Add to Focus · on"
    } else {
        "Add to Focus"
    };
    let bar = div()
        .flex()
        .items_center()
        .gap(sp(2.))
        .px(sp(2.))
        .py(sp(1.))
        .on_mouse_down(moduo_ui::gpui::MouseButton::Left, |_, _, cx| {
            cx.stop_propagation()
        })
        .child(div().flex_1().min_w_0().child(field))
        .child(
            findable(
                div()
                    .id("capture-queue")
                    .aria_label(SharedString::from(label)),
            )
            .flex_none()
            .text_color(theme::color(cx, tone))
            .child(label)
            .on_click(move |_, w, cx| on_queue(w, cx)),
        );
    div()
        .flex()
        .flex_col()
        .gap(sp(1.))
        .child(bar)
        .child(
            div()
                .flex()
                .flex_wrap()
                .gap(sp(1.))
                .px(sp(2.))
                .children(extra),
        )
        .into_any_element()
}

/// A recognised part, shown under the field with its remove button.
pub fn pill(
    i: usize,
    text: &str,
    on_remove: impl Fn(&mut Window, &mut App) + 'static,
    cx: &App,
) -> AnyElement {
    div()
        .flex()
        .items_center()
        .gap(sp(1.))
        .px(sp(1.5))
        .rounded(theme::px(cx, Token::RadiusSm))
        .bg(theme::color(cx, Token::Muted))
        .child(
            findable(
                div()
                    .id(SharedString::from(format!("capture-pill-{i}")))
                    .aria_label(SharedString::from(text.to_string())),
            )
            .child(text.to_string()),
        )
        .child(
            findable(
                div()
                    .id(SharedString::from(format!("capture-pill-{i}-remove")))
                    .aria_label(SharedString::from(format!("Remove {text}"))),
            )
            .text_color(theme::color(cx, Token::MutedForeground))
            .child("×")
            .on_click(move |_, w, cx| on_remove(w, cx)),
        )
        .into_any_element()
}

/// "Add 3 tasks" · "Keep as one" for a pasted list.
pub fn paste_offer(
    count: usize,
    on_add: impl Fn(&mut Window, &mut App) + 'static,
    on_one: impl Fn(&mut Window, &mut App) + 'static,
    cx: &App,
) -> AnyElement {
    let label = format!("Add {count} {}", if count == 1 { "task" } else { "tasks" });
    div()
        .flex()
        .items_center()
        .gap(sp(2.))
        .child(
            findable(
                div()
                    .id("capture-paste")
                    .aria_label(SharedString::from(label.clone())),
            )
            .child(label)
            .on_click(move |_, w, cx| on_add(w, cx)),
        )
        .child(
            findable(div().id("capture-paste-one").aria_label("Keep as one"))
                .text_color(theme::color(cx, Token::MutedForeground))
                .child("Keep as one")
                .on_click(move |_, w, cx| on_one(w, cx)),
        )
        .into_any_element()
}
