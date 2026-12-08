//! The List's own inline new-task row (NT-27, NT-28; old `list_capture.rs`): words parsed as you
//! type into pills, a pasted list offered one task per line, Enter creates and leaves a fresh row,
//! Esc closes and keeps the draft. Quick add over the window (`TaskCapture`) is the capture
//! surface's: the List opens it with `UiRequest::OpenCapture` (c, ⌘N, "New").

use moduo_tasks_core::capture_parser::paste_list::{
    is_pasted_list, keep_as_one, parse_pasted_list, PASTE_CAP,
};
use moduo_tasks_core::capture_parser::{parse_capture, remove_span, CaptureParseOptions};
use std::marker::PhantomData;

use moduo_tokens::Token;
use moduo_ui::rune::{self, ClipboardContent, El, TextEdit, Tx};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme};

use super::draw::{filled_shell, lo, lo_tx, EditField};
use super::{ListState, CAPTURE_KEY, LIST_KEY};
use crate::edit::TaskEdit;
use crate::host::TasksHost;
use crate::intent::TasksIntent;
use crate::ui::{Ctx, Out, TasksUi};

/// What a capture's text creates: its words' dates and repeat when it has any (NT-28).
pub fn inline_capture_edit(
    text: &str,
    place: &str,
    queue: bool,
    now: &jiff::ZonedDateTime,
) -> TaskEdit {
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

impl ListState {
    fn capture_text(&self) -> Option<String> {
        self.capture.as_ref().map(|f| f.text.clone())
    }

    /// The inline row opens (or takes focus again), with the kept draft.
    pub fn open_inline_capture(&mut self, ctx: &Ctx, out: &mut Out) {
        if !*ctx.can_edit {
            return;
        }
        if self.capture.is_none() {
            let draft = self.capture_draft.0.clone();
            self.capture_opening = draft.clone();
            self.capture = Some(TextEdit::new(draft));
        }
        out.focus(CAPTURE_KEY);
    }

    /// "Add to Focus" on the row.
    pub fn toggle_capture_queue(&mut self) {
        self.capture_queue = !self.capture_queue;
    }

    /// The field's text changed (its `on_edit`): the draft follows, a pasted list's offer goes.
    pub fn capture_changed(&mut self) {
        let Some(v) = self.capture_text() else {
            return;
        };
        let prev = std::mem::replace(&mut self.capture_draft.0, v);
        self.capture_draft.1 = prev;
        self.capture_paste = None;
    }

    /// Enter: the task is created; a fresh row for the next one.
    pub fn capture_commit(&mut self, ctx: &Ctx, out: &mut Out) {
        let Some(text) = self.capture_text() else {
            return;
        };
        let title = text.trim().to_string();
        if title.is_empty() || !*ctx.can_edit {
            return;
        }
        out.push(TasksIntent::Edit(inline_capture_edit(
            &title,
            &self.place,
            self.capture_queue,
            &ctx.clock.now,
        )));
        self.capture_draft = (String::new(), String::new());
        self.capture_opening.clear();
        self.capture = Some(TextEdit::default());
        out.focus(CAPTURE_KEY);
    }

    /// Esc: the row closes and keeps what was typed before it opened back up.
    pub fn capture_cancel(&mut self, out: &mut Out) {
        if self.capture.is_none() {
            return;
        }
        if self.capture_draft.0 == self.capture_opening {
            self.capture_draft.0 = std::mem::take(&mut self.capture_draft.1);
        }
        self.capture = None;
        out.focus(LIST_KEY);
    }

    /// The draft the capture keeps (Esc closes and keeps it).
    pub fn capture_draft(&self) -> Option<String> {
        match &self.capture {
            Some(f) => Some(f.text.clone()),
            None => (!self.capture_draft.0.is_empty()).then(|| self.capture_draft.0.clone()),
        }
    }

    /// The recognised parts of the text now: what each pill shows and the span it removes.
    pub fn capture_parts(&self, ctx: &Ctx) -> Vec<(String, (usize, usize))> {
        let Some(text) = self.capture_text() else {
            return Vec::new();
        };
        let parsed = parse_capture(&text, &ctx.clock.now, &CaptureParseOptions::default());
        let trimmed = text.trim();
        parsed
            .parts
            .iter()
            .filter_map(|p| {
                trimmed
                    .get(p.span.0..p.span.1)
                    .map(|s| (s.to_string(), p.span))
            })
            .collect()
    }

    /// A pill's remove: its part leaves the text, the rest of the words stay.
    pub fn remove_capture_part(&mut self, span: (usize, usize)) {
        let Some(field) = self.capture.as_mut() else {
            return;
        };
        let next = remove_span(field.text.trim(), span);
        field.replace_text(next.clone());
        self.capture_draft.0 = next;
    }

    /// Pasted text: a list offers one task per line (`paste-list.ts`); anything else is typed.
    pub fn paste_into_capture(&mut self, text: &str, ctx: &Ctx, out: &mut Out) {
        self.open_inline_capture(ctx, out);
        if is_pasted_list(text) {
            self.capture_paste = Some(text.to_string());
        } else if let Some(field) = self.capture.as_mut() {
            let joined = format!("{}{}", field.text, text);
            field.replace_text(joined);
        }
    }

    /// How many tasks a pasted list would add (its offer shows while Some).
    pub fn pasted_count(&self) -> Option<usize> {
        self.capture_paste
            .as_deref()
            .map(|t| parse_pasted_list(t, PASTE_CAP).items.len())
    }

    /// "Add N tasks": one capture per line.
    pub fn add_pasted(&mut self, ctx: &Ctx, out: &mut Out) {
        let Some(text) = self.capture_paste.take() else {
            return;
        };
        if !*ctx.can_edit {
            return;
        }
        for item in parse_pasted_list(&text, PASTE_CAP).items {
            out.push(TasksIntent::Edit(inline_capture_edit(
                &item.title,
                &self.place,
                self.capture_queue,
                &ctx.clock.now,
            )));
        }
    }

    /// "Keep as one": the list becomes one task, its first line the title.
    pub fn keep_pasted_as_one(&mut self) {
        let Some(text) = self.capture_paste.take() else {
            return;
        };
        let kept = keep_as_one(&text);
        if let Some(field) = self.capture.as_mut() {
            field.replace_text(kept.title);
        }
    }
}

fn capture_edit(t: &mut TasksUi) -> &mut TextEdit {
    let l = &mut t.list;
    match &mut l.capture {
        Some(e) => e,
        None => &mut l.scratch,
    }
}

/// A recognised part (`capture::pill`): its words and a × that takes them out of the text.
fn pill<S: TasksHost>(i: usize, text: &str, span: (usize, usize)) -> El {
    let face = text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular);
    rune::row()
        .items_center()
        .gap(sp(1.))
        .px(sp(1.5))
        .radius(theme::px(Token::RadiusSm))
        .fill(theme::c(Token::Muted))
        .child(
            text::styled(text.to_string(), face, Token::Foreground)
                .key(format!("capture-pill-{i}"))
                .label(text.to_string()),
        )
        .child(
            text::styled("\u{00d7}", face, Token::MutedForeground)
                .key(format!("capture-pill-{i}-remove"))
                .label(format!("Remove {text}"))
                .on_press_tx(lo_tx::<S>(move |t| {
                    t.list.remove_capture_part(span);
                    t.out.focus(CAPTURE_KEY);
                })),
        )
}

/// "Add 3 tasks" · "Keep as one" for a pasted list (`capture::paste_offer`).
fn paste_offer<S: TasksHost>(count: usize) -> El {
    let face = text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular);
    let label = format!("Add {count} {}", if count == 1 { "task" } else { "tasks" });
    rune::row()
        .items_center()
        .gap(sp(2.))
        .child(
            text::styled(label.clone(), face, Token::Foreground)
                .key("capture-paste")
                .label(label)
                .on_press_tx(lo_tx::<S>(|t| t.list.add_pasted(&t.ctx, &mut t.out))),
        )
        .child(
            text::styled("Keep as one", face, Token::MutedForeground)
                .key("capture-paste-one")
                .label("Keep as one")
                .on_press_tx(lo_tx::<S>(|t| {
                    t.list.keep_pasted_as_one();
                    t.out.focus(CAPTURE_KEY);
                })),
        )
}

/// Draws the inline row (`capture_bar`): the field, "Add to Focus", a pill per recognised part,
/// and a pasted list's "Add N tasks" · "Keep as one". Nothing while the row is closed.
pub fn capture_bar_view<S: TasksHost>(t: &TasksUi) -> Option<El> {
    let l = &t.list;
    let edit = l.capture.as_ref()?;
    let field = EditField::<S> {
        key: CAPTURE_KEY,
        access: capture_edit,
        placeholder: "Task name",
        submit: |t| t.list.capture_commit(&t.ctx, &mut t.out),
        cancel: |t| t.list.capture_cancel(&mut t.out),
        change: Some(|t| t.list.capture_changed()),
        blur: None,
        _s: PhantomData,
    }
    .build(edit, Token::TextSm)
    .on_input_paste(|s: &mut S, content: &ClipboardContent, tx: &mut Tx| {
        let text = content.text().to_string();
        if !is_pasted_list(&text) {
            return false;
        }
        lo_tx::<S>(move |t| t.list.paste_into_capture(&text, &t.ctx, &mut t.out))(s, tx);
        true
    });
    let (word, tone) = if l.capture_queue {
        ("Add to Focus \u{00b7} on", Token::Foreground)
    } else {
        ("Add to Focus", Token::MutedForeground)
    };
    let bar = rune::row()
        .items_center()
        .gap(sp(2.))
        .px(sp(2.))
        .py(sp(1.))
        .child(
            filled_shell(CAPTURE_KEY, field, edit.focused)
                .grow(1.0)
                .shrink(),
        )
        .child(
            text::styled(
                word,
                text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                tone,
            )
            .key("capture-queue")
            .label(word)
            .on_press(lo::<S>(|t| t.list.toggle_capture_queue())),
        );
    let mut extra: Vec<El> = l
        .capture_parts(&t.ctx)
        .into_iter()
        .enumerate()
        .map(|(i, (text, span))| pill::<S>(i, &text, span))
        .collect();
    if let Some(n) = l.pasted_count() {
        extra.push(paste_offer::<S>(n));
    }
    Some(
        rune::col()
            .key("list-capture")
            .gap(sp(1.))
            .child(bar)
            .child(
                rune::row()
                    .flex_wrap()
                    .gap(sp(1.))
                    .px(sp(2.))
                    .children(extra),
            ),
    )
}
