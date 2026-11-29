//! The List's drag (NT-32; `ui/dnd/task-dnd.tsx`, `task-list-view.tsx` :1542-1565): press, a 4 px threshold,
//! the overlay beside the cursor, the hover resolved by `moduo_tasks_core::drops`, auto-scroll near the
//! edges, the drop and Esc to cancel. Apart from the List host to keep it under 32 KB.
//!
//! The traps this file exists for:
//!   - **Resolve from the raw pointer and the rects measured now**: rows record their bounds while
//!     they are painted, and the hover is resolved again on every move and at the drop, never from
//!     accumulated deltas (`.claude/rules/ui-drag.md`).
//!   - **The dragged row stays built while it scrolls away** (`VirtualStack::pinned`).
//!   - **Manual order only** for a reorder: a sorted list draws the sorted note and drops nothing.

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;
use std::time::Duration;

use moduo_contracts::model::Task;
use moduo_tasks_core::drops::{
    plan_list_drop, resolve_list_hover, write_from_plan, HoverInput, ListDropHover,
    ListPointerTarget, PlanInput, Point, RowRect, NEST_INDENT_PX,
};
use moduo_tasks_core::order::drag_order_for;
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_ui::gpui::{
    canvas, div, prelude::*, px, AnyElement, App, Bounds, Context, MouseButton, MouseDownEvent,
    MouseMoveEvent, MouseUpEvent, Pixels, SharedString, Window,
};
use moduo_ui::primitives::{
    DragOverlaySurface, InsertionEdge, InsertionLine, NestPreview, SortedNote,
};

use super::TaskList;
use crate::layout::Item;

/// How far the pointer must travel before a press becomes a drag.
const THRESHOLD: f32 = 4.0;
/// How close to the list's top or bottom edge the pointer scrolls it, and by how much a step.
const EDGE: f32 = 32.0;
const STEP: f32 = 24.0;

/// Where a drop is reported (the owner runs the drop command with its one Undo).
pub type OnDrop = Rc<dyn Fn(BulkWrite, &mut Window, &mut App)>;

/// Bounds recorded while painting: each row's and the list's own.
pub type Rects = Rc<RefCell<HashMap<SharedString, Bounds<Pixels>>>>;

/// A drag in progress.
#[derive(Clone, Debug)]
pub struct Drag {
    pub id: String,
    pub pointer: moduo_ui::gpui::Point<Pixels>,
    pub hover: Option<ListDropHover>,
    /// The scroll request the stack applies once per new seq.
    pub scroll: (Pixels, u64),
    pub ticking: bool,
    /// Over a rail row: what dropping there does (None: the Inbox, which swallows it).
    pub rail: Option<Option<moduo_tasks_core::drops::RailDropAction>>,
}

const LIST_KEY: &str = "list";

impl TaskList {
    pub fn on_drop(&mut self, f: impl Fn(BulkWrite, &mut Window, &mut App) + 'static) {
        self.on_drop = Some(Rc::new(f));
    }

    /// The drag in progress, if any.
    pub fn dragging(&self) -> Option<&Drag> {
        self.drag.as_ref()
    }

    /// A painter recording a box's bounds under `key`.
    pub(super) fn measure(rects: &Rects, key: SharedString) -> AnyElement {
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

    fn row_at(&self, p: moduo_ui::gpui::Point<Pixels>) -> Option<(String, Bounds<Pixels>)> {
        let rects = self.rects.borrow();
        self.items.iter().find_map(|i| {
            let id = i.task_id()?;
            let b = rects.get(id)?;
            b.contains(&p).then(|| (id.to_string(), *b))
        })
    }

    fn header_at(&self, p: moduo_ui::gpui::Point<Pixels>) -> Option<String> {
        let rects = self.rects.borrow();
        self.items.iter().find_map(|i| match i {
            Item::Header { key, .. } => rects
                .get(&SharedString::from(format!("h:{key}")))
                .filter(|b| b.contains(&p))
                .map(|_| key.to_string()),
            _ => None,
        })
    }

    /// A row's group (its header's key, "all" with no grouping), depth and last shown child.
    fn row_place(&self, id: &str) -> (String, u8, Option<String>) {
        let mut group = "all".to_string();
        let mut found: Option<(String, u8)> = None;
        let mut last_child = None;
        for item in self.items.iter() {
            match item {
                Item::Header { key, .. } => {
                    if found.is_some() {
                        break;
                    }
                    group = key.to_string();
                }
                Item::Task { facts, depth, .. } => {
                    if let Some((_, d)) = &found {
                        if *depth > *d {
                            last_child = Some(facts.id.to_string());
                            continue;
                        }
                        break;
                    }
                    if facts.id.as_ref() == id {
                        found = Some((group.clone(), *depth));
                    }
                }
                _ => {}
            }
        }
        let (g, d) = found.unwrap_or((group, 0));
        (g, d, last_child)
    }

    fn task_of(&self, id: &str) -> Option<Task> {
        self.kept.get(id).map(|k| k.task.clone())
    }

    fn resolve(&self, id: &str, p: moduo_ui::gpui::Point<Pixels>) -> Option<ListDropHover> {
        let active = self.task_of(id)?;
        let over = if let Some((row, b)) = self.row_at(p) {
            let (group_key, depth, last) = self.row_place(&row);
            ListPointerTarget::Row {
                task: self.task_of(&row)?,
                depth,
                group_key,
                rect: RowRect {
                    left: f32::from(b.origin.x),
                    top: f32::from(b.origin.y),
                    height: f32::from(b.size.height),
                },
                last_child_id: last,
            }
        } else {
            ListPointerTarget::Group {
                group_key: self.header_at(p)?,
            }
        };
        let (active_group, active_depth, _) = self.row_place(id);
        let children = &self.children;
        let has_children = |t: &str| children.get(t).is_some_and(|c| !c.is_empty());
        let order = drag_order_for(&self.place, self.display().order);
        let accepts = |k: &str| self.accepts_into(k, &active);
        let nest_into = |_: &Task| true;
        resolve_list_hover(&HoverInput {
            active: &active,
            active_nested: active_depth > 0,
            active_group_key: &active_group,
            has_children: &has_children,
            pointer: Point {
                x: f32::from(p.x),
                y: f32::from(p.y),
            },
            over: Some(&over),
            order,
            accepts: &accepts,
            can_nest_into: &nest_into,
        })
    }

    /// A left press on a row (its own hitbox, so a surface drawn over it keeps the press).
    pub(super) fn press_row(
        &mut self,
        id: String,
        e: &MouseDownEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if e.button != MouseButton::Left || !self.can_edit || self.editing.is_some() {
            return;
        }
        self.focus_handle(cx).focus(window, cx);
        self.press = Some((id, e.position));
    }

    pub(super) fn drag_move(
        &mut self,
        e: &MouseMoveEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if e.pressed_button != Some(MouseButton::Left) {
            if self.drag.take().is_some() || self.press.take().is_some() {
                cx.notify();
            }
            return;
        }
        if self.drag.is_none() {
            let Some((id, from)) = self.press.clone() else {
                return;
            };
            let d = e.position - from;
            if f32::from(d.x).hypot(f32::from(d.y)) < THRESHOLD {
                return;
            }
            self.drag = Some(Drag {
                id,
                pointer: e.position,
                hover: None,
                scroll: (Pixels::ZERO, 0),
                ticking: false,
                rail: None,
            });
        }
        let id = self.drag.as_ref().map(|d| d.id.clone()).unwrap_or_default();
        // One collision order: rail rows by the pointer first, then the list's own.
        let rail = self.rail_at(&id, e.position, cx);
        let hover = if rail.is_some() {
            None
        } else {
            self.resolve(&id, e.position)
        };
        if let Some(d) = self.drag.as_mut() {
            d.pointer = e.position;
            d.hover = hover;
            d.rail = rail;
        }
        self.edge_scroll(window, cx);
        cx.notify();
    }

    /// One scroll step when the pointer is near the list's top or bottom edge. False away from it.
    fn edge_step(&mut self) -> bool {
        let Some(list) = self.rects.borrow().get(LIST_KEY).copied() else {
            return false;
        };
        let Some(d) = self.drag.as_mut() else {
            return false;
        };
        let y = f32::from(d.pointer.y);
        let (top, bottom) = (
            f32::from(list.origin.y),
            f32::from(list.origin.y + list.size.height),
        );
        let step = if y > bottom - EDGE {
            STEP
        } else if y < top + EDGE {
            -STEP
        } else {
            return false;
        };
        d.scroll = (px(step), d.scroll.1 + 1);
        true
    }

    /// Near an edge: a step now, and one per frame while the pointer stays (one ticker at a time).
    fn edge_scroll(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.edge_step() {
            return;
        }
        let Some(d) = self.drag.as_mut() else { return };
        if d.ticking {
            return;
        }
        d.ticking = true;
        cx.spawn_in(window, async move |this, cx| loop {
            cx.background_executor()
                .timer(Duration::from_millis(16))
                .await;
            let go = this
                .update_in(cx, |l, _, cx| {
                    let Some(pointer) = l.drag.as_ref().map(|d| d.pointer) else {
                        return false;
                    };
                    if !l.edge_step() {
                        if let Some(d) = l.drag.as_mut() {
                            d.ticking = false;
                        }
                        return false;
                    }
                    // The rows moved under a still pointer: resolve again.
                    if let Some(id) = l.drag.as_ref().map(|d| d.id.clone()) {
                        let hover = l.resolve(&id, pointer);
                        if let Some(d) = l.drag.as_mut() {
                            d.hover = hover;
                        }
                    }
                    cx.notify();
                    true
                })
                .unwrap_or(false);
            if !go {
                break;
            }
        })
        .detach();
    }

    pub(super) fn drag_up(
        &mut self,
        e: &MouseUpEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.press = None;
        let Some(drag) = self.drag.take() else {
            return;
        };
        cx.notify();
        if let Some(rail) = self.rail_at(&drag.id, e.position, cx) {
            if let (Some(act), Some(f)) = (rail, self.on_rail_drop.clone()) {
                window.defer(cx, move |w, cx| f(act, w, cx));
            }
            return;
        }
        // Resolved again at the drop, from the pointer and the rects as they are now.
        let Some(hover) = self.resolve(&drag.id, e.position) else {
            return;
        };
        let Some(active) = self.task_of(&drag.id) else {
            return;
        };
        let (group, ..) = self.row_place(&drag.id);
        let mut all: Vec<Task> = self.snapshot.tasks.as_ref().clone();
        all.sort_by(|a, b| a.position.cmp(&b.position));
        let groups = |_: &str| self.order();
        let statuses = self.statuses.clone();
        let plan = plan_list_drop(&PlanInput {
            hover: &hover,
            active: &active,
            active_group_key: &group,
            group_by: self.effective_group_by(),
            all_by_position: &all,
            group_tasks: &groups,
            statuses: &statuses,
        });
        if let Some(plan) = plan {
            self.emit_drop(write_from_plan(&plan), &active, &all, window, cx);
        }
    }

    /// Esc while dragging: nothing moves. True when there was a drag.
    pub(super) fn cancel_drag(&mut self, cx: &mut Context<Self>) -> bool {
        self.press = None;
        if self.drag.take().is_some() {
            cx.notify();
            return true;
        }
        false
    }

    /// What the hover draws on a row: the line, the sorted note or the nest preview.
    pub(super) fn drag_decor(&self) -> HashMap<String, AnyElement> {
        let mut out = HashMap::new();
        let Some(d) = &self.drag else { return out };
        let edge = |e: moduo_tasks_core::drops::LineEdge| match e {
            moduo_tasks_core::drops::LineEdge::Top => InsertionEdge::Top,
            moduo_tasks_core::drops::LineEdge::Bottom => InsertionEdge::Bottom,
        };
        match &d.hover {
            Some(ListDropHover::Reorder { line, depth, .. }) => {
                let indent = if *depth > 0 {
                    px(NEST_INDENT_PX)
                } else {
                    Pixels::ZERO
                };
                out.insert(
                    line.id.clone(),
                    InsertionLine::new("drag-line", edge(line.edge), indent).into_any_element(),
                );
            }
            Some(ListDropHover::Sorted { line }) => {
                let text = moduo_tasks_core::order::sorted_by_label(self.display().order)
                    .unwrap_or_default();
                out.insert(
                    line.id.clone(),
                    SortedNote::new("drag-sorted-note", edge(line.edge), text).into_any_element(),
                );
            }
            Some(ListDropHover::Nest { target_id }) => {
                let title = self.task_of(&d.id).map(|t| t.title).unwrap_or_default();
                out.insert(
                    target_id.clone(),
                    NestPreview::new("drag-nest", px(NEST_INDENT_PX), title).into_any_element(),
                );
            }
            _ => {}
        }
        out
    }

    /// The dragged row's card beside the cursor.
    pub(super) fn drag_overlay(&self) -> Option<AnyElement> {
        let d = self.drag.as_ref()?;
        let list = self.rects.borrow().get(LIST_KEY).copied()?;
        let title = self.task_of(&d.id).map(|t| t.title).unwrap_or_default();
        let at = d.pointer - list.origin;
        Some(
            div()
                .absolute()
                .left(at.x + moduo_ui::space::sp(3.))
                .top(at.y + moduo_ui::space::sp(3.))
                .child(DragOverlaySurface::new("drag-overlay", 1).child(title))
                .into_any_element(),
        )
    }

    /// The dragged row's index, kept built while it scrolls away.
    pub(super) fn drag_pinned(&self) -> Vec<usize> {
        let Some(d) = &self.drag else {
            return Vec::new();
        };
        self.items
            .iter()
            .position(|i| i.task_id() == Some(d.id.as_str()))
            .into_iter()
            .collect()
    }

    pub(super) fn list_measure(&self) -> AnyElement {
        Self::measure(&self.rects, LIST_KEY.into())
    }
}
