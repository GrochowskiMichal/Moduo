//! Focus (NT-40, NT-57; `focus-view.tsx` :140, `focus-now-card.tsx`, `focus-up-next.tsx`,
//! `focus-empty-state.tsx`; old `focus_view.rs`, `focus_card.rs`, `focus_up_next.rs`,
//! `focus_hand_off.rs`, app `tasks_focus.rs`): my queue as one Now card (its first open task) and
//! Up next, with Done, Skip (to the end), Hand off, "Focus on this", Remove from Focus and reorder;
//! with nothing lined up, "Nothing lined up" and what's scheduled today to add.
//!
//! The traps:
//!   - **It draws the queue it is handed** (a queue op's answer replaces the whole slice): the
//!     queue is worked out from `ctx.snapshot` on every sync, never kept as an order of its own.
//!   - **Focus may keep nothing selected** (`ui::has_backstop`): `selected` is Up next's own
//!     highlighted row, not the Tasks cursor.
//!   - **The keys are the screen's only while it holds focus** (⏎ has no Undo): they arrive through
//!     the screen's `on_key(FOCUS_SCOPES)` only.
//!   - C opens quick add through `UiRequest::OpenCapture { place: "today", queue: true }`; W opens
//!     the hand-off form held here (`hand_off`); a subtask's check is a status edit.

pub mod card;
pub mod hand_off;
pub mod up_next;

use std::collections::HashSet;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_core::statuses::StatusTarget;
use moduo_ui::rune::{self, El};

use crate::choices::{Choice, Choices};
use crate::edit::TaskEdit;
use crate::host::TasksHost;
use crate::intent::{FocusIntent, HandOff, TasksIntent};
use crate::keys::TaskKey;
use crate::ui::{Ctx, Out, Surface, TasksUi, UiRequest};

use hand_off::{check_back_at, HandOffForm};

/// The screen's element key (a click on it takes the keyboard).
pub const SCREEN_KEY: &str = "focus/screen";

/// The empty state's words.
pub const NOTHING_LINED_UP: &str = "Nothing lined up";
pub const PLAN_YOUR_DAY: &str =
    "Or plan your day: tasks you schedule for today show up here to line up.";
pub const START_FROM_TODAY: &str = "Or start from what’s scheduled today:";

/// The Focus screen's state (the old `FocusView` entity).
#[derive(Clone, Default)]
pub struct FocusState {
    /// My queue's open tasks not in flight, in the queue's order (worked out on sync).
    pub queue: Vec<Task>,
    /// Open tasks scheduled today, not lined up yet (the empty state's offer).
    pub today: Vec<Task>,
    /// The highlighted Up next row (⇧F and ⌥⇧↑/↓ act on it).
    pub selected: Option<String>,
    /// The moment between two tasks (NT-57; `focus-between.tsx`): the along-the-way offer, in
    /// Now's place until it's answered.
    pub between: Option<Task>,
    /// The task whose description shows whole ("Show more").
    pub expanded: Option<String>,
    /// The hand-off form, open for a task.
    pub hand_off: Option<HandOffForm>,
}

/// Tasks that wait on someone or something: In flight, never on the Now card (TV-F8).
fn waiting_ids(ctx: &Ctx) -> HashSet<String> {
    ctx.snapshot
        .waiting
        .iter()
        .map(|w| w.task_id.clone())
        .collect()
}

/// My queue's open tasks not in flight, in the queue's order.
pub fn queue_of(ctx: &Ctx) -> Vec<Task> {
    let s = &ctx.snapshot;
    let waiting = waiting_ids(ctx);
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

/// Open tasks scheduled today, not lined up yet.
pub fn scheduled_today(ctx: &Ctx, queued: &[Task]) -> Vec<Task> {
    let today = ctx.clock.now.date();
    let tz = ctx.clock.now.time_zone().clone();
    ctx.snapshot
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

/// The header's Focus options ⋯: the timer and arranging aren't on this app yet; it says what is.
pub fn options_menu() -> Choices {
    Choices::new(vec![
        Choice::action("focus-arrange", "Arrange by project").disabled(true)
    ])
}

impl FocusState {
    /// The Now card's task.
    pub fn now(&self) -> Option<&Task> {
        self.queue.first()
    }

    /// Up next: the queue after Now.
    pub fn up_next(&self) -> &[Task] {
        self.queue.get(1..).unwrap_or(&[])
    }

    fn say(&self, intent: FocusIntent, out: &mut Out) {
        out.push(TasksIntent::Focus(intent));
    }

    /// Done ⏎, Skip S, Hand off W act on Now; not without rights or while an offer waits.
    fn on_now(&mut self, make: fn(String) -> FocusIntent, ctx: &Ctx, out: &mut Out) {
        if !ctx.can_edit || self.between.is_some() {
            return;
        }
        if let Some(id) = self.now().map(|t| t.id.clone()) {
            self.say(make(id), out);
        }
    }

    /// Done ⏎: the Now card is checked off; the next one takes its place.
    pub fn done(&mut self, ctx: &Ctx, out: &mut Out) {
        self.on_now(|id| FocusIntent::Done { id }, ctx, out);
    }

    /// Skip S: Now goes to the end of my queue.
    pub fn skip(&mut self, ctx: &Ctx, out: &mut Out) {
        self.on_now(|id| FocusIntent::Skip { id }, ctx, out);
    }

    /// Hand off W: the form opens for the Now card.
    pub fn start_hand_off(&mut self, ctx: &Ctx, out: &mut Out) {
        if !ctx.can_edit || self.between.is_some() {
            return;
        }
        if let Some(id) = self.now().map(|t| t.id.clone()) {
            self.open_hand_off(&id, ctx, out);
        }
    }

    /// The hand-off form for a task (the Now card's "Hand off" button, W).
    pub fn open_hand_off(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if !ctx.can_edit {
            return;
        }
        let form = HandOffForm::new(id);
        out.focus(form.field_key());
        self.hand_off = Some(form);
    }

    /// C: a capture that files into my queue ("New, at the top of Up next").
    pub fn capture(&mut self, ctx: &Ctx, out: &mut Out) {
        if ctx.can_edit {
            out.request(UiRequest::OpenCapture {
                place: "today".into(),
                queue: true,
            });
        }
    }

    /// "Focus on this" (▶ on an Up next row, ⇧F on the selected one): it becomes the Now card.
    pub fn promote(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if ctx.can_edit {
            self.say(FocusIntent::Promote { id: id.into() }, out);
        }
    }

    /// ✕ on an Up next row: Remove from Focus.
    pub fn remove(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if ctx.can_edit {
            self.say(FocusIntent::Remove { id: id.into() }, out);
        }
    }

    /// The empty state's "Add to Focus" on a task scheduled today.
    pub fn line_up(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if ctx.can_edit {
            self.say(
                FocusIntent::LineUp {
                    ids: vec![id.into()],
                },
                out,
            );
        }
    }

    /// A click on an Up next row: it's selected, and the screen takes the keyboard.
    pub fn select(&mut self, id: &str, out: &mut Out) {
        self.selected = Some(id.into());
        out.focus(SCREEN_KEY);
    }

    /// A click on the screen: it takes the keyboard.
    pub fn take_keys(&mut self, out: &mut Out) {
        out.focus(SCREEN_KEY);
    }

    /// "Show more" / "Show less" on a task's description.
    pub fn toggle_expanded(&mut self, id: &str) {
        self.expanded = if self.expanded.as_deref() == Some(id) {
            None
        } else {
            Some(id.into())
        };
    }

    /// A subtask on the Now card checked off (or back on): the same status change the detail's
    /// checklist sends.
    pub fn check(&mut self, sub_id: &str, ctx: &Ctx, out: &mut Out) {
        if !ctx.can_edit {
            return;
        }
        let done = ctx
            .task(sub_id)
            .is_none_or(|t| t.status != TaskStatus::Done);
        let target = StatusTarget::Category(if done {
            TaskStatusCategory::Done
        } else {
            TaskStatusCategory::Todo
        });
        out.push(TasksIntent::Edit(TaskEdit::Status {
            id: sub_id.into(),
            target,
        }));
    }

    /// ⌥⇧↑ / ⌥⇧↓ on the selected Up next row moves it (React's row keys); true when it did.
    pub fn move_selected(&mut self, up: bool, ctx: &Ctx, out: &mut Out) -> bool {
        if !ctx.can_edit {
            return false;
        }
        let Some((now, rest)) = self.queue.split_first() else {
            return false;
        };
        let Some(sel) = self.selected.clone() else {
            return false;
        };
        let Some(i) = rest.iter().position(|t| t.id == sel) else {
            return false;
        };
        let after = if up {
            match i {
                0 => return false,
                1 => Some(now.id.clone()),
                _ => Some(rest[i - 2].id.clone()),
            }
        } else {
            match rest.get(i + 1) {
                Some(n) => Some(n.id.clone()),
                None => return false,
            }
        };
        self.say(FocusIntent::Reorder { id: sel, after }, out);
        true
    }

    /// Hand off went out for `id` (`focus-view.tsx` handOff): leaving it for the next in line, the
    /// along-the-way offer takes Now's place when one fits.
    pub fn handed_off(&mut self, id: &str, ctx: &Ctx) {
        use moduo_tasks_core::focus::{along_the_way_offer, AlongTheWayInput};
        let s = ctx.snapshot.clone();
        let Some(leaving) = s.tasks.iter().find(|t| t.id == id).cloned() else {
            return;
        };
        let lineup: HashSet<String> = s
            .queue
            .iter()
            .filter(|e| e.user_id == s.user_id)
            .map(|e| e.task_id.clone())
            .collect();
        let blocked = moduo_tasks_core::subtasks::blocked_task_ids(&s.tasks, &s.relations);
        let waiting = waiting_ids(ctx);
        self.between = along_the_way_offer(AlongTheWayInput {
            leaving: &leaving,
            next: self.queue.iter().find(|t| t.id != id),
            tasks: &s.tasks,
            lineup: &lineup,
            me: Some(&s.user_id),
            blocked: &blocked,
            waiting: &waiting,
        });
    }

    /// Take it (⏎, "Take it"): the offer goes on top of my line-up (it's the Now card).
    pub fn take_offer(&mut self, ctx: &Ctx, out: &mut Out) {
        if !ctx.can_edit {
            return;
        }
        if let Some(t) = self.between.take() {
            self.say(FocusIntent::Promote { id: t.id }, out);
        }
    }

    /// Not now (Esc, "Not now"): the offer goes; Now is back. False when there was none.
    pub fn decline_offer(&mut self) -> bool {
        self.between.take().is_some()
    }

    // ── the hand-off form ──

    /// ⏎ in the query, or a click on "Something else": the typed target is chosen.
    pub fn hand_off_commit_query(&mut self, out: &mut Out) {
        let typed = self.hand_off.as_ref().map(HandOffForm::typed);
        if let Some(typed) = typed.filter(|t| !t.is_empty()) {
            self.hand_off_choose(&typed, out);
        }
    }

    /// Who or what it now waits on (at most 200 characters); the note takes the keyboard.
    pub fn hand_off_choose(&mut self, target: &str, out: &mut Out) {
        if let Some(f) = self.hand_off.as_mut() {
            f.target = Some(target.chars().take(200).collect());
            out.focus(f.field_key());
        }
    }

    /// "Change": back to picking.
    pub fn hand_off_change(&mut self, out: &mut Out) {
        if let Some(f) = self.hand_off.as_mut() {
            f.target = None;
            out.focus(f.field_key());
        }
    }

    /// A check-back segment picked (`CHECK_BACKS` value).
    pub fn hand_off_check_back(&mut self, value: &str) {
        if let Some(f) = self.hand_off.as_mut() {
            f.check_back = value.into();
        }
    }

    /// Esc in a field, or "Cancel".
    pub fn hand_off_cancel(&mut self) {
        self.hand_off = None;
    }

    /// "Hand off", or ⏎ in the note: the waiting mark with its check-back, the note as a comment,
    /// then the moment between two tasks. Nothing without a target.
    pub fn hand_off_submit(&mut self, ctx: &Ctx, out: &mut Out) {
        let Some(form) = self.hand_off.as_ref() else {
            return;
        };
        let Some(target) = form.target.clone() else {
            return;
        };
        let form = self.hand_off.take().unwrap_or_default();
        if !ctx.can_edit {
            return;
        }
        let at = check_back_at(
            &form.check_back,
            &ctx.clock.now,
            jiff::civil::Weekday::Monday,
        );
        let note = form.note.text.trim().to_string();
        out.push(TasksIntent::HandOff(HandOff {
            task_id: form.task_id.clone(),
            target,
            check_back_at: at.map(|t| t.to_string()),
            note: note.clone(),
        }));
        if !note.is_empty() {
            out.push(TasksIntent::Edit(TaskEdit::PostComment {
                id: form.task_id.clone(),
                body: format!("Where I left off: {note}"),
            }));
        }
        self.handed_off(&form.task_id, ctx);
    }
}

impl Surface for FocusState {
    fn sync(&mut self, ctx: &Ctx, _out: &mut Out) {
        self.queue = queue_of(ctx);
        self.today = if self.queue.is_empty() {
            scheduled_today(ctx, &self.queue)
        } else {
            Vec::new()
        };
        if self.queue.is_empty() {
            // Nothing left to move on to: no offer waits.
            self.between = None;
        }
        let now = self.now().map(|t| t.id.clone());
        if self.expanded.is_some() && self.expanded != now {
            self.expanded = None;
        }
        if self
            .selected
            .as_ref()
            .is_some_and(|s| !self.up_next().iter().any(|t| t.id == *s))
        {
            self.selected = None;
        }
    }

    fn key(&mut self, key: TaskKey, ctx: &Ctx, out: &mut Out) -> bool {
        match key {
            TaskKey::FocusEnter => {
                // Between tasks, ⏎ takes the offer.
                if self.between.is_some() {
                    self.take_offer(ctx, out);
                } else {
                    self.done(ctx, out);
                }
                true
            }
            // Esc declines the offer; with none, it's the wider scope's.
            TaskKey::FocusDecline => self.decline_offer(),
            TaskKey::FocusCapture => {
                self.capture(ctx, out);
                true
            }
            TaskKey::FocusSkip => {
                self.skip(ctx, out);
                true
            }
            TaskKey::FocusHandOff => {
                self.start_hand_off(ctx, out);
                true
            }
            TaskKey::FocusPromote => {
                if let Some(id) = self.selected.clone() {
                    self.promote(&id, ctx, out);
                }
                true
            }
            _ => false,
        }
    }
}

// ── drawing (stubs) ──

/// The Focus screen: the header, then the Now card (or the offer) over Up next, or the empty state.
pub fn focus_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `focus_view.rs` `impl Render for FocusView`; `.on_key(on_key::<S>(FOCUS_SCOPES))`, a raw ⌥⇧↑/↓ handler calling `move_selected`).
    rune::text("focus")
}

/// The header: "Focus" and its ⋯ (`options_menu`).
pub fn header_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `focus_view.rs` `fn header`).
    rune::text("Focus")
}

/// The Now card: `card::meta_line` and Start, the title, the folded description, the subtasks,
/// and Done ⏎ · Skip S · Hand off W.
pub fn now_card_view<S: TasksHost>(_t: &TasksUi, _now: &Task) -> El {
    // TODO(rune-port): draw (old `focus_view.rs` `fn now_card`, `focus_card.rs` `meta_line`, `description`, `subtasks`).
    rune::text("now")
}

/// The along-the-way offer: "Before you leave <project>", the task, Take it ⏎ · Not now Esc.
pub fn offer_view<S: TasksHost>(_t: &TasksUi, _offer: &Task) -> El {
    // TODO(rune-port): draw (old `focus_view.rs` `fn offer`).
    rune::text("offer")
}

/// Up next: `up_next::up_next_label` over `up_next::up_next_rows`, or `up_next::LAST_ONE`.
pub fn up_next_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `focus_up_next.rs` `fn up_next`, `fn up_next_row`).
    rune::text("up next")
}

/// Nothing lined up, and what's scheduled today with "Add to Focus".
pub fn empty_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `focus_view.rs` `fn empty`).
    rune::text(NOTHING_LINED_UP)
}

/// The hand-off dialog's body (the app's dialog "Hand off" holds it while `hand_off` is open).
pub fn hand_off_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `focus_hand_off.rs` `impl Render for HandOffForm`, `pick_step`, `details_step`).
    rune::text("hand off")
}
