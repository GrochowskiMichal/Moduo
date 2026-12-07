//! The List's quick add (NT-27), apart from the host in `list.rs`.

use moduo_ui::gpui::{prelude::*, App, Context, Window};
use moduo_ui::primitives::{TextField, TextFieldEvent};

use super::TaskList;
use crate::edit::TaskEdit;

use moduo_tasks_core::capture_parser::paste_list::{
    is_pasted_list, keep_as_one, parse_pasted_list, PASTE_CAP,
};
use moduo_tasks_core::capture_parser::{parse_capture, remove_span, CaptureParseOptions};

impl TaskList {
    /// What a capture's text creates: its words' dates and repeat when it has any (NT-28).
    fn capture_edit(&self, text: &str) -> TaskEdit {
        crate::capture::capture_edit(text, &self.place, self.capture_queue, &self.clock.now)
    }

    /// The recognised parts of the text now: what each pill shows and the span it removes.
    pub(super) fn capture_parts(&self, cx: &App) -> Vec<(String, (usize, usize))> {
        let Some((field, _, _)) = &self.capture else {
            return Vec::new();
        };
        let text = field.read(cx).value(cx).to_string();
        let parsed = parse_capture(&text, &self.clock.now, &CaptureParseOptions::default());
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
    pub(super) fn remove_capture_part(
        &mut self,
        span: (usize, usize),
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some((field, _, _)) = &self.capture else {
            return;
        };
        let field = field.clone();
        let text = field.read(cx).value(cx).to_string();
        let next = remove_span(text.trim(), span);
        field.update(cx, |f, cx| f.set_value(next.clone(), window, cx));
        self.capture_draft.0 = next;
        cx.notify();
    }

    /// What shows under the field: a pill per recognised part, and a pasted list's offer.
    pub(super) fn capture_extras(&self, cx: &mut Context<Self>) -> Vec<moduo_ui::gpui::AnyElement> {
        let mut out = Vec::new();
        for (i, (text, span)) in self.capture_parts(cx).into_iter().enumerate() {
            let me = cx.entity().downgrade();
            out.push(crate::capture::pill(
                i,
                &text,
                move |w, cx| {
                    me.update(cx, |l, cx| l.remove_capture_part(span, w, cx))
                        .ok();
                },
                cx,
            ));
        }
        if let Some(n) = self.pasted_count() {
            let (a, b) = (cx.entity().downgrade(), cx.entity().downgrade());
            out.push(crate::capture::paste_offer(
                n,
                move |w, cx| {
                    a.update(cx, |l, cx| l.add_pasted(w, cx)).ok();
                },
                move |w, cx| {
                    b.update(cx, |l, cx| l.keep_pasted_as_one(w, cx)).ok();
                },
                cx,
            ));
        }
        out
    }

    /// Pasted text: a list offers one task per line (`paste-list.ts`); anything else is typed.
    pub fn paste_into_capture(&mut self, text: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.open_inline_capture(window, cx);
        if is_pasted_list(text) {
            self.capture_paste = Some(text.to_string());
        } else if let Some((field, _, _)) = &self.capture {
            let field = field.clone();
            let joined = format!("{}{}", field.read(cx).value(cx), text);
            field.update(cx, |f, cx| f.set_value(joined, window, cx));
        }
        cx.notify();
    }

    pub(super) fn pasted_count(&self) -> Option<usize> {
        self.capture_paste
            .as_deref()
            .map(|t| parse_pasted_list(t, PASTE_CAP).items.len())
    }

    /// "Add N tasks": one capture per line (their subtasks come with the paste's full port).
    pub(super) fn add_pasted(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(text) = self.capture_paste.take() else {
            return;
        };
        let list = parse_pasted_list(&text, PASTE_CAP);
        if let Some(f) = self.on_edit.clone() {
            for item in list.items {
                let edit = self.capture_edit(&item.title);
                let f = f.clone();
                window.defer(cx, move |w, cx| f(edit, w, cx));
            }
        }
        cx.notify();
    }

    /// "Keep as one": the list becomes one task, its first line the title.
    pub(super) fn keep_pasted_as_one(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(text) = self.capture_paste.take() else {
            return;
        };
        let kept = keep_as_one(&text);
        if let Some((field, _, _)) = &self.capture {
            let field = field.clone();
            field.update(cx, |f, cx| f.set_value(kept.title.clone(), window, cx));
        }
        cx.notify();
    }

    /// The draft the capture keeps (Esc closes and keeps it).
    pub fn capture_draft(&self, cx: &App) -> Option<String> {
        match &self.capture {
            Some((field, _, _)) => Some(field.read(cx).value(cx).to_string()),
            None => (!self.capture_draft.0.is_empty()).then(|| self.capture_draft.0.clone()),
        }
    }

    /// C, ⌘N, "New" and the bottom bar's +: Quick add (`TaskCapture`) over the window.
    pub fn open_capture(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.can_edit {
            return;
        }
        let Some(on_edit) = self.on_edit.clone() else {
            return;
        };
        let setup = crate::quick_add::QuickAddSetup {
            snapshot: self.snapshot.clone(),
            place: self.place.clone(),
            clock: self.clock.clone(),
            people: self.people.clone(),
            on_edit,
        };
        window.defer(cx, move |w, cx| {
            crate::quick_add::open_quick_add(setup, w, cx);
        });
    }

    /// The List's own inline capture field (NT-27, NT-28): words parsed as you type, a pasted
    /// list offered one task per line.
    pub fn open_inline_capture(&mut self, window: &mut Window, cx: &mut Context<Self>) {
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
                l.capture_paste = None;
                cx.notify();
            }
            TextFieldEvent::Commit(v) => {
                let title = v.trim().to_string();
                if title.is_empty() {
                    return;
                }
                let edit = l.capture_edit(&title);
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
