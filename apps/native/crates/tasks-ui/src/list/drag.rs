//! The List's drag (NT-32; `ui/dnd/task-dnd.tsx`, `task-list-view.tsx` :1542-1565; old
//! `list_drag.rs`) as pure data: a press, a 4 px threshold, the hover resolved by
//! `moduo_tasks_core::drops`, auto-scroll near the edges, the drop and Esc to cancel.
//!
//! The traps this file exists for:
//!   - **Resolve from the raw pointer and the rects measured now**: the drawing records each
//!     row's box (`record_rect`) while it lays them out, and the hover is resolved again on every
//!     move and at the drop, never from accumulated deltas (`.claude/rules/ui-drag.md`).
//!   - **The dragged row stays built while it scrolls away** (`drag_pinned`).
//!   - **Manual order only** for a reorder: a sorted list draws the sorted note and drops nothing.
//!   - **One collision order**: rail rows by the pointer first (the drawing passes the rail row
//!     under the pointer), then the list's own.

use moduo_contracts::model::Task;
use moduo_tasks_core::drops::{
    plan_list_drop, resolve_list_hover, write_from_plan, HoverInput, LineEdge, ListDropHover,
    ListPointerTarget, PlanInput, Point, RailDropAction, RailDropTarget, Rect, RowRect,
};
use moduo_tasks_core::order::drag_order_for;
use moduo_ui::rune::{self, El};

use super::{ListState, LIST_KEY};
use crate::host::TasksHost;
use crate::layout::Item;
use crate::ui::{Ctx, Out, TasksUi};

/// How far the pointer must travel before a press becomes a drag.
pub const THRESHOLD: f32 = 4.0;
/// How close to the list's top or bottom edge the pointer scrolls it, and by how much a step.
pub const EDGE: f32 = 32.0;
pub const STEP: f32 = 24.0;

/// A drag in progress.
#[derive(Clone, Debug, PartialEq)]
pub struct Drag {
    pub id: String,
    pub x: f32,
    pub y: f32,
    pub hover: Option<ListDropHover>,
    /// The scroll step the drawing applies once per new seq.
    pub scroll: (f32, u64),
    /// Over a rail row: what dropping there does (None: swallowed, as the Inbox's row).
    pub rail: Option<Option<RailDropAction>>,
}

/// What the hover draws on a row.
#[derive(Clone, Debug, PartialEq)]
pub enum DragMark {
    /// The insertion line at the row's top or bottom, indented for a subtask.
    Line { edge: LineEdge, indent: bool },
    /// A sorted list's note in the line's place ("Sorted by title").
    Sorted { edge: LineEdge, text: String },
    /// The dragged title, one step in, under the row it would nest into.
    Nest { title: String },
}

impl ListState {
    /// The drawing records a box while laying out: a row by its task id, a header as
    /// `h:<key>`, the list itself as `list`.
    pub fn record_rect(&mut self, key: &str, rect: Rect) {
        self.rects.insert(key.to_string(), rect);
    }

    /// The boxes recorded, by key.
    pub fn rect(&self, key: &str) -> Option<Rect> {
        self.rects.get(key).copied()
    }

    /// The drag in progress, if any.
    pub fn dragging(&self) -> Option<&Drag> {
        self.drag.as_ref()
    }

    fn contains(r: &Rect, x: f32, y: f32) -> bool {
        x >= r.left && x < r.left + r.width && y >= r.top && y < r.top + r.height
    }

    fn row_at(&self, x: f32, y: f32) -> Option<(String, Rect)> {
        self.items.iter().find_map(|i| {
            let id = i.task_id()?;
            let r = self.rects.get(id)?;
            Self::contains(r, x, y).then(|| (id.to_string(), *r))
        })
    }

    fn header_at(&self, x: f32, y: f32) -> Option<String> {
        self.items.iter().find_map(|i| match i {
            Item::Header { key, .. } => self
                .rects
                .get(&format!("h:{key}"))
                .filter(|r| Self::contains(r, x, y))
                .map(|_| key.clone()),
            _ => None,
        })
    }

    /// A row's group (its header's key, "all" with no grouping), depth and last shown child.
    pub(crate) fn row_place(&self, id: &str) -> (String, u8, Option<String>) {
        let mut group = "all".to_string();
        let mut found: Option<(String, u8)> = None;
        let mut last_child = None;
        for item in self.items.iter() {
            match item {
                Item::Header { key, .. } => {
                    if found.is_some() {
                        break;
                    }
                    group = key.clone();
                }
                Item::Task { facts, depth, .. } => {
                    if let Some((_, d)) = &found {
                        if *depth > *d {
                            last_child = Some(facts.id.clone());
                            continue;
                        }
                        break;
                    }
                    if facts.id == id {
                        found = Some((group.clone(), *depth));
                    }
                }
                _ => {}
            }
        }
        let (g, d) = found.unwrap_or((group, 0));
        (g, d, last_child)
    }

    fn kept_task(&self, id: &str) -> Option<Task> {
        self.kept.get(id).map(|k| k.task.clone())
    }

    fn resolve(&self, id: &str, x: f32, y: f32, ctx: &Ctx) -> Option<ListDropHover> {
        let active = self.kept_task(id)?;
        let over = if let Some((row, r)) = self.row_at(x, y) {
            let (group_key, depth, last) = self.row_place(&row);
            ListPointerTarget::Row {
                task: self.kept_task(&row)?,
                depth,
                group_key,
                rect: RowRect {
                    left: r.left,
                    top: r.top,
                    height: r.height,
                },
                last_child_id: last,
            }
        } else {
            ListPointerTarget::Group {
                group_key: self.header_at(x, y)?,
            }
        };
        let (active_group, active_depth, _) = self.row_place(id);
        let children = &self.children;
        let has_children = |t: &str| children.get(t).is_some_and(|c| !c.is_empty());
        let order = drag_order_for(&self.place, self.display().order);
        let accepts = |k: &str| self.accepts_into(k, &active, ctx);
        let nest_into = |_: &Task| true;
        resolve_list_hover(&HoverInput {
            active: &active,
            active_nested: active_depth > 0,
            active_group_key: &active_group,
            has_children: &has_children,
            pointer: Point { x, y },
            over: Some(&over),
            order,
            accepts: &accepts,
            can_nest_into: &nest_into,
        })
    }

    /// A left press on a row: a drag may start from it (with edit rights, no title being edited).
    pub fn press_row(&mut self, id: &str, x: f32, y: f32, ctx: &Ctx, out: &mut Out) {
        if !ctx.can_edit || self.editing.is_some() {
            return;
        }
        out.focus(LIST_KEY);
        self.press = Some((id.to_string(), x, y));
    }

    /// The pointer moved (`pressed`: the left button is still down; `rail`: the rail row under
    /// the pointer, if any). Answers whether anything the drawing shows changed.
    pub fn drag_move(
        &mut self,
        x: f32,
        y: f32,
        pressed: bool,
        rail: Option<RailDropTarget>,
        ctx: &Ctx,
    ) -> bool {
        if !pressed {
            let had = self.drag.take().is_some() | self.press.take().is_some();
            return had;
        }
        if self.drag.is_none() {
            let Some((id, fx, fy)) = self.press.clone() else {
                return false;
            };
            if (x - fx).hypot(y - fy) < THRESHOLD {
                return false;
            }
            self.drag = Some(Drag {
                id,
                x,
                y,
                hover: None,
                scroll: (0., 0),
                rail: None,
            });
        }
        let id = self.drag.as_ref().map(|d| d.id.clone()).unwrap_or_default();
        let rail = rail.map(|t| self.rail_action(&id, &t, ctx));
        let hover = if rail.is_some() {
            None
        } else {
            self.resolve(&id, x, y, ctx)
        };
        if let Some(d) = self.drag.as_mut() {
            d.x = x;
            d.y = y;
            d.hover = hover;
            d.rail = rail;
        }
        self.edge_step();
        true
    }

    /// One scroll step when the pointer is near the list's top or bottom edge. False away from it.
    fn edge_step(&mut self) -> bool {
        let Some(list) = self.rects.get(LIST_KEY).copied() else {
            return false;
        };
        let Some(d) = self.drag.as_mut() else {
            return false;
        };
        let step = if d.y > list.top + list.height - EDGE {
            STEP
        } else if d.y < list.top + EDGE {
            -STEP
        } else {
            return false;
        };
        d.scroll = (step, d.scroll.1 + 1);
        true
    }

    /// A frame while dragging (the drawing's ticker): near an edge, one more scroll step, and the
    /// hover resolved again since the rows moved under a still pointer. False: stop ticking.
    pub fn drag_tick(&mut self, ctx: &Ctx) -> bool {
        if self.drag.as_ref().is_some_and(|d| d.rail.is_some()) || !self.edge_step() {
            return false;
        }
        if let Some((id, x, y)) = self.drag.as_ref().map(|d| (d.id.clone(), d.x, d.y)) {
            let hover = self.resolve(&id, x, y, ctx);
            if let Some(d) = self.drag.as_mut() {
                d.hover = hover;
            }
        }
        true
    }

    /// The button came up: the drop, resolved again from the pointer and the rects now.
    pub fn drag_up(
        &mut self,
        x: f32,
        y: f32,
        rail: Option<RailDropTarget>,
        ctx: &Ctx,
        out: &mut Out,
    ) {
        self.press = None;
        let Some(drag) = self.drag.take() else {
            return;
        };
        if let Some(target) = rail {
            if let Some(action) = self.rail_action(&drag.id, &target, ctx) {
                out.push(crate::TasksIntent::RailDrop(action));
            }
            return;
        }
        let Some(hover) = self.resolve(&drag.id, x, y, ctx) else {
            return;
        };
        let Some(active) = self.kept_task(&drag.id) else {
            return;
        };
        let (group, ..) = self.row_place(&drag.id);
        let mut all: Vec<Task> = ctx.snapshot.tasks.as_ref().clone();
        all.sort_by(|a, b| a.position.cmp(&b.position));
        let groups = |_: &str| self.order();
        let plan = plan_list_drop(&PlanInput {
            hover: &hover,
            active: &active,
            active_group_key: &group,
            group_by: self.effective_group_by(),
            all_by_position: &all,
            group_tasks: &groups,
            statuses: &self.statuses,
        });
        if let Some(plan) = plan {
            self.emit_drop(write_from_plan(&plan), &active, &all, ctx, out);
        }
    }

    /// Esc while dragging: nothing moves. True when there was a drag.
    pub fn cancel_drag(&mut self) -> bool {
        self.press = None;
        self.drag.take().is_some()
    }

    /// What the hover draws, and on which row.
    pub fn drag_mark(&self) -> Option<(String, DragMark)> {
        let d = self.drag.as_ref()?;
        match d.hover.as_ref()? {
            ListDropHover::Reorder { line, depth, .. } => Some((
                line.id.clone(),
                DragMark::Line {
                    edge: line.edge,
                    indent: *depth > 0,
                },
            )),
            ListDropHover::Sorted { line } => Some((
                line.id.clone(),
                DragMark::Sorted {
                    edge: line.edge,
                    text: moduo_tasks_core::order::sorted_by_label(self.display().order)
                        .unwrap_or_default(),
                },
            )),
            ListDropHover::Nest { target_id } => Some((
                target_id.clone(),
                DragMark::Nest {
                    title: self.kept_task(&d.id).map(|t| t.title).unwrap_or_default(),
                },
            )),
            ListDropHover::Group { .. } => None,
        }
    }

    /// The dragged row's title, for the card beside the pointer.
    pub fn drag_title(&self) -> Option<String> {
        let d = self.drag.as_ref()?;
        self.kept_task(&d.id).map(|t| t.title)
    }

    /// The dragged row's index, kept built while it scrolls away.
    pub fn drag_pinned(&self) -> Option<usize> {
        let d = self.drag.as_ref()?;
        self.items
            .iter()
            .position(|i| i.task_id() == Some(d.id.as_str()))
    }
}

/// Draws the dragged row's card beside the pointer (`DragOverlaySurface`).
pub fn drag_overlay_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `list_drag.rs` `drag_overlay`, `drag_decor`).
    rune::text("drag")
}
