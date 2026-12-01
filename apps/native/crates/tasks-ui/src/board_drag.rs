//! The Board's drag (NT-39; `dnd/board-drop.ts`, `task-board-view.tsx` :740, :820, :1218, :1422): a card pressed
//! and moved past the threshold drags; at the drop the cell under the pointer (a column, or a
//! column's part of a lane) and the card under it decide, through `plan_board_drop`, what changes.
//! Apart from the Board host to keep it under 32 KB.
//!
//! The traps this file exists for:
//!   - **Resolve from the raw pointer and the rects measured now**, at the drop.
//!   - **A project task never goes into the Inbox column; project lanes never move a project; an
//!     area column takes nothing** — the planner's rules, never re-made here.
//!   - **A reorder only in manual order**: sorted, nothing moves.

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use moduo_contracts::model::{ProjectStatus, Task};
use moduo_tasks_core::drops::{
    plan_board_drop, BoardCellColumn, BoardCellLane, BoardCellRef, BoardDropContext,
    BoardDropDecision, BoardDropInput,
};
use moduo_tasks_core::order::drag_order_for;
use moduo_ui::gpui::{
    anchored, canvas, deferred, div, point, prelude::*, AnyElement, Bounds, Context, MouseButton,
    MouseMoveEvent, MouseUpEvent, Pixels, Point, Window,
};

use super::TaskBoard;

/// Bounds recorded while painting: cards (`card:<id>`) and cells (`cell:<id>`).
pub type BoardRects = Rc<RefCell<HashMap<String, Bounds<Pixels>>>>;

const THRESHOLD: f32 = 4.0;

impl TaskBoard {
    pub(super) fn measure(rects: &BoardRects, key: String) -> AnyElement {
        let rects = rects.clone();
        canvas(
            move |b, _, _| {
                rects.borrow_mut().insert(key.clone(), b);
            },
            |_, _, _, _| {},
        )
        .absolute()
        .inset_0()
        .size_full()
        .into_any_element()
    }

    pub(super) fn press_card(&mut self, id: String, at: Point<Pixels>) {
        if self.can_edit {
            self.press = Some((id, at));
        }
    }

    /// Every cell, with its column and lane, as the board shows it.
    fn cells(&self) -> Vec<BoardCellRef> {
        let column = |c: &moduo_tasks_core::board::BoardColumn| BoardCellColumn {
            id: c.id.clone(),
            label: c.label.clone(),
            target: c.target.clone(),
        };
        if self.lane_list.is_empty() {
            return self
                .columns
                .iter()
                .map(|c| BoardCellRef {
                    id: format!("colcell-{}", c.key),
                    column: column(c),
                    lane: None,
                    all: c.tasks.clone(),
                })
                .collect();
        }
        let mut out = Vec::new();
        for lane in &self.lane_list {
            let ids: Vec<&str> = lane.tasks.iter().map(|t| t.id.as_str()).collect();
            for c in &self.columns {
                out.push(BoardCellRef {
                    id: format!("lane-{}-col-{}", lane.key, c.key),
                    column: column(c),
                    lane: Some(BoardCellLane {
                        key: lane.key.clone(),
                        label: lane.label.clone(),
                        target: lane.target.clone(),
                    }),
                    all: c
                        .tasks
                        .iter()
                        .filter(|t| ids.contains(&t.id.as_str()))
                        .cloned()
                        .collect(),
                });
            }
        }
        out
    }

    pub(super) fn drag_move(&mut self, e: &MouseMoveEvent, _: &mut Window, cx: &mut Context<Self>) {
        if e.pressed_button != Some(MouseButton::Left) {
            if self.press.take().is_some() || self.dragging.take().is_some() {
                cx.notify();
            }
            return;
        }
        if self.dragging.is_none() {
            let Some((id, from)) = self.press.clone() else {
                return;
            };
            let d = e.position - from;
            if f32::from(d.x).hypot(f32::from(d.y)) < THRESHOLD {
                return;
            }
            self.dragging = Some(id);
            cx.notify();
        }
    }

    pub(super) fn drag_up(
        &mut self,
        e: &MouseUpEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.press = None;
        let Some(id) = self.dragging.take() else {
            return;
        };
        cx.notify();
        let cells = self.cells();
        let rects = self.rects.borrow().clone();
        let hit = |key: String| rects.get(&key).is_some_and(|b| b.contains(&e.position));
        let Some(dest) = cells.iter().find(|c| hit(format!("cell:{}", c.id))) else {
            return;
        };
        let Some(source) = cells.iter().find(|c| c.all.iter().any(|t| t.id == id)) else {
            return;
        };
        let Some(task) = source.all.iter().find(|t| t.id == id).cloned() else {
            return;
        };
        let over = dest
            .all
            .iter()
            .find(|t| t.id != id && hit(format!("card:{}", t.id)))
            .map(|t| t.id.clone());
        let s = &self.snapshot;
        let inbox = s
            .buckets
            .iter()
            .find(|b| b.is_system && b.owner_id == s.user_id)
            .or_else(|| s.buckets.iter().find(|b| b.is_system))
            .map(|b| b.id.clone());
        let statuses = s.statuses.clone();
        let statuses_for = move |bucket: &str| -> Vec<ProjectStatus> {
            let own: Vec<_> = statuses
                .iter()
                .filter(|x| x.project_id.as_deref() == Some(bucket))
                .cloned()
                .collect();
            if own.is_empty() {
                statuses
                    .iter()
                    .filter(|x| x.project_id.is_none())
                    .cloned()
                    .collect()
            } else {
                own
            }
        };
        let parent: Option<Task> = task
            .parent_id
            .as_deref()
            .and_then(|p| s.tasks.iter().find(|t| t.id == p).cloned());
        let me = Some(s.user_id.clone()).filter(|u| !u.is_empty());
        let ctx = BoardDropContext {
            inbox_id: inbox.as_deref(),
            statuses_for: &statuses_for,
            parent: parent.as_ref(),
            self_id: me.as_deref(),
        };
        // A drop within its own cell is a reorder: the planner reads the same cell as both ends.
        let dest = if dest.id == source.id { source } else { dest };
        let decision = plan_board_drop(&BoardDropInput {
            task: &task,
            source,
            dest,
            over_id: over.as_deref(),
            order: drag_order_for(&self.place, self.order),
            ctx: &ctx,
        });
        if let BoardDropDecision::Write { write, .. } = decision {
            if let Some(f) = self.on_drop.clone() {
                window.defer(cx, move |w, cx| f(write, w, cx));
            }
        }
    }

    /// While dragging: a layer over the whole window takes the pointer.
    pub(super) fn drag_capture(
        &self,
        window: &Window,
        cx: &mut Context<Self>,
    ) -> Option<AnyElement> {
        self.dragging.as_ref()?;
        let size = window.viewport_size();
        Some(
            deferred(
                anchored()
                    .position(point(Pixels::ZERO, Pixels::ZERO))
                    .child(
                        div()
                            .id("board-drag-capture")
                            .w(size.width)
                            .h(size.height)
                            .on_mouse_move(cx.listener(|b, e, w, cx| b.drag_move(e, w, cx)))
                            .on_mouse_up(
                                MouseButton::Left,
                                cx.listener(|b, e, w, cx| b.drag_up(e, w, cx)),
                            ),
                    ),
            )
            .into_any_element(),
        )
    }
}
