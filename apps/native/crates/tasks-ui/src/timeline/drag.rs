//! The Timeline's editing by pointer (NT-47; `use-timeline-canvas.ts`, `timeline-drag-store.ts`,
//! `use-timeline-writes.tsx`, `timeline-deps-layer.tsx`, `use-timeline-drop.tsx`): a mark moves, a
//! band moves or resizes from an edge, a no-date task dropped on the track takes a day, and the
//! dependency lines run between the marks. Each finished edit pushes one `TimelineIntent` (one
//! write, one Undo).
//!
//! The traps this file exists for (`.claude/rules/ui-drag.md`):
//!   - **Days come from the raw pointer and the track's box drawn now** ([`set_track_rect`]),
//!     read again at the drop, never summed from deltas.
//!   - **Three exits**: release, Escape, and a move with no button down any more.
//!   - **The click after a drag is swallowed**, or the mark under the pointer opens.
//!   - **Lines follow their marks**: they are worked out from where the marks are drawn now
//!     (`preview_day`), so a mark previewed mid-drag drags its lines along.
//!
//! [`set_track_rect`]: TimelineState::set_track_rect

use moduo_tasks_core::timeline::drag::{move_span, SpanEdge, DRAG_THRESHOLD_PX};
use moduo_tasks_core::timeline::{day_at_x, key_of_day, Day, DaySpan};

use super::{TimelineItemKind, TimelineState};
use crate::board::Bounds;
use crate::intent::{SpanTarget, TasksIntent, TimelineIntent};
use crate::ui::{Ctx, Out};

/// What a press on the canvas holds.
#[derive(Clone, Debug, PartialEq)]
pub enum TimelineGrab {
    /// A task's point, on its day.
    Point { task_id: String, day: Day },
    /// A section's band or a project's bar, by one of its parts.
    Band {
        target: SpanTarget,
        span: DaySpan,
        edge: SpanEdge,
    },
    /// A task from the no-date panel.
    Undated { task_id: String },
}

/// A press, and the drag it turns into past the threshold (window coordinates).
#[derive(Clone, Debug, PartialEq)]
pub struct TimelineDrag {
    pub grab: TimelineGrab,
    pub from: (f32, f32),
    pub pointer: (f32, f32),
    pub active: bool,
}

/// A dependency (blocker → blocked) whose two marks are drawn: from the blocker's right edge to
/// the blocked one's left edge. Xs are on the track (scroll applied); rows index `rows()`.
#[derive(Clone, Debug, PartialEq)]
pub struct DependencyLine {
    pub blocker: String,
    pub blocked: String,
    pub from_row: usize,
    pub from_x: f64,
    pub to_row: usize,
    pub to_x: f64,
}

impl TimelineState {
    /// The drag in progress (past the threshold), if any.
    pub fn dragging(&self) -> Option<&TimelineDrag> {
        self.drag.as_ref().filter(|d| d.active)
    }

    /// The drawing records the track's box (window coordinates).
    pub fn set_track_rect(&mut self, b: Bounds) {
        self.track_rect = Some(b);
    }

    /// The window x of a day's middle, from the track's box as drawn (tests, the drawing).
    pub fn window_x_of_day(&self, day: Day) -> Option<f32> {
        let t = self.track_rect?;
        Some(t.x + self.x_on_track(day) as f32)
    }

    /// The day under a window x, from the track's box as drawn now.
    pub fn day_under(&self, x: f32) -> Option<Day> {
        let track = self.track_rect?;
        let on = f64::from(x - track.x) + self.scroll_left;
        Some(day_at_x(self.range, self.day_width(), on))
    }

    fn on_track(&self, p: (f32, f32)) -> bool {
        self.track_rect.is_some_and(|t| t.contains(p))
    }

    /// Days the active drag has travelled (0 before the threshold).
    pub fn drag_delta(&self) -> Day {
        match self.dragging() {
            Some(d) => match (self.day_under(d.pointer.0), self.day_under(d.from.0)) {
                (Some(a), Some(b)) => a - b,
                _ => 0,
            },
            None => 0,
        }
    }

    /// Where a point is drawn now: its day, moved while it (or the selection it rides with) drags.
    pub fn preview_day(&self, task_id: &str, day: Day) -> Day {
        match self.dragging().map(|d| &d.grab) {
            Some(TimelineGrab::Point { task_id: held, .. })
                if held == task_id || self.moves_with(held, task_id) =>
            {
                day + self.drag_delta()
            }
            _ => day,
        }
    }

    /// Where a band is drawn now.
    pub fn preview_span(&self, target: Option<&SpanTarget>, span: DaySpan) -> DaySpan {
        match (self.dragging().map(|d| &d.grab), target) {
            (
                Some(TimelineGrab::Band {
                    target: held, edge, ..
                }),
                Some(t),
            ) if held == t => move_span(span, *edge, self.drag_delta()),
            _ => span,
        }
    }

    /// A selection of several moves together when one of it is held.
    fn moves_with(&self, held: &str, other: &str) -> bool {
        self.selected.len() > 1
            && self.selected.iter().any(|s| s == held)
            && self.selected.iter().any(|s| s == other)
    }

    /// A left press on a mark, a band or an edge (the track only), or a no-date task.
    pub fn press(&mut self, grab: TimelineGrab, at: (f32, f32), ctx: &Ctx) {
        self.swallow_click = false;
        if !ctx.can_edit {
            return;
        }
        self.drag = Some(TimelineDrag {
            grab,
            from: at,
            pointer: at,
            active: false,
        });
    }

    /// The pointer moved; `pressed` is whether the left button is still down.
    pub fn drag_move(&mut self, at: (f32, f32), pressed: bool) {
        if self.drag.is_none() {
            return;
        }
        if !pressed {
            // No button down any more: the release happened somewhere we never heard of.
            self.cancel_drag();
            return;
        }
        let Some(d) = self.drag.as_mut() else { return };
        d.pointer = at;
        if !d.active {
            let (dx, dy) = (at.0 - d.from.0, at.1 - d.from.1);
            if f64::from(dx.hypot(dy)) < DRAG_THRESHOLD_PX {
                return;
            }
            d.active = true;
        }
    }

    /// The release: the edit the drag made, read where the pointer is let go.
    pub fn drag_up(&mut self, at: (f32, f32), out: &mut Out) {
        let Some(mut d) = self.drag.take() else {
            return;
        };
        if !d.active {
            return;
        }
        // The release is the pointer that counts, resolved against the boxes as they are now.
        d.pointer = at;
        self.drag = Some(d.clone());
        let delta = self.drag_delta();
        let day_at = self.day_under(at.0);
        self.drag = None;
        self.swallow_click = true;
        let intent = match d.grab {
            TimelineGrab::Point { task_id, day } if delta != 0 => {
                if self.selected.len() > 1 && self.selected.contains(&task_id) {
                    Some(TimelineIntent::Shift {
                        task_ids: self.selected.clone(),
                        days: delta,
                    })
                } else {
                    Some(TimelineIntent::Move {
                        task_id,
                        from: key_of_day(day),
                        to: key_of_day(day + delta),
                    })
                }
            }
            TimelineGrab::Band { target, span, edge } => {
                let to = move_span(span, edge, delta);
                (to != span).then_some(TimelineIntent::Resize {
                    target,
                    edge,
                    from: span,
                    to,
                })
            }
            TimelineGrab::Undated { task_id } if self.on_track(at) => {
                day_at.map(|day| TimelineIntent::DropUndated {
                    task_id,
                    day: key_of_day(day),
                })
            }
            _ => None,
        };
        if let Some(intent) = intent {
            out.push(TasksIntent::Timeline(intent));
        }
    }

    /// Escape while dragging: nothing moves. True when there was a press or a drag.
    pub fn cancel_drag(&mut self) -> bool {
        match self.drag.take() {
            Some(d) => {
                self.swallow_click = d.active;
                true
            }
            None => false,
        }
    }

    /// A press on a mark that never became a drag (Rune sends it no drag phase): it opens.
    pub fn open_mark(&mut self, task_id: &str, out: &mut Out) {
        self.swallow_click = false;
        out.cursor(Some(task_id.to_string()));
    }

    /// A click on a mark: the task becomes the page's selected one, unless it ends a drag.
    pub fn click_mark(&mut self, task_id: &str, out: &mut Out) {
        if std::mem::take(&mut self.swallow_click) {
            return;
        }
        out.cursor(Some(task_id.to_string()));
    }

    /// The dependency lines between drawn marks (`mark_w`: a mark's width on the track).
    pub fn dependency_lines(&self, ctx: &Ctx, mark_w: f64) -> Vec<DependencyLine> {
        let mark = |id: &str| {
            self.items.iter().enumerate().find_map(|(i, it)| {
                let p = it.point.filter(|_| it.kind == TimelineItemKind::Task)?;
                (it.task_id.as_deref() == Some(id))
                    .then(|| (i, self.x_on_track(self.preview_day(id, p.day))))
            })
        };
        ctx.snapshot
            .relations
            .iter()
            .filter_map(|r| {
                let (from_row, a) = mark(&r.blocker_task_id)?;
                let (to_row, b) = mark(&r.blocked_task_id)?;
                Some(DependencyLine {
                    blocker: r.blocker_task_id.clone(),
                    blocked: r.blocked_task_id.clone(),
                    from_row,
                    from_x: a + mark_w / 2.0,
                    to_row,
                    to_x: b - mark_w / 2.0,
                })
            })
            .collect()
    }
}
