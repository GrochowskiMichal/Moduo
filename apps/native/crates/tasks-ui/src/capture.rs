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
    div()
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
        )
        .into_any_element()
}
