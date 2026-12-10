//! The Board's drag (NT-39; `dnd/board-drop.ts`, `task-board-view.tsx` :740, :820, :1218, :1422):
//! a card pressed and moved past the threshold drags; at the drop the cell under the pointer (a
//! column, or a column's part of a lane) and the card under it decide, through `plan_board_drop`,
//! what changes.
//!
//! The traps this file exists for:
//!   - **Resolve from the raw pointer and the boxes drawn now**, at the drop: the drawing records
//!     each card's (`card:<id>`) and cell's (`cell:<cell id>`) box with [`BoardState::record_rect`].
//!   - **A project task never goes into the Inbox column; project lanes never move a project; an
//!     area column takes nothing**: the planner's rules, never re-made here.
//!   - **A reorder only in manual order**: sorted, nothing moves.

use std::sync::Arc;

use moduo_contracts::model::{ProjectStatus, Task};
use moduo_tasks_core::drops::{
    plan_board_drop, BoardCellColumn, BoardCellLane, BoardCellRef, BoardDropContext,
    BoardDropDecision, BoardDropInput,
};
use moduo_tasks_core::order::drag_order_for;

use super::{parts, BoardState};
use crate::intent::TasksIntent;
use crate::ui::{Ctx, Out};

/// How far a press moves before it drags (logical px).
const THRESHOLD: f32 = 4.0; // design-literal: the drag threshold is a gesture distance, not a size

/// A box as drawn, in window coordinates (logical px).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Bounds {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

impl Bounds {
    pub fn new(x: f32, y: f32, w: f32, h: f32) -> Self {
        Self { x, y, w, h }
    }

    pub fn contains(&self, (px, py): (f32, f32)) -> bool {
        px >= self.x && px < self.x + self.w && py >= self.y && py < self.y + self.h
    }

    pub fn center(&self) -> (f32, f32) {
        (self.x + self.w / 2.0, self.y + self.h / 2.0)
    }
}

impl BoardState {
    /// The drawing records a card's (`card:<id>`) or a cell's (`cell:<cell id>`) box.
    pub fn record_rect(&mut self, key: impl Into<String>, b: Bounds) {
        self.rects.insert(key.into(), b);
    }

    /// A card pressed at `at`: a drag may start (with edit rights).
    pub fn press_card(&mut self, id: &str, at: (f32, f32), ctx: &Ctx) {
        if *ctx.can_edit {
            self.press = Some((id.to_string(), at));
        }
    }

    /// The pointer moved; `pressed` is whether the left button is still down.
    pub fn drag_move(&mut self, at: (f32, f32), pressed: bool) {
        if !pressed {
            self.press = None;
            self.dragging = None;
            return;
        }
        if self.dragging.is_none() {
            let Some((id, from)) = self.press.clone() else {
                return;
            };
            if (at.0 - from.0).hypot(at.1 - from.1) < THRESHOLD {
                return;
            }
            self.dragging = Some(id);
        }
    }

    /// Escape while dragging: nothing moves. True when there was a press or a drag.
    pub fn cancel_drag(&mut self) -> bool {
        let had = self.press.is_some() || self.dragging.is_some();
        self.press = None;
        self.dragging = None;
        had
    }

    /// The release: the cell and the card under the pointer, from the boxes drawn now.
    pub fn drag_up(&mut self, at: (f32, f32), ctx: &Ctx, out: &mut Out) {
        self.press = None;
        let Some(id) = self.dragging.take() else {
            return;
        };
        let hit = |key: String| self.rects.get(&key).is_some_and(|b| b.contains(at));
        let cells = self.cells();
        let Some(dest) = cells.iter().find(|c| hit(format!("cell:{}", c.id))) else {
            return;
        };
        let over = dest
            .all
            .iter()
            .find(|t| t.id != id && hit(format!("card:{}", t.id)))
            .map(|t| t.id.clone());
        let dest = dest.id.clone();
        self.drop_on(&id, &dest, over.as_deref(), ctx, out);
    }

    /// A card dropped into a cell (`colcell-<column>` or `lane-<lane>-col-<column>`), on the card
    /// `over` or at the cell's end: one write, one Undo.
    pub fn drop_on(&self, id: &str, cell: &str, over: Option<&str>, ctx: &Ctx, out: &mut Out) {
        let cells = self.cells();
        let Some(dest) = cells.iter().find(|c| c.id == cell) else {
            return;
        };
        let Some(source) = cells.iter().find(|c| c.all.iter().any(|t| t.id == id)) else {
            return;
        };
        let Some(task) = source.all.iter().find(|t| t.id == id).cloned() else {
            return;
        };
        let s = &ctx.snapshot;
        let inbox = parts::inbox_of(s);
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
        let parent: Option<Arc<Task>> = task
            .parent_id
            .as_deref()
            .and_then(|p| s.tasks.iter().find(|t| t.id == p).cloned());
        let bctx = BoardDropContext {
            inbox_id: inbox.as_deref(),
            statuses_for: &statuses_for,
            parent: parent.as_deref(),
            self_id: ctx.user(),
        };
        // A drop within its own cell is a reorder: the planner reads the same cell as both ends.
        let dest = if dest.id == source.id { source } else { dest };
        let decision = plan_board_drop(&BoardDropInput {
            task: &task,
            source,
            dest,
            over_id: over,
            order: drag_order_for(&self.place, self.order),
            ctx: &bctx,
        });
        if let BoardDropDecision::Write { write, .. } = decision {
            out.push(TasksIntent::Drop(write));
        }
    }

    /// Every cell, with its column and lane, as the board shows it.
    pub fn cells(&self) -> Vec<BoardCellRef> {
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
                    id: parts::lane_cell_id(lane, c),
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
}
