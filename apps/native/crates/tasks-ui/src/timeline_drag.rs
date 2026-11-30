//! The Timeline's editing by pointer (NT-47; `use-timeline-canvas.ts`, `timeline-drag-store.ts`,
//! `use-timeline-writes.tsx`, `timeline-deps-layer.tsx`, `use-timeline-drop.tsx`): a mark moves, a
//! band moves or resizes from an edge, a no-date task dropped on the track takes a day, and the
//! dependency lines are drawn between the marks. Each finished edit emits one [`TimelineIntent`]
//! (one write, one Undo).
//!
//! The traps this file exists for (`.claude/rules/ui-drag.md`):
//!   - **Days come from the raw pointer and the rects measured now**: the track's bounds and every
//!     mark's are recorded while painting, and the day is read again at the drop, never summed
//!     from deltas.
//!   - **Three exits**: release, Escape, and a move with no button down any more.
//!   - **The click after a drag is swallowed**, or the mark under the pointer opens.
//!   - **Lines follow their marks**: they are painted from the marks' bounds of the same frame,
//!     so a mark previewed mid-drag drags its lines along.

use moduo_tasks_core::timeline::drag::{move_span, SpanEdge, DRAG_THRESHOLD_PX};
use moduo_tasks_core::timeline::{day_at_x, key_of_day, Day, DaySpan};
use moduo_tokens::Token;
use moduo_ui::gpui::{
    anchored, bounds, canvas, deferred, div, fill, point, prelude::*, size, AnyElement, Context,
    MouseButton, MouseDownEvent, MouseMoveEvent, MouseUpEvent, Pixels, Point, Window,
};
use moduo_ui::theme;

use crate::timeline_view::{SpanTarget, TimelineIntent, TimelineView};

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

/// A press, and the drag it turns into past the threshold.
#[derive(Clone, Debug)]
pub struct TimelineDrag {
    pub grab: TimelineGrab,
    pub from: Point<Pixels>,
    pub pointer: Point<Pixels>,
    pub active: bool,
}

impl TimelineView {
    /// The drag in progress (past the threshold), if any.
    pub fn dragging(&self) -> Option<&TimelineDrag> {
        self.drag.as_ref().filter(|d| d.active)
    }

    /// Opens or closes the no-date panel.
    pub fn set_no_date_open(&mut self, open: bool, cx: &mut Context<Self>) {
        self.no_date_open = open;
        cx.notify();
    }

    /// Each dependency (blocker → blocked) whose two marks are drawn: from the blocker's right
    /// edge to the blocked one's left edge, in window coordinates, as painted in the last frame.
    pub fn dependency_lines(&self) -> Vec<(String, String, Point<Pixels>, Point<Pixels>)> {
        let rects = self.mark_rects.borrow();
        self.snapshot
            .relations
            .iter()
            .filter_map(|r| {
                let a = rects.get(&r.blocker_task_id)?;
                let b = rects.get(&r.blocked_task_id)?;
                Some((
                    r.blocker_task_id.clone(),
                    r.blocked_task_id.clone(),
                    point(a.right(), a.center().y),
                    point(b.left(), b.center().y),
                ))
            })
            .collect()
    }

    /// The day under a window x, from the track's bounds as painted now.
    pub(crate) fn day_under(&self, x: Pixels) -> Option<Day> {
        let track = self.track_rect.get()?;
        let on = f64::from(f32::from(x - track.origin.x)) + self.scroll_left;
        Some(day_at_x(self.range, self.day_width(), on))
    }

    fn on_track(&self, p: Point<Pixels>) -> bool {
        self.track_rect.get().is_some_and(|t| t.contains(&p))
    }

    /// Days the active drag has travelled (0 before the threshold).
    pub(crate) fn drag_delta(&self) -> Day {
        match self.dragging() {
            Some(d) => match (self.day_under(d.pointer.x), self.day_under(d.from.x)) {
                (Some(a), Some(b)) => a - b,
                _ => 0,
            },
            None => 0,
        }
    }

    /// Where a point is drawn now: its day, moved while it (or the selection it rides with) drags.
    pub(crate) fn preview_day(&self, task_id: &str, day: Day) -> Day {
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
    pub(crate) fn preview_span(&self, target: Option<&SpanTarget>, span: DaySpan) -> DaySpan {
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
    pub(crate) fn press(&mut self, grab: TimelineGrab, e: &MouseDownEvent, cx: &mut Context<Self>) {
        self.swallow_click = false;
        if e.button != MouseButton::Left || !self.can_edit {
            return;
        }
        cx.stop_propagation();
        self.drag = Some(TimelineDrag {
            grab,
            from: e.position,
            pointer: e.position,
            active: false,
        });
    }

    pub(crate) fn drag_move(&mut self, e: &MouseMoveEvent, cx: &mut Context<Self>) {
        let Some(d) = self.drag.as_mut() else { return };
        if e.pressed_button != Some(MouseButton::Left) {
            // No button down any more: the release happened somewhere we never heard of.
            self.cancel_drag(cx);
            return;
        }
        d.pointer = e.position;
        if !d.active {
            let t = e.position - d.from;
            if f64::from(f32::from(t.x).hypot(f32::from(t.y))) < DRAG_THRESHOLD_PX {
                return;
            }
            d.active = true;
        }
        cx.notify();
    }

    pub(crate) fn drag_up(
        &mut self,
        e: &MouseUpEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some(mut d) = self.drag.take() else {
            return;
        };
        if !d.active {
            return;
        }
        // The release is the pointer that counts, resolved against the rects as they are now.
        d.pointer = e.position;
        self.drag = Some(d.clone());
        let delta = self.drag_delta();
        let at = self.day_under(e.position.x);
        self.drag = None;
        self.swallow_click = true;
        cx.notify();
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
            TimelineGrab::Undated { task_id } if self.on_track(e.position) => {
                at.map(|day| TimelineIntent::DropUndated {
                    task_id,
                    day: key_of_day(day),
                })
            }
            _ => None,
        };
        if let Some(intent) = intent {
            self.emit(intent, window, cx);
        }
    }

    /// Escape while dragging: nothing moves. True when there was a press or a drag.
    pub(crate) fn cancel_drag(&mut self, cx: &mut Context<Self>) -> bool {
        match self.drag.take() {
            Some(d) => {
                self.swallow_click = d.active;
                cx.notify();
                true
            }
            None => false,
        }
    }

    /// A click on a mark: the task opens, unless it ends a drag.
    pub(crate) fn click_mark(
        &mut self,
        task_id: String,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if std::mem::take(&mut self.swallow_click) {
            return;
        }
        self.emit(TimelineIntent::Open(task_id), window, cx);
    }

    /// While dragging, a window-wide layer takes the pointer, so the drag outlives leaving the view.
    pub(crate) fn drag_capture(
        &self,
        window: &Window,
        cx: &mut Context<Self>,
    ) -> Option<AnyElement> {
        self.dragging()?;
        let size = window.viewport_size();
        Some(
            deferred(
                anchored()
                    .position(point(Pixels::ZERO, Pixels::ZERO))
                    .child(
                        div()
                            .id("timeline-drag-capture")
                            .w(size.width)
                            .h(size.height)
                            .on_mouse_move(cx.listener(|v, e, _, cx| v.drag_move(e, cx)))
                            .on_mouse_up(
                                MouseButton::Left,
                                cx.listener(|v, e, w, cx| v.drag_up(e, w, cx)),
                            ),
                    ),
            )
            .into_any_element(),
        )
    }

    /// Records the track's bounds while painting.
    pub(crate) fn track_measure(&self) -> AnyElement {
        let rect = self.track_rect.clone();
        canvas(move |b, _, _| rect.set(Some(b)), |_, _, _, _| {})
            .absolute()
            .inset_0()
            .size_full()
            .into_any_element()
    }

    /// The dependency lines, painted from the marks' bounds of this frame: right from the
    /// blocker, down or up to the blocked one's row, then right into it.
    pub(crate) fn deps_layer(&self, cx: &mut Context<Self>) -> AnyElement {
        let rects = self.mark_rects.clone();
        let pairs: Vec<(String, String)> = self
            .snapshot
            .relations
            .iter()
            .map(|r| (r.blocker_task_id.clone(), r.blocked_task_id.clone()))
            .collect();
        let color = theme::color(cx, Token::MutedForeground);
        let hair = theme::px(cx, Token::Hairline);
        canvas(
            |_, _, _| {},
            move |_, _, window, _| {
                let rects = rects.borrow();
                for (a, b) in &pairs {
                    let (Some(a), Some(b)) = (rects.get(a), rects.get(b)) else {
                        continue;
                    };
                    let (from, to) = (
                        point(a.right(), a.center().y),
                        point(b.left(), b.center().y),
                    );
                    let mid = from.x + (to.x - from.x) / 2.;
                    let (top, bottom) = (from.y.min(to.y), from.y.max(to.y));
                    let h = |x0: Pixels, x1: Pixels, y: Pixels| {
                        bounds(point(x0.min(x1), y), size((x1 - x0).abs() + hair, hair))
                    };
                    window.paint_quad(fill(h(from.x, mid, from.y), color));
                    window.paint_quad(fill(
                        bounds(point(mid, top), size(hair, bottom - top + hair)),
                        color,
                    ));
                    window.paint_quad(fill(h(mid, to.x, to.y), color));
                }
            },
        )
        .absolute()
        .inset_0()
        .size_full()
        .into_any_element()
    }
}
