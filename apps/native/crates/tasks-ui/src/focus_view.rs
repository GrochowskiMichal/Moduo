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

use std::collections::HashSet;
use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    div, prelude::*, AnyElement, App, Context, FocusHandle, KeyDownEvent, SharedString, Window,
};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    dropdown, Button, ButtonSize, ButtonVariant, EmptyState, IconButton, MenuItem, MenuModel,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use crate::keys::*;
use crate::words::Clock;

#[path = "focus_up_next.rs"]
mod up_next_impl;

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
    /// A subtask on the Now card checked off (or back on).
    Check {
        id: String,
        done: bool,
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
    /// The moment between two tasks (NT-57; `focus-between.tsx`): the along-the-way offer, in
    /// Now's place until it's answered.
    between: Option<Task>,
    /// The task whose description shows whole ("Show more").
    expanded: Option<String>,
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
            between: None,
            expanded: None,
        }
    }

    pub fn set_snapshot(&mut self, snapshot: Arc<Snapshot>, cx: &mut Context<Self>) {
        if !Arc::ptr_eq(&snapshot, &self.snapshot) {
            self.snapshot = snapshot;
            cx.notify();
        }
    }

    /// The clock the view reads dates on.
    pub fn clock(&self) -> &Clock {
        &self.clock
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

    /// Tasks that wait on someone or something: In flight, never on the Now card (TV-F8).
    fn waiting_ids(&self) -> HashSet<String> {
        self.snapshot
            .waiting
            .iter()
            .map(|w| w.task_id.clone())
            .collect()
    }

    /// The offer shown between two tasks, if any.
    pub fn between(&self) -> Option<&Task> {
        self.between.as_ref()
    }

    /// Hand off went out for `id` (`focus-view.tsx` handOff): leaving it for the next in line, the
    /// along-the-way offer takes Now's place when one fits.
    pub fn handed_off(&mut self, id: &str, cx: &mut Context<Self>) {
        use moduo_tasks_core::focus::{along_the_way_offer, AlongTheWayInput};
        let s = self.snapshot.clone();
        let Some(leaving) = s.tasks.iter().find(|t| t.id == id).cloned() else {
            return;
        };
        let queued = self.queue();
        let lineup: HashSet<String> = s
            .queue
            .iter()
            .filter(|e| e.user_id == s.user_id)
            .map(|e| e.task_id.clone())
            .collect();
        let blocked = moduo_tasks_core::subtasks::blocked_task_ids(&s.tasks, &s.relations);
        let waiting = self.waiting_ids();
        self.between = along_the_way_offer(AlongTheWayInput {
            leaving: &leaving,
            next: queued.iter().find(|t| t.id != id),
            tasks: &s.tasks,
            lineup: &lineup,
            me: Some(&s.user_id),
            blocked: &blocked,
            waiting: &waiting,
        });
        cx.notify();
    }

    /// Take it: the offer goes on top of my line-up (it's the Now card).
    fn take_offer(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(t) = self.between.take() {
            self.say(FocusIntent::Promote { id: t.id }, window, cx);
            cx.notify();
        }
    }

    /// Not now: the offer goes; Now is back.
    fn decline_offer(&mut self, cx: &mut Context<Self>) {
        if self.between.take().is_some() {
            cx.notify();
        }
    }

    /// My queue's open tasks not in flight, in the queue's order.
    fn queue(&self) -> Vec<Task> {
        let s = &self.snapshot;
        let waiting = self.waiting_ids();
        let mut entries: Vec<_> = s.queue.iter().filter(|e| e.user_id == s.user_id).collect();
        entries.sort_by(|a, b| a.position.cmp(&b.position).then_with(|| a.id.cmp(&b.id)));
        entries
            .iter()
            .filter_map(|e| s.tasks.iter().find(|t| t.id == e.task_id))
            .filter(|t| t.deleted_at.is_none() && !t.category().is_closed())
            .filter(|t| !waiting.contains(&t.id))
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
        if !self.owns_key(window, cx) || !self.can_edit || self.between.is_some() {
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

    /// The Now card (`NowCard`): its quiet line and Start, the title, the folded description, the
    /// subtasks, and Done ⏎ · Skip S · Hand off W.
    fn now_card(&self, now: &Task, cx: &mut Context<Self>) -> AnyElement {
        use crate::focus_card as card;
        let s = self.snapshot.clone();
        let mut subs: Vec<Task> = s
            .tasks
            .iter()
            .filter(|t| t.parent_id.as_deref() == Some(now.id.as_str()) && t.deleted_at.is_none())
            .cloned()
            .collect();
        subs.sort_by(|a, b| a.position.cmp(&b.position).then_with(|| a.id.cmp(&b.id)));
        let title = text::snug(
            text::font(
                div().min_w_0(),
                Family::Sans,
                Token::Text2xl,
                Token::FontWeightRegular,
                cx,
            ),
            cx,
        )
        .text_color(theme::color(cx, Token::Foreground))
        .child(Self::title(now));
        let mut head = div().flex().flex_col().gap(sp(2.)).child(title);
        if !now.description.trim().is_empty() {
            let me = cx.entity().downgrade();
            let id = now.id.clone();
            let expanded = self.expanded.as_deref() == Some(now.id.as_str());
            head = head.child(card::description(
                now,
                &s,
                expanded,
                move |_, cx| {
                    let id = id.clone();
                    me.update(cx, |v, cx| {
                        v.expanded = if v.expanded.as_deref() == Some(id.as_str()) {
                            None
                        } else {
                            Some(id)
                        };
                        cx.notify();
                    })
                    .ok();
                },
                cx,
            ));
        }
        let subtasks = (!subs.is_empty()).then(|| {
            let me = cx.entity().downgrade();
            let done_ids: HashSet<String> = subs
                .iter()
                .filter(|t| t.status == moduo_contracts::vocab::TaskStatus::Done)
                .map(|t| t.id.clone())
                .collect();
            card::subtasks(
                &subs,
                self.can_edit,
                move |id, w, cx| {
                    let done = !done_ids.contains(&id);
                    me.update(cx, |v, cx| v.say(FocusIntent::Check { id, done }, w, cx))
                        .ok();
                },
                cx,
            )
        });
        let button = |id: &str,
                      label: &str,
                      variant: ButtonVariant,
                      key: (&str, &str),
                      intent: FocusIntent| {
            let me = cx.entity().downgrade();
            Button::new(SharedString::from(id.to_string()), label.to_string())
                .size(ButtonSize::Sm)
                .variant(variant)
                // Each word at its shaped width: the next button starts where the web's does.
                .shaped()
                .key(key.0.to_string(), key.1.to_string())
                .on_click(move |w, cx| {
                    let intent: FocusIntent = intent.clone();
                    me.update(cx, |v, cx| v.say(intent, w, cx)).ok();
                })
        };
        let actions = self.can_edit.then(|| {
            div()
                .flex()
                .flex_wrap()
                .items_center()
                .gap(sp(2.))
                .pt(sp(1.))
                .child(button(
                    "focus-done",
                    "Done",
                    ButtonVariant::Default,
                    ("focus-done-key", "⏎"),
                    FocusIntent::Done { id: now.id.clone() },
                ))
                .child(button(
                    "focus-skip",
                    "Skip",
                    ButtonVariant::Secondary,
                    ("focus-skip-key", "S"),
                    FocusIntent::Skip { id: now.id.clone() },
                ))
                .child(button(
                    "focus-hand-off-btn",
                    "Hand off",
                    ButtonVariant::Ghost,
                    ("focus-hand-off-key", "W"),
                    FocusIntent::HandOff { id: now.id.clone() },
                ))
        });
        findable(
            div()
                .id("focus-now")
                .aria_label(SharedString::from(Self::title(now))),
        )
        .flex()
        .flex_col()
        .gap(sp(3.))
        .px(sp(5.))
        .py(sp(4.))
        .rounded(theme::px(cx, Token::RadiusLg))
        .border_1()
        .border_color(theme::color(cx, Token::Border))
        .bg(theme::color(cx, Token::Card))
        .child(card::meta_line(now, &s, &self.clock, cx))
        .child(head)
        .children(subtasks)
        .children(actions)
        .into_any_element()
    }

    /// ⌥⇧↑ / ⌥⇧↓ on the selected Up next row moves it (React's row keys); true when it did.
    fn move_selected(&mut self, up: bool, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let queued = self.queue();
        let Some((now, rest)) = queued.split_first() else {
            return false;
        };
        let Some(sel) = self.selected.clone() else {
            return false;
        };
        let Some(i) = rest.iter().position(|t| t.id == sel) else {
            return false;
        };
        let after = if up {
            if i == 0 {
                return false;
            }
            if i >= 2 {
                Some(rest[i - 2].id.clone())
            } else {
                Some(now.id.clone())
            }
        } else {
            match rest.get(i + 1) {
                Some(n) => Some(n.id.clone()),
                None => return false,
            }
        };
        self.say(FocusIntent::Reorder { id: sel, after }, window, cx);
        true
    }

    /// The header (`focus-view.tsx` header): the title and Focus options ⋯.
    fn header(&self, cx: &mut Context<Self>) -> AnyElement {
        let options = dropdown(
            "focus-options-menu",
            IconButton::new("focus-options", IconName::Ellipsis, "Focus options")
                .size(moduo_ui::primitives::IconButtonSize::Sm),
            |_, _| {
                // The timer and arranging aren't on this app yet: the menu says what is.
                MenuModel::new(vec![MenuItem::action(
                    "focus-arrange",
                    "Arrange by project",
                )
                .disabled(true)])
            },
        );
        div()
            .flex_none()
            .flex()
            .items_center()
            .gap(sp(2.))
            .h(sp(7.))
            .mb(sp(3.))
            .child(
                text::font(
                    findable(div().id("focus-title").aria_label("Focus")),
                    Family::Display,
                    Token::TextLg,
                    Token::FontWeightRegular,
                    cx,
                )
                .flex_1()
                .min_w_0()
                .truncate()
                .text_color(theme::color(cx, Token::Foreground))
                .child("Focus"),
            )
            .child(options)
            .into_any_element()
    }

    /// The along-the-way offer (`AlongTheWayOffer`): one quick task from the project you're
    /// leaving, Take it ⏎ · Not now Esc.
    fn offer(&self, t: &Task, cx: &mut Context<Self>) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let project = self
            .snapshot
            .buckets
            .iter()
            .find(|b| b.id == t.bucket_id)
            .map_or_else(|| "Private project".to_string(), |b| b.name.clone());
        let mut line = Self::title(t);
        if let Some(est) = moduo_tasks_core::estimate_of(t).filter(|e| *e > 0) {
            line.push_str(&format!(" · {}", crate::words::format_duration(est)));
        }
        let (take, decline) = (cx.entity().downgrade(), cx.entity().downgrade());
        findable(div().id("focus-offer").aria_label("Along the way"))
            .flex()
            .flex_col()
            .gap(sp(2.))
            .p(sp(4.))
            .rounded(theme::px(cx, Token::RadiusLg))
            .border_1()
            .border_color(theme::color(cx, Token::Hairline))
            .bg(theme::color(cx, Token::Card))
            .child(
                div()
                    .flex()
                    .gap(sp(1.5))
                    .text_color(muted)
                    .child("Before you leave")
                    .child(div().text_color(fg).child(project)),
            )
            .child(
                findable(
                    div()
                        .id("focus-offer-task")
                        .aria_label(SharedString::from(Self::title(t))),
                )
                .text_color(fg)
                .child(line),
            )
            .children(self.can_edit.then(|| {
                div()
                    .flex()
                    .gap(sp(2.))
                    .child(
                        Button::new("focus-offer-take", "Take it").on_click(move |w, cx| {
                            take.update(cx, |v, cx| v.take_offer(w, cx)).ok();
                        }),
                    )
                    .child(
                        Button::new("focus-offer-not-now", "Not now")
                            .variant(ButtonVariant::Ghost)
                            .on_click(move |_, cx| {
                                decline.update(cx, |v, cx| v.decline_offer(cx)).ok();
                            }),
                    )
            }))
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
        let queued = self.queue();
        if queued.is_empty() {
            // Nothing left to move on to: no offer waits.
            self.between = None;
        }
        let body = match queued.split_first() {
            None => self.empty(&queued, cx),
            Some((now, rest)) => {
                if self.expanded.as_deref().is_some_and(|e| e != now.id) {
                    self.expanded = None;
                }
                let card = match self.between.clone() {
                    Some(offer) => self.offer(&offer, cx),
                    None => self.now_card(now, cx),
                };
                let up = self.up_next(rest, cx);
                div()
                    .flex()
                    .flex_col()
                    .gap(sp(5.))
                    .child(card)
                    .child(up)
                    .into_any_element()
            }
        };
        let header = self.header(cx);
        findable(div().id("focus-screen").aria_label("Focus"))
            .key_context(FOCUS_CONTEXT)
            .track_focus(&focus)
            .size_full()
            .flex()
            .flex_col()
            .on_key_down(cx.listener(|v, e: &KeyDownEvent, w, cx| {
                let k = &e.keystroke;
                if !(k.modifiers.alt && k.modifiers.shift) || !v.can_edit {
                    return;
                }
                let up = match k.key.as_str() {
                    "up" => true,
                    "down" => false,
                    _ => return,
                };
                if v.move_selected(up, w, cx) {
                    cx.stop_propagation();
                }
            }))
            .on_click(cx.listener(|v, _, w, cx| v.focus_handle(cx).focus(w, cx)))
            .on_action(cx.listener(|v, _: &FocusEnter, w, cx| {
                // Between tasks, ⏎ takes the offer.
                if v.between.is_some() {
                    if v.owns_key(w, cx) && v.can_edit {
                        v.take_offer(w, cx);
                    }
                    return;
                }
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
            .on_action(cx.listener(|v, _: &FocusDecline, w, cx| {
                // Esc declines the offer; with none, it's the wider scope's.
                if v.between.is_some() && v.owns_key(w, cx) {
                    v.decline_offer(cx);
                } else {
                    cx.propagate();
                }
            }))
            .on_action(cx.listener(|v, _: &FocusPromote, w, cx| {
                if !v.owns_key(w, cx) || !v.can_edit {
                    return;
                }
                if let Some(id) = v.selected.clone() {
                    v.say(FocusIntent::Promote { id }, w, cx);
                }
            }))
            .child(header)
            .child(
                div()
                    .id("focus-scroll")
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .child(
                        div()
                            .mx_auto()
                            .w_full()
                            .max_w(sp(168.)) // design-literal: max-w-2xl
                            .flex()
                            .flex_col()
                            .gap(sp(5.))
                            .pb(sp(6.))
                            .child(body),
                    ),
            )
    }
}
