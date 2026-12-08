//! Quick add (`capture/task-capture.tsx`, its core path, NT-27): c from the List or ⌘N from anywhere
//! in Tasks opens a field for the place being looked at; "Add to Focus" captures into my queue;
//! Enter adds and keeps the field for the next one; Esc closes and keeps the draft. Parsing the
//! text is NT-28.

use std::rc::Rc;

use moduo_tasks_core::capture_parser::{parse_capture, CaptureParseOptions};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    div, prelude::*, AnyElement, App, Context, Entity, SharedString, Subscription, Window,
};
use moduo_ui::primitives::{TextField, TextFieldEvent};

use crate::edit::{OnEdit, TaskEdit};
use crate::words::Clock;

/// What a capture's text creates (NT-28): its words' dates and repeat when it has any.
pub fn capture_edit(text: &str, place: &str, queue: bool, now: &jiff::ZonedDateTime) -> TaskEdit {
    let parsed = parse_capture(text, now, &CaptureParseOptions::default());
    let place = place.to_string();
    if !parsed.matched || parsed.title.trim().is_empty() {
        return TaskEdit::Create {
            title: text.trim().to_string(),
            place,
            queue,
        };
    }
    let iso = |z: &jiff::ZonedDateTime| moduo_contracts::task_rows::iso_string(z.timestamp());
    TaskEdit::CreateParsed {
        title: parsed.title.clone(),
        place,
        queue,
        due_day: parsed.due_date.as_ref().map(|d| d.date().to_string()),
        scheduled_at: parsed.scheduled_at.as_ref().map(iso),
        recurrence: parsed
            .recurrence
            .as_ref()
            .and_then(|r| serde_json::to_value(r.to_rule()).ok()),
    }
}

/// Quick add's title words as its dates and repeat (NT-28): returns the title to create. A date
/// or time set by hand on a pill wins, and the words then stay words (`$tokensToText`).
pub fn words_into(
    text: &str,
    change: &mut moduo_tasks_core::change::TaskChange,
    now: &jiff::ZonedDateTime,
) -> String {
    let parsed = parse_capture(text, now, &CaptureParseOptions::default());
    let by_hand = change.due_on.is_some() || change.scheduled_at.is_some();
    if !parsed.matched || parsed.title.trim().is_empty() || by_hand {
        return text.trim().to_string();
    }
    let iso = |z: &jiff::ZonedDateTime| moduo_contracts::task_rows::iso_string(z.timestamp());
    if let Some(day) = parsed.due_date.as_ref().map(|d| d.date().to_string()) {
        change.due_date = Some(moduo_contracts::task_rows::due_on_to_local_instant(
            Some(&day),
            now.time_zone(),
        ));
        change.due_on = Some(Some(day));
    }
    change.scheduled_at = parsed.scheduled_at.as_ref().map(|z| Some(iso(z)));
    if let Some(rule) = parsed.recurrence.as_ref() {
        change.recurrence = serde_json::to_value(rule.to_rule()).ok().map(Some);
    }
    parsed.title
}

type OnClose = Rc<dyn Fn(&mut Window, &mut App)>;

/// The capture Focus opens (C, `onRequestCapture`, call 90): one field filed into my queue by
/// default; Enter adds and keeps the field for the next one. Its owner closes it.
pub struct CaptureDialog {
    field: Entity<TextField>,
    place: String,
    queue: bool,
    clock: Clock,
    on_edit: Option<OnEdit>,
    on_close: Option<OnClose>,
    _subs: Vec<Subscription>,
}

impl CaptureDialog {
    pub fn new(
        place: &str,
        queue: bool,
        clock: Clock,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let field = cx
            .new(|cx| TextField::single_line("capture-field", window, cx).placeholder("Task name"));
        let sub = cx.subscribe_in(&field, window, |d, f, e: &TextFieldEvent, w, cx| {
            if let (TextFieldEvent::Cancel, Some(close)) = (e, d.on_close.clone()) {
                w.defer(cx, move |w, cx| close(w, cx));
                return;
            }
            if let TextFieldEvent::Commit(v) = e {
                let title = v.trim().to_string();
                if title.is_empty() {
                    return;
                }
                let edit = capture_edit(&title, &d.place, d.queue, &d.clock.now);
                if let Some(on) = d.on_edit.clone() {
                    w.defer(cx, move |w, cx| on(edit, w, cx));
                }
                f.update(cx, |f, cx| f.set_value("", w, cx));
            }
            cx.notify();
        });
        Self {
            field,
            place: place.into(),
            queue,
            clock,
            on_edit: None,
            on_close: None,
            _subs: vec![sub],
        }
    }

    /// Esc in the field: the owner closes it.
    pub fn on_close(&mut self, f: impl Fn(&mut Window, &mut App) + 'static) {
        self.on_close = Some(Rc::new(f));
    }

    pub fn on_edit(&mut self, f: impl Fn(TaskEdit, &mut Window, &mut App) + 'static) {
        self.on_edit = Some(Rc::new(f));
    }

    /// The field takes the keyboard.
    pub fn focus(&self, window: &mut Window, cx: &mut App) {
        self.field.read(cx).focus_handle(cx).focus(window, cx);
    }
}

impl Render for CaptureDialog {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let me = cx.entity().downgrade();
        capture_bar(
            self.field.clone(),
            self.queue,
            move |_, cx| {
                me.update(cx, |d, cx| {
                    d.queue = !d.queue;
                    cx.notify();
                })
                .ok();
            },
            Vec::new(),
            cx,
        )
    }
}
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
