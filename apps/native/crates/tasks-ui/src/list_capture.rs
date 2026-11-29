//! The List's quick add (NT-27), apart from the host in `list.rs`.

use moduo_ui::gpui::{prelude::*, App, Context, Window};
use moduo_ui::primitives::{TextField, TextFieldEvent};

use super::TaskList;
use crate::edit::TaskEdit;

impl TaskList {
    /// The draft the capture keeps (Esc closes and keeps it).
    pub fn capture_draft(&self, cx: &App) -> Option<String> {
        match &self.capture {
            Some((field, _, _)) => Some(field.read(cx).value(cx).to_string()),
            None => (!self.capture_draft.0.is_empty()).then(|| self.capture_draft.0.clone()),
        }
    }

    pub(super) fn open_capture(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.can_edit {
            return;
        }
        if self.capture.is_none() {
            let draft = self.capture_draft.0.clone();
            self.new_capture_field(draft, window, cx);
        }
        if let Some((field, _, _)) = &self.capture {
            let h = field.read(cx).focus_handle(cx);
            h.focus(window, cx);
        }
        cx.notify();
    }

    fn new_capture_field(&mut self, opening: String, window: &mut Window, cx: &mut Context<Self>) {
        let field = cx.new(|cx| {
            TextField::single_line("capture-field", window, cx)
                .placeholder("Task name")
                .with_value(opening.clone(), window, cx)
        });
        let sub = cx.subscribe_in(&field, window, |l, _, e: &TextFieldEvent, w, cx| match e {
            TextFieldEvent::Change(v) => {
                let prev = std::mem::replace(&mut l.capture_draft.0, v.to_string());
                l.capture_draft.1 = prev;
            }
            TextFieldEvent::Commit(v) => {
                let title = v.trim().to_string();
                if title.is_empty() {
                    return;
                }
                let edit = TaskEdit::Create {
                    title,
                    place: l.place.clone(),
                    queue: l.capture_queue,
                };
                if let Some(f) = l.on_edit.clone() {
                    w.defer(cx, move |w, cx| f(edit, w, cx));
                }
                // A fresh field for the next one.
                l.capture_draft = (String::new(), String::new());
                l.new_capture_field(String::new(), w, cx);
                if let Some((field, _, _)) = &l.capture {
                    let h = field.read(cx).focus_handle(cx);
                    h.focus(w, cx);
                }
                cx.notify();
            }
            TextFieldEvent::Cancel => {
                // The field put its opening text back: the draft is what was typed before that.
                let opening = l
                    .capture
                    .as_ref()
                    .map(|(_, _, o)| o.clone())
                    .unwrap_or_default();
                if l.capture_draft.0 == opening {
                    l.capture_draft.0 = std::mem::take(&mut l.capture_draft.1);
                }
                l.capture = None;
                let h = l.focus_handle(cx);
                h.focus(w, cx);
                cx.notify();
            }
        });
        self.capture = Some((field, vec![sub], opening));
    }
}
