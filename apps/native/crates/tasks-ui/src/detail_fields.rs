//! The detail pane's fields and its feed's state (NT-21 to NT-26): the tag, subtask and comment
//! boxes, the description's source box, and reading the thread. Apart from the host in `detail.rs`
//! to keep it under 32 KB.

use std::rc::Rc;

use moduo_ui::gpui::{prelude::*, App, Context, Window};
use moduo_ui::primitives::{TextField, TextFieldEvent};

use super::TaskDetail;
use crate::edit::TaskEdit;
use crate::pickers::tag_from_name;

impl TaskDetail {
    pub(super) fn ensure_tag_field(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.tag_field.is_some() {
            return;
        }
        let field = cx.new(|cx| {
            TextField::single_line("detail-tag-field", window, cx).placeholder("Add tag")
        });
        let sub = cx.subscribe_in(&field, window, |d, f, e: &TextFieldEvent, w, cx| {
            if let TextFieldEvent::Commit(name) = e {
                let edit = d.task().and_then(|t| tag_from_name(t, &d.snapshot, name));
                f.update(cx, |f, cx| f.set_value("", w, cx));
                if let (Some(edit), Some(on)) = (edit, d.on_edit.clone()) {
                    on(edit, w, cx);
                }
            }
        });
        self.tag_field = Some((field, sub));
    }

    pub(super) fn ensure_subtask_field(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.subtask_field.is_some() {
            return;
        }
        let field = cx.new(|cx| {
            TextField::single_line("detail-subtask-field", window, cx).placeholder("Add subtask")
        });
        let sub = cx.subscribe_in(&field, window, |d, f, e: &TextFieldEvent, w, cx| {
            if let TextFieldEvent::Commit(title) = e {
                let title = title.trim().to_string();
                let parent = d.task_id.clone();
                f.update(cx, |f, cx| f.set_value("", w, cx));
                if let (false, Some(parent), Some(on)) =
                    (title.is_empty(), parent, d.on_edit.clone())
                {
                    on(TaskEdit::AddSubtask { parent, title }, w, cx);
                }
            }
        });
        self.subtask_field = Some((field, sub));
    }

    pub(super) fn start_description(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(text) = self.task().map(|t| t.description.clone()) else {
            return;
        };
        let field = cx.new(|cx| {
            let mut f = TextField::multi_line("detail-description-field", 4, 24, window, cx);
            f.set_value(text.clone(), window, cx);
            f
        });
        let sub = cx.subscribe_in(&field, window, |d, _, e: &TextFieldEvent, w, cx| match e {
            TextFieldEvent::Commit(_) => d.finish_description(true, w, cx),
            TextFieldEvent::Cancel => d.finish_description(false, w, cx),
            TextFieldEvent::Change(_) => {}
        });
        let handle = field.read(cx).focus_handle(cx);
        let blur = cx.on_blur(&handle, window, |d, w, cx| {
            d.finish_description(true, w, cx)
        });
        handle.focus(window, cx);
        self.desc_editing = Some((field, vec![sub, blur], text));
        cx.notify();
    }

    /// Ends the edit once: saves exactly what was typed when it changed; Esc saves nothing.
    pub(super) fn finish_description(
        &mut self,
        commit: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some((field, _subs, original)) = self.desc_editing.take() else {
            return;
        };
        cx.notify();
        if !commit {
            return;
        }
        let typed = field.read(cx).value(cx).to_string();
        if typed == original {
            return;
        }
        if let (Some(id), Some(on)) = (self.task_id.clone(), self.on_edit.clone()) {
            let change = moduo_tasks_core::change::TaskChange {
                description: Some(typed),
                ..Default::default()
            };
            on(TaskEdit::Patch { id, change }, window, cx);
        }
    }

    /// Where the pane asks for a task's thread (the owner reads it and calls `set_feed`).
    pub fn on_feed_request(
        &mut self,
        f: impl Fn(String, crate::feed::FeedReason, &mut App) + 'static,
    ) {
        self.on_feed_request = Some(Rc::new(f));
    }

    pub(super) fn request_feed(&self, id: String, reason: crate::feed::FeedReason, cx: &mut App) {
        if let Some(f) = self.on_feed_request.clone() {
            f(id, reason, cx);
        }
    }

    /// A task's thread, as read.
    pub fn set_feed(&mut self, task_id: &str, data: crate::feed::FeedData, cx: &mut Context<Self>) {
        self.feed = Some((task_id.to_string(), data));
        cx.notify();
    }

    pub(super) fn ensure_composer(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.composer.is_some() {
            return;
        }
        let field = cx.new(|cx| {
            TextField::single_line("feed-composer", window, cx).placeholder("Write a comment…")
        });
        let sub = cx.subscribe_in(&field, window, |d, f, e: &TextFieldEvent, w, cx| {
            if let TextFieldEvent::Commit(body) = e {
                let body = body.trim().to_string();
                f.update(cx, |f, cx| f.set_value("", w, cx));
                let editing = d.editing_comment.take();
                let (Some(id), Some(on)) = (d.task_id.clone(), d.on_edit.clone()) else {
                    return;
                };
                if body.is_empty() {
                    return;
                }
                let edit = match editing {
                    Some(comment_id) => TaskEdit::EditComment { comment_id, body },
                    None => TaskEdit::PostComment { id, body },
                };
                on(edit, w, cx);
            }
        });
        self.composer = Some((field, sub));
    }

    pub(super) fn feed_press(
        &mut self,
        press: crate::feed::FeedPress,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        use crate::feed::FeedPress;
        match press {
            FeedPress::Open(id) => {
                self.feed_opened.insert(id);
            }
            FeedPress::Filter(c) => self.feed_comments_only = c,
            FeedPress::Edit(comment_id) => {
                let body = self.feed.as_ref().and_then(|(_, d)| {
                    d.comments
                        .iter()
                        .find(|c| c.id == comment_id)
                        .map(|c| c.body.clone())
                });
                if let (Some(body), Some((field, _))) = (body, self.composer.as_ref()) {
                    let field = field.clone();
                    field.update(cx, |f, cx| f.set_value(body, window, cx));
                    let h = field.read(cx).focus_handle(cx);
                    h.focus(window, cx);
                    self.editing_comment = Some(comment_id);
                }
            }
            FeedPress::Delete(comment_id) => {
                if let Some(on) = self.on_edit.clone() {
                    on(TaskEdit::DeleteComment { comment_id }, window, cx);
                }
            }
        }
        cx.notify();
    }
}
