//! The detail pane's fields and its feed's state (NT-21 to NT-26): the tag, subtask and comment
//! boxes, the description's source box, and reading the thread. Apart from the host in `detail.rs`
//! to keep it under 32 KB.

use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Context, Window};
use moduo_ui::primitives::{TextField, TextFieldEvent};
use moduo_ui::space::sp;
use moduo_ui::theme;

use super::TaskDetail;
use crate::edit::TaskEdit;
use crate::pickers::tag_from_name;

impl TaskDetail {
    pub(super) fn ensure_tag_field(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.tag_field.is_some() {
            return;
        }
        let field = cx.new(|cx| {
            // Reads as the web's quiet "+ Add tag" value until it takes focus.
            TextField::single_line("detail-tag-field", window, cx)
                .placeholder("Add tag")
                .variant(moduo_ui::primitives::FieldVariant::Bare)
                .size(moduo_ui::primitives::FieldSize::Sm)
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
            TextField::single_line("feed-composer", window, cx)
                .placeholder("Leave a comment…")
                .variant(moduo_ui::primitives::FieldVariant::Bare)
                .size(moduo_ui::primitives::FieldSize::Sm)
                .text_size(Token::TextSm)
        });
        let sub = cx.subscribe_in(&field, window, |d, _, e: &TextFieldEvent, w, cx| {
            match e {
                TextFieldEvent::Commit(body) => d.post_composer(body.to_string(), w, cx),
                // The send arrow wakes once there is something to send.
                TextFieldEvent::Change(_) => cx.notify(),
                TextFieldEvent::Cancel => {}
            }
        });
        self.composer = Some((field, sub));
    }

    /// The composer's text, posted (or saved over the comment it edits); the box empties.
    fn post_composer(&mut self, body: String, w: &mut Window, cx: &mut Context<Self>) {
        let body = body.trim().to_string();
        if let Some((f, _)) = self.composer.as_ref() {
            f.clone().update(cx, |f, cx| f.set_value("", w, cx));
        }
        let editing = self.editing_comment.take();
        let (Some(id), Some(on)) = (self.task_id.clone(), self.on_edit.clone()) else {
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

    /// The comment box pinned under the pane (`CommentComposer` in `FeedComposer`): the text, then
    /// @ and send.
    pub(super) fn composer_box(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        use moduo_ui::icon::IconName;
        use moduo_ui::primitives::{IconButton, IconButtonSize};
        let (field, _) = self.composer.as_ref()?;
        let field = field.clone();
        let (me, me2) = (cx.entity().downgrade(), cx.entity().downgrade());
        let (f1, f2) = (field.clone(), field.clone());
        // `canPost`: send waits, dimmed, for something to send.
        let empty = field.read(cx).value(cx).trim().is_empty();
        Some(
            div()
                .flex()
                .items_end()
                .gap(sp(1.))
                .py(sp(1.))
                .pr(sp(1.))
                .pl(sp(3.))
                .rounded(theme::px(cx, Token::RadiusLg))
                .border_1()
                .border_color(theme::color(cx, Token::Hairline))
                // A press in the box stays the box's (the pane's own press would blur it).
                .on_mouse_down(moduo_ui::gpui::MouseButton::Left, |_, _, cx| {
                    cx.stop_propagation()
                })
                // A bare field has no inset of its own: the box's 12 px is the text's inset.
                .child(div().flex_1().min_w_0().self_center().child(field))
                .child(
                    IconButton::new("feed-composer-mention", IconName::AtSign, "Mention someone")
                        .size(IconButtonSize::Sm)
                        .on_click(move |w, cx| {
                            let f = f1.clone();
                            me.update(cx, |_, cx| {
                                let v = f.read(cx).value(cx).to_string();
                                let at = if v.is_empty() || v.ends_with(' ') {
                                    "@"
                                } else {
                                    " @"
                                };
                                f.update(cx, |f, cx| f.set_value(format!("{v}{at}"), w, cx));
                                let h = f.read(cx).focus_handle(cx);
                                h.focus(w, cx);
                            })
                            .ok();
                        }),
                )
                .child(
                    IconButton::new("feed-composer-send", IconName::ArrowUp, "Comment")
                        .size(IconButtonSize::Sm)
                        .disabled(empty)
                        .on_click(move |w, cx| {
                            let v = f2.read(cx).value(cx).to_string();
                            me2.update(cx, |d, cx| d.post_composer(v, w, cx)).ok();
                        }),
                )
                .into_any_element(),
        )
    }

    /// The open task's thread and the workspace's people have been read (or no task is open):
    /// what a parity capture waits for.
    pub fn thread_ready(&self) -> bool {
        match self.task_id.as_deref() {
            None => true,
            Some(id) => self.feed.as_ref().is_some_and(|(f, _)| f == id) && !self.people.is_empty(),
        }
    }

    /// The reactions on the open task's comments, as read.
    pub fn set_reactions(
        &mut self,
        task_id: &str,
        reactions: Vec<crate::feed::Reaction>,
        cx: &mut Context<Self>,
    ) {
        if self.task_id.as_deref() == Some(task_id) {
            self.reactions = reactions;
            cx.notify();
        }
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
