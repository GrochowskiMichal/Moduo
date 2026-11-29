//! The Focus place (NT-40; `focus-view.tsx` :140, `focus-now-card.tsx`, `focus-up-next.tsx`,
//! `focus-empty-state.tsx`): my queue as one Now card (its first open task) and Up next, with Done,
//! Skip (to the end), Hand off, "Focus on this", Remove from Focus and reorder; with nothing lined
//! up, "Nothing lined up" and what's scheduled today to add.
//!
//! The traps this file exists for:
//!   - **It draws the queue it is handed** (a queue op's answer replaces the whole slice): never a
//!     copy of its own order.
//!   - **Focus may keep nothing selected** (`.claude/rules/tasks-ui.md`).
//!   - **The keys are the screen's only while it holds focus** (⏎ has no Undo), bound in its own
//!     context (`FOCUS_CONTEXT`).

use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    div, prelude::*, AnyElement, App, Context, FocusHandle, SharedString, Window,
};
use moduo_ui::primitives::{Button, DetailTitle, EmptyState};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::keys::*;
use crate::words::Clock;

/// The Focus screen's key context.
pub const FOCUS_CONTEXT: &str = "Focus";

/// What the person asked Focus for (the owner runs the commands).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FocusIntent {
    Done {
        id: String,
    },
    /// To the end of my queue.
    Skip {
        id: String,
    },
    Capture,
    HandOff {
        id: String,
    },
    /// "Focus on this": it becomes the Now card.
    Promote {
        id: String,
    },
    Remove {
        id: String,
    },
    /// Right after `after`, or first.
    Reorder {
        id: String,
        after: Option<String>,
    },
    /// Add these to my queue (the empty state's "Add to Focus").
    LineUp {
        ids: Vec<String>,
    },
}

pub type OnFocusIntent = Rc<dyn Fn(FocusIntent, &mut Window, &mut App)>;

pub struct FocusView {
    snapshot: Arc<Snapshot>,
    clock: Clock,
    focus: Option<FocusHandle>,
    selected: Option<String>,
    can_edit: bool,
    on_intent: Option<OnFocusIntent>,
}

impl FocusView {
    pub fn new(snapshot: Arc<Snapshot>, clock: Clock) -> Self {
        Self {
            snapshot,
            clock,
            focus: None,
            selected: None,
            can_edit: true,
            on_intent: None,
        }
    }

    pub fn set_snapshot(&mut self, snapshot: Arc<Snapshot>, cx: &mut Context<Self>) {
        if !Arc::ptr_eq(&snapshot, &self.snapshot) {
            self.snapshot = snapshot;
            cx.notify();
        }
    }

    pub fn set_clock(&mut self, clock: Clock) {
        self.clock = clock;
    }

    pub fn set_can_edit(&mut self, can_edit: bool, cx: &mut Context<Self>) {
        self.can_edit = can_edit;
        cx.notify();
    }

    pub fn on_intent(&mut self, f: impl Fn(FocusIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    fn say(&self, intent: FocusIntent, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_intent.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
    }

    /// My queue's open tasks, in the queue's order.
    fn queue(&self) -> Vec<Task> {
        let s = &self.snapshot;
        let mut entries: Vec<_> = s.queue.iter().filter(|e| e.user_id == s.user_id).collect();
        entries.sort_by(|a, b| a.position.cmp(&b.position).then_with(|| a.id.cmp(&b.id)));
        entries
            .iter()
            .filter_map(|e| s.tasks.iter().find(|t| t.id == e.task_id))
            .filter(|t| t.deleted_at.is_none() && !t.category().is_closed())
            .cloned()
            .collect()
    }

    /// Open tasks scheduled today, not lined up yet (the empty state's offer).
    fn scheduled_today(&self, queued: &[Task]) -> Vec<Task> {
        let today = self.clock.now.date();
        let tz = self.clock.now.time_zone().clone();
        self.snapshot
            .tasks
            .iter()
            .filter(|t| t.deleted_at.is_none() && t.category().is_open())
            .filter(|t| !queued.iter().any(|q| q.id == t.id))
            .filter(|t| {
                t.scheduled_at
                    .as_deref()
                    .and_then(|s| s.parse::<jiff::Timestamp>().ok())
                    .is_some_and(|at| at.to_zoned_datetime(tz.clone()).date() == today)
            })
            .cloned()
            .collect()
    }

    fn focus_handle(&mut self, cx: &mut App) -> FocusHandle {
        self.focus.get_or_insert_with(|| cx.focus_handle()).clone()
    }

    fn owns_key(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let mine = self.focus_handle(cx).is_focused(window);
        if !mine {
            cx.propagate();
        }
        mine
    }

    fn now_id(&self) -> Option<String> {
        self.queue().first().map(|t| t.id.clone())
    }

    fn on_now(
        &mut self,
        make: fn(String) -> FocusIntent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if !self.owns_key(window, cx) || !self.can_edit {
            return;
        }
        if let Some(id) = self.now_id() {
            self.say(make(id), window, cx);
        }
    }

    fn title(t: &Task) -> String {
        if t.title.is_empty() {
            "Untitled".into()
        } else {
            t.title.clone()
        }
    }

    fn button(
        &self,
        id: String,
        label: &str,
        intent: FocusIntent,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let me = cx.entity().downgrade();
        Button::new(SharedString::from(id), label.to_string())
            .on_click(move |w, cx| {
                let intent = intent.clone();
                me.update(cx, |v, cx| v.say(intent, w, cx)).ok();
            })
            .into_any_element()
    }

    fn empty(&self, queued: &[Task], cx: &mut Context<Self>) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let today = self.scheduled_today(queued);
        let mut col = div().flex().flex_col().gap(sp(3.)).child(
            findable(div().id("focus-empty").aria_label("Nothing lined up"))
                .child(EmptyState::new("Nothing lined up")),
        );
        if today.is_empty() {
            col =
                col.child(div().text_color(muted).child(
                    "Or plan your day: tasks you schedule for today show up here to line up.",
                ));
        } else {
            col = col.child(
                div()
                    .text_color(muted)
                    .child("Or start from what’s scheduled today:"),
            );
            for t in &today {
                col = col.child(
                    div()
                        .flex()
                        .items_center()
                        .gap(sp(2.))
                        .child(div().flex_1().child(Self::title(t)))
                        .child(self.button(
                            format!("focus-add-{}", t.id),
                            "Add to Focus",
                            FocusIntent::LineUp {
                                ids: vec![t.id.clone()],
                            },
                            cx,
                        )),
                );
            }
        }
        col.into_any_element()
    }
}

impl Render for FocusView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let focus = self.focus_handle(cx);
        let fg = theme::color(cx, Token::Foreground);
        let muted = theme::color(cx, Token::MutedForeground);
        let queued = self.queue();
        let body = match queued.split_first() {
            None => self.empty(&queued, cx),
            Some((now, rest)) => {
                let mut up = div().flex().flex_col().gap(sp(1.));
                let minutes: i64 = rest.iter().filter_map(moduo_tasks_core::estimate_of).sum();
                let mut head = format!("Up next · {}", rest.len());
                if minutes > 0 {
                    head.push_str(&format!(" · ~{}", crate::words::format_duration(minutes)));
                }
                up = up.child(
                    findable(
                        div()
                            .id("focus-up-next")
                            .aria_label(SharedString::from(head.clone())),
                    )
                    .text_color(muted)
                    .child(head),
                );
                for (i, t) in rest.iter().enumerate() {
                    let selected = self.selected.as_deref() == Some(t.id.as_str());
                    let id = t.id.clone();
                    let after_up = if i == 0 {
                        None
                    } else {
                        Some(if i >= 2 {
                            Some(rest[i - 2].id.clone())
                        } else {
                            Some(now.id.clone())
                        })
                    };
                    let after_down = rest.get(i + 1).map(|n| Some(n.id.clone()));
                    let mut row = findable(
                        div()
                            .id(SharedString::from(format!("focus-next-{}", t.id)))
                            .aria_label(SharedString::from(Self::title(t))),
                    )
                    .flex()
                    .items_center()
                    .gap(sp(2.))
                    .px(sp(2.))
                    .aria_selected(selected)
                    .on_click(cx.listener(move |v, _, w, cx| {
                        v.selected = Some(id.clone());
                        v.focus_handle(cx).focus(w, cx);
                        cx.notify();
                    }))
                    .child(div().flex_1().text_color(fg).child(Self::title(t)));
                    if self.can_edit {
                        row = row.child(self.button(
                            format!("focus-next-{}-promote", t.id),
                            "Focus on this",
                            FocusIntent::Promote { id: t.id.clone() },
                            cx,
                        ));
                        if let Some(after) = after_up {
                            row = row.child(self.button(
                                format!("focus-next-{}-up", t.id),
                                "Move up",
                                FocusIntent::Reorder {
                                    id: t.id.clone(),
                                    after,
                                },
                                cx,
                            ));
                        }
                        if let Some(after) = after_down {
                            row = row.child(self.button(
                                format!("focus-next-{}-down", t.id),
                                "Move down",
                                FocusIntent::Reorder {
                                    id: t.id.clone(),
                                    after,
                                },
                                cx,
                            ));
                        }
                        row = row.child(self.button(
                            format!("focus-next-{}-remove", t.id),
                            "Remove from Focus",
                            FocusIntent::Remove { id: t.id.clone() },
                            cx,
                        ));
                    }
                    up = up.child(row);
                }
                div()
                    .flex()
                    .flex_col()
                    .gap(sp(4.))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .gap(sp(2.))
                            .p(sp(4.))
                            .rounded(theme::px(cx, Token::RadiusLg))
                            .bg(theme::color(cx, Token::Card))
                            .child(div().text_color(muted).child("Now"))
                            .child(
                                findable(
                                    div()
                                        .id("focus-now")
                                        .aria_label(SharedString::from(Self::title(now))),
                                )
                                .child(DetailTitle::new(Self::title(now))),
                            )
                            .children(self.can_edit.then(|| {
                                div()
                                    .flex()
                                    .gap(sp(2.))
                                    .child(self.button(
                                        "focus-done".into(),
                                        "Done",
                                        FocusIntent::Done { id: now.id.clone() },
                                        cx,
                                    ))
                                    .child(self.button(
                                        "focus-skip".into(),
                                        "Skip",
                                        FocusIntent::Skip { id: now.id.clone() },
                                        cx,
                                    ))
                            })),
                    )
                    .child(up)
                    .into_any_element()
            }
        };
        findable(div().id("focus-screen").aria_label("Focus"))
            .key_context(FOCUS_CONTEXT)
            .track_focus(&focus)
            .size_full()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .p(sp(4.))
            .on_click(cx.listener(|v, _, w, cx| v.focus_handle(cx).focus(w, cx)))
            .on_action(cx.listener(|v, _: &FocusEnter, w, cx| {
                v.on_now(|id| FocusIntent::Done { id }, w, cx)
            }))
            .on_action(
                cx.listener(|v, _: &FocusSkip, w, cx| {
                    v.on_now(|id| FocusIntent::Skip { id }, w, cx)
                }),
            )
            .on_action(cx.listener(|v, _: &FocusHandOff, w, cx| {
                v.on_now(|id| FocusIntent::HandOff { id }, w, cx)
            }))
            .on_action(cx.listener(|v, _: &FocusCapture, w, cx| {
                if v.owns_key(w, cx) && v.can_edit {
                    v.say(FocusIntent::Capture, w, cx);
                }
            }))
            .on_action(cx.listener(|_, _: &FocusDecline, _, cx| cx.propagate()))
            .on_action(cx.listener(|v, _: &FocusPromote, w, cx| {
                if !v.owns_key(w, cx) || !v.can_edit {
                    return;
                }
                if let Some(id) = v.selected.clone() {
                    v.say(FocusIntent::Promote { id }, w, cx);
                }
            }))
            .child(div().text_color(fg).child("Focus"))
            .child(body)
    }
}
