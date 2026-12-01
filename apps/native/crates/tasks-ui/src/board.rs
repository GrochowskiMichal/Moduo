//! The Board (NT-38; `task-board-view.tsx` :220, `board-parts.tsx`, `task-card.tsx`): columns by status, section or
//! another field (`moduo_tasks_core::board`), optional lanes, and cards; the List's keys with ←→
//! moving between columns, ⌥⇧↑/↓ moving a card in its column and ⌥⇧←/→ to the next column that
//! takes it (its field changes).
//!
//! The traps this file exists for:
//!   - **Linear-quiet**: the whole card is the handle later (NT-39), so no separate grip now.
//!   - **Cards take facts and id callbacks**, never the store; one `VirtualStack` per column, virtual
//!     from 40 cards, so a column of 400 builds only what shows.
//!   - **The Board's folds are its own** (`board_fold_key`): reported to the owner, never the List's.
//!   - **⌥⇧←/→ are the Board's** (`BOARD_CONTEXT`), so they never collide with Upcoming's day moves.

use std::cell::Cell;
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_tasks_core::board::{
    build_board_columns, build_board_lanes, effective_lanes, move_in_grid, BoardAssignee,
    BoardBucket, BoardColumn, BoardContext, BoardLane, BoardSection, BoardTarget, GridDir,
};
use moduo_tasks_core::display::{BoardGroupBy, BoardLanes};
use moduo_tasks_core::drops::step_position;
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    div, prelude::*, AnyElement, App, Context, FocusHandle, MouseButton, SharedString, Window,
};
use moduo_ui::primitives::{ItemCard, VirtualStack};
use moduo_ui::space::sp;
use moduo_ui::theme;

#[path = "board_drag.rs"]
mod drag_impl;

use crate::keys::*;
use crate::list::{ListIntent, OnCursor, OnIntent};
use crate::words::Clock;

/// Where a drop or a key move is reported (the owner runs the drop command with its one Undo).
pub type OnBoardDrop = Rc<dyn Fn(BulkWrite, &mut Window, &mut App)>;
/// A fold the person chose: the column key and whether it is folded.
pub type OnBoardFold = Rc<dyn Fn(String, bool, &mut Window, &mut App)>;

/// Columns virtualize from this many cards.
const VIRTUAL_FROM: usize = 40;

pub struct TaskBoard {
    snapshot: Arc<Snapshot>,
    clock: Clock,
    place: String,
    group: BoardGroupBy,
    lanes: BoardLanes,
    columns: Vec<BoardColumn>,
    /// Each column's cards, shared with its stack so a frame copies no task (NT-58).
    column_cards: Vec<Rc<Vec<Task>>>,
    lane_list: Vec<BoardLane>,
    folds: HashMap<String, bool>,
    cursor: Option<String>,
    /// Bumped per cursor move: the column holding the cursor scrolls its card into view once per
    /// move, so a wheel scroll afterwards is never pulled back (NT-58).
    scroll_seq: u64,
    focus: Option<FocusHandle>,
    can_edit: bool,
    on_cursor: Option<OnCursor>,
    on_intent: Option<OnIntent>,
    on_drop: Option<OnBoardDrop>,
    on_fold: Option<OnBoardFold>,
    built: Rc<Cell<usize>>,
    /// The drag (NT-39): the press before it, the card dragged, the rects painted, the order.
    press: Option<(String, moduo_ui::gpui::Point<moduo_ui::gpui::Pixels>)>,
    dragging: Option<String>,
    rects: drag_impl::BoardRects,
    order: moduo_tasks_core::order::TaskOrder,
}

/// The write a drop into a column (or lane) makes for one task.
pub fn target_write(task_id: &str, target: &BoardTarget) -> Option<BulkWrite> {
    let mut w = BulkWrite {
        task_id: task_id.to_string(),
        ..BulkWrite::default()
    };
    match target {
        BoardTarget::Status { key, status_id, .. } => {
            w.status = Some(*key);
            w.status_id = status_id.clone();
        }
        BoardTarget::Priority { value } => w.priority = Some(*value),
        BoardTarget::Assignee { value } => w.assignee_id = Some(value.clone()),
        BoardTarget::Section { value } => w.section_id = Some(value.clone()),
        BoardTarget::Team { value } => w.team_id = Some(value.clone()),
        BoardTarget::Project { value } => w.bucket_id = Some(value.clone()),
        BoardTarget::Waiting { .. } => return None,
    }
    Some(w)
}

impl TaskBoard {
    pub fn new(snapshot: Arc<Snapshot>, clock: Clock) -> Self {
        let mut b = Self {
            snapshot,
            clock,
            place: "all".into(),
            group: BoardGroupBy::Status,
            lanes: BoardLanes::None,
            columns: Vec::new(),
            column_cards: Vec::new(),
            lane_list: Vec::new(),
            folds: HashMap::new(),
            cursor: None,
            scroll_seq: 0,
            focus: None,
            can_edit: true,
            on_cursor: None,
            on_intent: None,
            on_drop: None,
            on_fold: None,
            built: Rc::default(),
            press: None,
            dragging: None,
            rects: Rc::default(),
            order: moduo_tasks_core::order::TaskOrder::Manual,
        };
        b.rebuild();
        b
    }

    pub fn set_snapshot(&mut self, snapshot: Arc<Snapshot>, cx: &mut Context<Self>) {
        if !Arc::ptr_eq(&snapshot, &self.snapshot) {
            self.snapshot = snapshot;
            self.rebuild();
            cx.notify();
        }
    }

    pub fn set_place(&mut self, place: &str, cx: &mut Context<Self>) {
        self.place = place.into();
        self.rebuild();
        cx.notify();
    }

    /// The clock the view reads dates on.
    pub fn clock(&self) -> &Clock {
        &self.clock
    }

    pub fn set_clock(&mut self, clock: Clock) {
        self.clock = clock;
    }

    pub fn set_display(&mut self, group: BoardGroupBy, lanes: BoardLanes, cx: &mut Context<Self>) {
        self.group = group;
        self.lanes = lanes;
        self.rebuild();
        cx.notify();
    }

    /// The folds the owner keeps for this board (`board_fold_key`).
    pub fn set_folds(&mut self, folds: HashMap<String, bool>, cx: &mut Context<Self>) {
        self.folds = folds;
        cx.notify();
    }

    /// The place's order: a reorder by drag only in Manual.
    pub fn set_order(&mut self, order: moduo_tasks_core::order::TaskOrder, cx: &mut Context<Self>) {
        self.order = order;
        cx.notify();
    }

    pub fn set_can_edit(&mut self, can_edit: bool, cx: &mut Context<Self>) {
        self.can_edit = can_edit;
        cx.notify();
    }

    pub fn set_cursor(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        if id != self.cursor {
            self.cursor = id;
            self.scroll_seq += 1;
            cx.notify();
        }
    }

    pub fn on_cursor(&mut self, f: impl Fn(Option<String>, &mut Window, &mut App) + 'static) {
        self.on_cursor = Some(Rc::new(f));
    }

    pub fn on_intent(&mut self, f: impl Fn(ListIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    pub fn on_drop(&mut self, f: impl Fn(BulkWrite, &mut Window, &mut App) + 'static) {
        self.on_drop = Some(Rc::new(f));
    }

    pub fn on_fold(&mut self, f: impl Fn(String, bool, &mut Window, &mut App) + 'static) {
        self.on_fold = Some(Rc::new(f));
    }

    /// Cards built in the last frame.
    pub fn cards_built(&self) -> usize {
        self.built.get()
    }

    pub fn columns(&self) -> &[BoardColumn] {
        &self.columns
    }

    fn context(&self) -> BoardContext {
        let s = &self.snapshot;
        let me = s.user_id.clone();
        let mut assignees = vec![BoardAssignee::new(&me, "You", true)];
        for t in s.tasks.iter() {
            if let Some(a) = t.assignee_id.as_deref().filter(|a| !a.is_empty()) {
                if !assignees.iter().any(|x| x.user_id == a) {
                    assignees.push(BoardAssignee::new(a, a, true));
                }
            }
        }
        BoardContext {
            scope: self.place.clone(),
            group_by: self.group,
            inbox_id: s
                .buckets
                .iter()
                .find(|b| b.is_system && b.owner_id == me)
                .or_else(|| s.buckets.iter().find(|b| b.is_system))
                .map(|b| b.id.clone()),
            can_edit: self.can_edit,
            today: self.clock.now.date().to_string(),
            statuses: s.statuses.as_ref().clone(),
            buckets: s
                .buckets
                .iter()
                .map(|b| BoardBucket {
                    id: b.id.clone(),
                    is_system: b.is_system,
                    area_id: b.area_id.clone().flatten(),
                })
                .collect(),
            bucket_names: s
                .buckets
                .iter()
                .map(|b| (b.id.clone(), b.name.clone()))
                .collect(),
            sections: s
                .sections
                .iter()
                .map(|x| BoardSection::new(&x.id, &x.project_id, &x.name, x.position))
                .collect(),
            teams: s
                .teams
                .iter()
                .map(|t| (t.id.clone(), t.name.clone()))
                .collect(),
            assignees,
            areas: Vec::new(),
            status_filter: None,
            waiting: s.waiting.as_ref().clone(),
        }
    }

    fn rebuild(&mut self) {
        let mut tasks: Vec<Task> = crate::list::place_tasks(&self.snapshot, &self.place);
        tasks.sort_by(|a, b| a.position.cmp(&b.position));
        let ctx = self.context();
        self.columns = build_board_columns(&tasks, &ctx);
        self.column_cards = self
            .columns
            .iter()
            .map(|c| Rc::new(c.tasks.clone()))
            .collect();
        let lanes = effective_lanes(self.lanes, &self.place);
        self.lane_list = build_board_lanes(&tasks, lanes, &ctx);
    }

    fn folded(&self, c: &BoardColumn) -> bool {
        self.folds.get(&c.key).copied().unwrap_or(c.starts_folded)
    }

    fn focus_handle(&mut self, cx: &mut App) -> FocusHandle {
        self.focus.get_or_insert_with(|| cx.focus_handle()).clone()
    }

    fn report(&self, id: Option<String>, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_cursor.clone() {
            window.defer(cx, move |w, cx| f(id, w, cx));
        }
    }

    fn owns_key(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let mine = self.focus_handle(cx).is_focused(window);
        if !mine {
            cx.propagate();
        }
        mine
    }

    fn select(&mut self, id: String, window: &mut Window, cx: &mut Context<Self>) {
        self.focus_handle(cx).focus(window, cx);
        if Some(&id) != self.cursor.as_ref() {
            self.report(Some(id), window, cx);
        }
    }

    fn toggle_fold(&mut self, key: String, window: &mut Window, cx: &mut Context<Self>) {
        let Some(c) = self.columns.iter().find(|c| c.key == key) else {
            return;
        };
        let folded = !self.folded(c);
        self.folds.insert(key.clone(), folded);
        if let Some(f) = self.on_fold.clone() {
            window.defer(cx, move |w, cx| f(key, folded, w, cx));
        }
        cx.notify();
    }

    fn grid(&self) -> Vec<(String, Vec<String>)> {
        self.columns
            .iter()
            .map(|c| {
                let ids = if self.folded(c) {
                    Vec::new()
                } else {
                    c.tasks.iter().map(|t| t.id.clone()).collect()
                };
                (c.key.clone(), ids)
            })
            .collect()
    }

    fn go(&mut self, dir: GridDir, window: &mut Window, cx: &mut Context<Self>) {
        if !self.owns_key(window, cx) {
            return;
        }
        if let Some(next) = move_in_grid(&self.grid(), self.cursor.as_deref(), dir) {
            if Some(&next) != self.cursor.as_ref() {
                self.report(Some(next), window, cx);
            }
        }
    }

    fn intent(
        &mut self,
        make: fn(String) -> ListIntent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if !self.owns_key(window, cx) || !self.can_edit {
            return;
        }
        let (Some(id), Some(f)) = (self.cursor.clone(), self.on_intent.clone()) else {
            return;
        };
        let intent = make(id);
        window.defer(cx, move |w, cx| f(intent, w, cx));
    }

    fn column_of(&self, id: &str) -> Option<usize> {
        self.columns
            .iter()
            .position(|c| c.tasks.iter().any(|t| t.id == id))
    }

    fn drop_write(&self, write: BulkWrite, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_drop.clone() {
            window.defer(cx, move |w, cx| f(write, w, cx));
        }
    }

    /// ⌥⇧↑/↓: the card one place up or down among its column's cards.
    fn move_in_column(&mut self, step: i32, window: &mut Window, cx: &mut Context<Self>) {
        if !self.owns_key(window, cx) || !self.can_edit {
            return;
        }
        let Some(id) = self.cursor.clone() else {
            return;
        };
        let Some(col) = self.column_of(&id) else {
            return;
        };
        let siblings = self.columns[col].tasks.clone();
        let Some(task) = siblings.iter().find(|t| t.id == id).cloned() else {
            return;
        };
        let mut all: Vec<Task> = self.snapshot.tasks.as_ref().clone();
        all.sort_by(|a, b| a.position.cmp(&b.position));
        if let Some(position) = step_position(&all, &siblings, &task, step) {
            let write = BulkWrite {
                task_id: id,
                position: Some(position),
                ..BulkWrite::default()
            };
            self.drop_write(write, window, cx);
        }
    }

    /// ⌥⇧←/→: the card into the next column that takes it.
    fn move_to_column(&mut self, step: i32, window: &mut Window, cx: &mut Context<Self>) {
        if !self.owns_key(window, cx) || !self.can_edit {
            return;
        }
        let Some(id) = self.cursor.clone() else {
            return;
        };
        let Some(col) = self.column_of(&id) else {
            return;
        };
        let mut i = col as i64 + step as i64;
        while i >= 0 && (i as usize) < self.columns.len() {
            if let Some(w) = self.columns[i as usize]
                .target
                .as_ref()
                .and_then(|t| target_write(&id, t))
            {
                self.drop_write(w, window, cx);
                return;
            }
            i += step as i64;
        }
    }

    fn header(&self, c: &BoardColumn, cx: &mut Context<Self>) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let key = c.key.clone();
        let folded = self.folded(c);
        findable(
            div()
                .id(SharedString::from(format!("col-{}", c.key)))
                .aria_label(SharedString::from(c.label.clone())),
        )
        .flex()
        .items_center()
        .gap(sp(2.))
        .px(sp(2.))
        .py(sp(1.))
        .child(
            findable(
                div()
                    .id(SharedString::from(format!("col-{}-toggle", c.key)))
                    .aria_label(SharedString::from(if folded {
                        "Expand"
                    } else {
                        "Collapse"
                    })),
            )
            .cursor_pointer()
            .text_color(muted)
            .child(if folded { "▸" } else { "▾" })
            .on_click(cx.listener(move |b, _, w, cx| b.toggle_fold(key.clone(), w, cx))),
        )
        .child(div().flex_1().text_color(fg).child(c.label.clone()))
        .child(
            findable(
                div()
                    .id(SharedString::from(format!("col-{}-count", c.key)))
                    .aria_label(SharedString::from(c.tasks.len().to_string())),
            )
            .text_color(muted)
            .child(c.tasks.len().to_string()),
        )
        .into_any_element()
    }

    fn cards(&self, id: String, tasks: Rc<Vec<Task>>, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity().downgrade();
        let cursor = self.cursor.clone();
        let scroll = cursor
            .clone()
            .map(|c| (SharedString::from(c), self.scroll_seq));
        let built = self.built.clone();
        let rects = self.rects.clone();
        let n = tasks.len();
        let keys = tasks.clone();
        VirtualStack::new(
            SharedString::from(format!("{id}-stack")),
            n,
            move |i, _, _, _| {
                let t = &tasks[i];
                built.set(built.get() + 1);
                let (tid, me) = (t.id.clone(), me.clone());
                let title = if t.title.is_empty() {
                    "Untitled".to_string()
                } else {
                    t.title.clone()
                };
                div()
                    .pb(sp(1.))
                    .relative()
                    .on_mouse_down(MouseButton::Left, move |e, w, cx| {
                        let id = tid.clone();
                        let at = e.position;
                        me.update(cx, |b, cx| {
                            b.press_card(id.clone(), at);
                            b.select(id, w, cx)
                        })
                        .ok();
                    })
                    .child(TaskBoard::measure(&rects, format!("card:{}", t.id)))
                    .child(
                        ItemCard::new(SharedString::from(format!("card-{}", t.id)), title)
                            .selected(cursor.as_deref() == Some(t.id.as_str()))
                            .done(t.category().is_closed()),
                    )
                    .into_any_element()
            },
        )
        .key(move |i| SharedString::from(keys[i].id.clone()))
        .estimate(|_| sp(16.))
        .virtualize_from(VIRTUAL_FROM)
        .scroll_to(scroll)
        .into_any_element()
    }

    fn column(
        &self,
        c: &BoardColumn,
        tasks: Rc<Vec<Task>>,
        stack: String,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let folded = self.folded(c);
        let cell = stack.clone();
        findable(
            div()
                .id(SharedString::from(cell.clone()))
                .aria_label(SharedString::from(c.label.clone())),
        )
        .relative()
        .child(Self::measure(&self.rects, format!("cell:{cell}")))
        .w(sp(72.))
        .h_full()
        .flex()
        .flex_col()
        .flex_none()
        .child(self.header(c, cx))
        .children((!folded).then(|| {
            div()
                .flex_1()
                .min_h_0()
                .px(sp(1.))
                .child(self.cards(stack, tasks, cx))
        }))
        .into_any_element()
    }
}

impl Render for TaskBoard {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.built.set(0);
        let focus = self.focus_handle(cx);
        let fg = theme::color(cx, Token::Foreground);
        let body: AnyElement =
            if self.lane_list.is_empty() {
                div()
                    .size_full()
                    .flex()
                    .gap(sp(2.))
                    .children(
                        self.columns
                            .iter()
                            .zip(&self.column_cards)
                            .map(|(c, cards)| {
                                let stack = format!("colcell-{}", c.key);
                                self.column(c, cards.clone(), stack, cx)
                            }),
                    )
                    .into_any_element()
            } else {
                let (columns, lanes) = (self.columns.clone(), self.lane_list.clone());
                div()
                    .size_full()
                    .flex()
                    .flex_col()
                    .gap(sp(3.))
                    .children(lanes.iter().map(|lane| {
                        let ids: Vec<&str> = lane.tasks.iter().map(|t| t.id.as_str()).collect();
                        div()
                            .flex()
                            .flex_col()
                            .child(
                                findable(
                                    div()
                                        .id(SharedString::from(format!("lane-{}", lane.key)))
                                        .aria_label(SharedString::from(lane.label.clone())),
                                )
                                .px(sp(2.))
                                .text_color(fg)
                                .child(lane.label.clone()),
                            )
                            .child(div().flex().gap(sp(2.)).h(sp(80.)).children(
                                columns.iter().map(|c| {
                                    let tasks: Vec<Task> = c
                                        .tasks
                                        .iter()
                                        .filter(|t| ids.contains(&t.id.as_str()))
                                        .cloned()
                                        .collect();
                                    let stack = format!("lane-{}-col-{}", lane.key, c.key);
                                    self.column(c, Rc::new(tasks), stack, cx)
                                }),
                            ))
                    }))
                    .into_any_element()
            };
        let capture = self.drag_capture(window, cx);
        div()
            .size_full()
            .key_context(KEY_CONTEXT)
            .on_mouse_move(cx.listener(|b, e, w, cx| b.drag_move(e, w, cx)))
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|b, e, w, cx| b.drag_up(e, w, cx)),
            )
            .children(capture)
            .child(
                div()
                    .id("task-board")
                    .key_context(BOARD_CONTEXT)
                    .track_focus(&focus)
                    .size_full()
                    .on_action(cx.listener(|b, _: &CursorNext, w, cx| b.go(GridDir::Down, w, cx)))
                    .on_action(cx.listener(|b, _: &CursorPrev, w, cx| b.go(GridDir::Up, w, cx)))
                    .on_action(cx.listener(|b, _: &ExpandRow, w, cx| b.go(GridDir::Right, w, cx)))
                    .on_action(cx.listener(|b, _: &CollapseRow, w, cx| b.go(GridDir::Left, w, cx)))
                    .on_action(cx.listener(|b, _: &ToggleDone, w, cx| {
                        b.intent(ListIntent::ToggleDone, w, cx)
                    }))
                    .on_action(
                        cx.listener(|b, _: &DeleteTask, w, cx| b.intent(ListIntent::Delete, w, cx)),
                    )
                    .on_action(cx.listener(|b, _: &MoveUp, w, cx| b.move_in_column(-1, w, cx)))
                    .on_action(cx.listener(|b, _: &MoveDown, w, cx| b.move_in_column(1, w, cx)))
                    .on_action(cx.listener(|b, _: &MoveLeft, w, cx| b.move_to_column(-1, w, cx)))
                    .on_action(cx.listener(|b, _: &MoveRight, w, cx| b.move_to_column(1, w, cx)))
                    .child(body),
            )
    }
}
