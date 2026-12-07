//! Capture (NT-27, NT-28; old `capture.rs`, `quick_add.rs`, app `tasks_focus.rs` `open_capture`):
//! two dialogs over the window.
//!
//! - **Quick add** (`QuickAdd`, `task-capture.tsx`): the List's c, ⌘N, "New", the bottom bar's +
//!   and the empty state's button open it for the place being looked at.
//! - **Focus's capture** (`CaptureDialog`, `onRequestCapture`): Focus's c opens one field filed into
//!   my queue ("Add to Focus" on); ⏎ adds and keeps the field for the next one; Esc closes.
//!
//! Both arrive through `UiRequest::OpenCapture { place, queue }`: `queue` (only Focus asks for it)
//! opens Focus's capture, else Quick add. Parsing the words (dates, a repeat) is NT-28.

pub mod pills;
pub mod quick_add;

use moduo_tasks_core::capture_parser::{parse_capture, CaptureParseOptions};
use moduo_tasks_core::change::TaskChange;
use moduo_ui::rune::{self, El, TextEdit};

use crate::edit::TaskEdit;
use crate::host::TasksHost;
use crate::intent::TasksIntent;
use crate::ui::{Ctx, Out, Surface, TasksUi};

pub use quick_add::QuickAdd;

/// The element key of Focus's capture field.
pub const FIELD_KEY: &str = "capture/field";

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
pub fn words_into(text: &str, change: &mut TaskChange, now: &jiff::ZonedDateTime) -> String {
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

/// The capture bar's toggle: "Add to Focus", with " · on" when it is.
pub fn queue_label(queue: bool) -> &'static str {
    if queue {
        "Add to Focus · on"
    } else {
        "Add to Focus"
    }
}

/// "Add 3 tasks" for a pasted list (the List's inline capture offers it, with "Keep as one").
pub fn paste_label(count: usize) -> String {
    format!("Add {count} {}", if count == 1 { "task" } else { "tasks" })
}

/// Focus's capture (the old `CaptureDialog` entity): one field, filed into my queue by default.
#[derive(Clone, Default)]
pub struct CaptureDialog {
    pub field: TextEdit,
    pub place: String,
    pub queue: bool,
}

/// Both capture dialogs; at most one is open.
#[derive(Clone, Default)]
pub struct CaptureState {
    /// Quick add, open.
    pub quick: Option<QuickAdd>,
    /// Focus's capture, open.
    pub dialog: Option<CaptureDialog>,
}

impl CaptureState {
    /// Opens a capture for a place: Focus's (`queue`) or Quick add. Its field takes the keyboard.
    pub fn open(&mut self, place: &str, queue: bool, ctx: &Ctx, out: &mut Out) {
        if !ctx.can_edit {
            return;
        }
        if queue {
            self.quick = None;
            self.dialog = Some(CaptureDialog {
                field: TextEdit::default(),
                place: place.into(),
                queue: true,
            });
            out.focus(FIELD_KEY);
        } else {
            self.dialog = None;
            self.quick = Some(QuickAdd::new(place, ctx));
            out.focus(quick_add::TITLE_KEY);
        }
    }

    pub fn is_open(&self) -> bool {
        self.quick.is_some() || self.dialog.is_some()
    }

    /// Esc, the dialog's ✕ or a click outside: closes whichever is open.
    pub fn close(&mut self) {
        self.quick = None;
        self.dialog = None;
    }

    // ── Quick add ──

    /// ⏎ in the title or description, or "Create": creates and closes (nothing without a title:
    /// it stays).
    pub fn quick_create(&mut self, ctx: &Ctx, out: &mut Out) {
        let created = self
            .quick
            .as_mut()
            .is_some_and(|q| q.submit(false, ctx, out));
        if created {
            self.quick = None;
        }
    }

    /// ⌘⏎ or "Create more": creates and keeps the dialog for the next one.
    pub fn quick_create_more(&mut self, ctx: &Ctx, out: &mut Out) {
        if let Some(q) = self.quick.as_mut() {
            q.submit(true, ctx, out);
        }
    }

    // ── Focus's capture ──

    /// ⏎ in the field: adds the task and empties the field for the next one.
    pub fn dialog_commit(&mut self, ctx: &Ctx, out: &mut Out) {
        if !ctx.can_edit {
            return;
        }
        let Some(d) = self.dialog.as_mut() else {
            return;
        };
        let title = d.field.text.trim().to_string();
        if title.is_empty() {
            return;
        }
        out.push(TasksIntent::Edit(capture_edit(
            &title,
            &d.place,
            d.queue,
            &ctx.clock.now,
        )));
        d.field = TextEdit::default();
    }

    /// The "Add to Focus" toggle.
    pub fn dialog_toggle_queue(&mut self) {
        if let Some(d) = self.dialog.as_mut() {
            d.queue = !d.queue;
        }
    }
}

impl Surface for CaptureState {
    fn sync(&mut self, ctx: &Ctx, _out: &mut Out) {
        // Without edit rights nothing is captured: an open capture closes.
        if !ctx.can_edit {
            self.close();
        }
    }
}

// ── drawing (stubs) ──

/// Whichever capture is open, on the modal layer (nothing when none is).
pub fn capture_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `capture.rs`, `quick_add.rs`: the dialogs the app opened with `open_dialog`).
    rune::text("capture")
}

/// Quick add: header (`pills::type_menu`, `pills::destination_menu`), title, word pills,
/// description, subtasks, the pills row, and the footer's Create more ⌘⏎ · Create ⏎.
pub fn quick_add_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `quick_add.rs` `impl Render for QuickAdd`, `header`, `pills`, `word_pills`, `subtask_rows`, `footer`).
    rune::text("quick add")
}

/// Focus's capture: the field and the "Add to Focus" toggle (`capture_bar`).
pub fn capture_dialog_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `capture.rs` `impl Render for CaptureDialog`, `capture_bar`).
    rune::text("capture field")
}

/// A recognised part, with its remove button (`capture-pill-<i>`, `capture-pill-<i>-remove`).
pub fn pill_view<S: TasksHost>(_i: usize, words: &str) -> El {
    // TODO(rune-port): draw (old `capture.rs` `fn pill`).
    rune::text(words.to_string())
}

/// "Add 3 tasks" · "Keep as one" for a pasted list.
pub fn paste_offer_view<S: TasksHost>(count: usize) -> El {
    // TODO(rune-port): draw (old `capture.rs` `fn paste_offer`).
    rune::text(paste_label(count))
}
