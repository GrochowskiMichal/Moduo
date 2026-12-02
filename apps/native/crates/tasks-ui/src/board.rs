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
use std::collections::{HashMap, HashSet};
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
use moduo_ui::primitives::{GroupHeader, VirtualStack};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

#[path = "board_drag.rs"]
mod drag_impl;
#[path = "board_parts.rs"]
mod parts;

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
    /// The workspace's people (id → name): the cards' avatars (NV-13).
    people: HashMap<String, String>,
    selectors: moduo_tasks_core::derived::TasksSelectors,
    /// Each card's facts, kept per task while its task and inputs hold.
    facts: Rc<HashMap<String, Rc<crate::facts::RowFacts>>>,
    kept: HashMap<String, (Task, crate::facts::FactsInput, Rc<crate::facts::RowFacts>)>,
    /// A column's "+" opens the capture.
    on_add: Option<OnBoardAdd>,
    /// Lane cells showing every card ("+ n more" pressed).
    more: HashSet<String>,
}

/// A column's "+": the owner opens the capture.
pub type OnBoardAdd = Rc<dyn Fn(&mut Window, &mut App)>;

/// With lanes, a cell shows this many cards, then "+ n more" (research §3).
const LANE_CELL_CARDS: usize = 20;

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
            people: HashMap::new(),
            selectors: Default::default(),
            facts: Rc::default(),
            kept: HashMap::new(),
            on_add: None,
            more: HashSet::new(),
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

    /// The workspace's people: user id and display name (`listMembers`).
    pub fn set_people(&mut self, people: Vec<(String, String)>, cx: &mut Context<Self>) {
        let next: HashMap<String, String> = people.into_iter().collect();
        if next != self.people {
            self.people = next;
            self.rebuild();
            cx.notify();
        }
    }

    pub fn on_add(&mut self, f: impl Fn(&mut Window, &mut App) + 'static) {
        self.on_add = Some(Rc::new(f));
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
        self.build_facts(&tasks);
    }

    fn toggle_lane(&mut self, key: String, window: &mut Window, cx: &mut Context<Self>) {
        let folded = !self.folds.get(&key).copied().unwrap_or(false);
        self.folds.insert(key.clone(), folded);
        if let Some(f) = self.on_fold.clone() {
            window.defer(cx, move |w, cx| f(key, folded, w, cx));
        }
        cx.notify();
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

    fn cards(&self, id: String, tasks: Rc<Vec<Task>>, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity().downgrade();
        let scroll = self
            .cursor
            .clone()
            .map(|c| (SharedString::from(c), self.scroll_seq));
        let built = self.built.clone();
        let rects = self.rects.clone();
        let n = tasks.len();
        let keys = tasks.clone();
        let ctx = self.card_ctx();
        VirtualStack::new(
            SharedString::from(format!("{id}-stack")),
            n,
            move |i, _, window, cx| {
                let t = &tasks[i];
                built.set(built.get() + 1);
                let below = if i + 1 < n {
                    sp(1.5)
                } else {
                    moduo_ui::gpui::Pixels::ZERO
                };
                Self::card_slot(t, &ctx, &me, &rects, below, cx)
                    .mb(below + parts::drift_fix(i, window.scale_factor(), cx))
                    .into_any_element()
            },
        )
        .key(move |i| SharedString::from(keys[i].id.clone()))
        .estimate(|_| sp(16.))
        .virtualize_from(VIRTUAL_FROM)
        .scroll_to(scroll)
        .into_any_element()
    }

    /// One card with its press and its measured box (the card and the `below` gap under it).
    fn card_slot(
        t: &Task,
        ctx: &parts::CardCtx,
        me: &moduo_ui::gpui::WeakEntity<Self>,
        rects: &drag_impl::BoardRects,
        below: moduo_ui::gpui::Pixels,
        cx: &App,
    ) -> moduo_ui::primitives::ItemCard {
        let (tid, me) = (t.id.clone(), me.clone());
        let (rects, key) = (rects.clone(), format!("card:{}", t.id));
        parts::card_el(t, ctx, cx)
            .on_bounds(move |b, _, _| {
                let mut slot = b;
                slot.size.height += below;
                rects.borrow_mut().insert(key.clone(), slot);
            })
            .on_press(move |e, w, cx| {
                let id = tid.clone();
                let at = e.position;
                me.update(cx, |b, cx| {
                    b.press_card(id.clone(), at);
                    b.select(id, w, cx)
                })
                .ok();
            })
    }

    /// One column without lanes (`BoardColumnView`): its header, then its own scroller.
    fn column(
        &self,
        c: &BoardColumn,
        tasks: Rc<Vec<Task>>,
        stack: String,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        if self.folded(c) {
            return self.folded_column(c, cx);
        }
        let empty = tasks.is_empty();
        findable(
            div()
                .id(SharedString::from(stack.clone()))
                .aria_label(SharedString::from(c.label.clone())),
        )
        .relative()
        .child(Self::measure(&self.rects, format!("cell:{stack}")))
        .w(theme::px(cx, Token::BoardColW))
        .h_full()
        .flex()
        .flex_col()
        .flex_none()
        .child(div().mb(sp(1.5)).px(sp(1.)).child(self.header(c, cx)))
        .child(
            div()
                .flex_1()
                .min_h_0()
                .p(sp(1.))
                .rounded(theme::px(cx, Token::RadiusMd))
                .child(if empty {
                    self.empty_cell(c)
                } else {
                    self.cards(stack, tasks, cx)
                }),
        )
        .into_any_element()
    }

    /// The board with lanes (`LaneBoard`): the column headers on top, then each lane's header
    /// and its row of cells; a cell shows 20 cards, then "+ n more".
    fn lane_board(&self, scale: f32, cx: &mut Context<Self>) -> AnyElement {
        let col_w = theme::px(cx, Token::BoardColW);
        let columns = self.columns.clone();
        let heads = columns.iter().map(|c| {
            if self.folded(c) {
                self.folded_column(c, cx)
            } else {
                div()
                    .flex_none()
                    .w(col_w)
                    .px(sp(1.))
                    .child(self.header(c, cx))
                    .into_any_element()
            }
        });
        let heads: Vec<AnyElement> = heads.collect();
        let by = format!("{:?}", self.lanes).to_lowercase();
        let ctx = self.card_ctx();
        let me = cx.entity().downgrade();
        let hairline = theme::color(cx, Token::Hairline);
        // The cards above each lane, down its tallest cell: a lane's cards carry on the drift of
        // the lanes above (`drift_fix` counts a card by its place in the whole column, NV-20).
        let mut above = 0usize;
        let lane_offsets: Vec<usize> = self
            .lane_list
            .iter()
            .map(|lane| {
                let at = above;
                let folded = self
                    .folds
                    .get(&format!("lane:{by}:{}", lane.key))
                    .copied()
                    .unwrap_or(false);
                if !folded {
                    let ids: HashSet<&str> = lane.tasks.iter().map(|t| t.id.as_str()).collect();
                    above += columns
                        .iter()
                        .filter(|c| !self.folded(c))
                        .map(|c| {
                            let n = c
                                .tasks
                                .iter()
                                .filter(|t| ids.contains(t.id.as_str()))
                                .count();
                            let cell = format!("lane-{}-col-{}", lane.key, c.key);
                            if self.more.contains(&cell) {
                                n
                            } else {
                                n.min(LANE_CELL_CARDS)
                            }
                        })
                        .max()
                        .unwrap_or(0);
                }
                at
            })
            .collect();
        let lanes: Vec<AnyElement> =
            self.lane_list
                .iter()
                .zip(lane_offsets)
                .map(|(lane, offset)| {
                    let fold_key = format!("lane:{by}:{}", lane.key);
                    let folded = self.folds.get(&fold_key).copied().unwrap_or(false)
                        && !self
                            .cursor
                            .as_ref()
                            .is_some_and(|c| lane.tasks.iter().any(|t| &t.id == c));
                    let mut head =
                        GroupHeader::new(format!("lane-{}", lane.key), lane.label.clone())
                            .collapsed(folded)
                            .on_toggle({
                                let (me, key) = (me.clone(), fold_key.clone());
                                move |w, cx| {
                                    me.update(cx, |b, cx| b.toggle_lane(key.clone(), w, cx))
                                        .ok();
                                }
                            });
                    if !lane.tasks.is_empty() {
                        head = head.count(lane.tasks.len().to_string());
                    }
                    match parts::mark_el(format!("lane-{}-mark", lane.key), &lane.mark, cx) {
                        Some(m) => head = head.leading(m),
                        // Priority's "unset" keeps the mark's place, as the List's group mark does.
                        None if self.lanes == BoardLanes::Priority => {
                            head = head.leading(div().size(theme::px(cx, Token::IconSm)))
                        }
                        None => {}
                    }
                    let ids: HashSet<&str> = lane.tasks.iter().map(|t| t.id.as_str()).collect();
                    let cells =
                        (!folded).then(|| {
                            div()
                                .flex()
                                .gap(sp(3.))
                                .pt(sp(1.))
                                .pb(sp(2.))
                                .border_b_1()
                                .border_color(hairline)
                                .children(columns.iter().map(|c| {
                                    if self.folded(c) {
                                        return div().flex_none().w(sp(8.)).into_any_element();
                                    }
                                    let cell = format!("lane-{}-col-{}", lane.key, c.key);
                                    let shown: Vec<&Task> = c
                                        .tasks
                                        .iter()
                                        .filter(|t| ids.contains(t.id.as_str()))
                                        .collect();
                                    let open = self.more.contains(&cell);
                                    let mut drawn: Vec<&Task> =
                                        if open || shown.len() <= LANE_CELL_CARDS {
                                            shown.clone()
                                        } else {
                                            shown[..LANE_CELL_CARDS].to_vec()
                                        };
                                    if let Some(sel) = shown
                                        .iter()
                                        .find(|t| self.cursor.as_deref() == Some(t.id.as_str()))
                                    {
                                        if !drawn.iter().any(|t| t.id == sel.id) {
                                            drawn.push(sel);
                                        }
                                    }
                                    let rest = shown.len() - drawn.len();
                                    let more = (rest > 0 || open).then(|| {
                                        let (me, key) = (me.clone(), cell.clone());
                                        let words = if open {
                                            "Show fewer".to_string()
                                        } else {
                                            format!("+ {rest} more")
                                        };
                                        let hover = theme::color(cx, Token::StateHover);
                                        text::font(
                                            findable(
                                                div()
                                                    .id(SharedString::from(format!("{cell}-more")))
                                                    .aria_label(SharedString::from(words.clone())),
                                            ),
                                            Family::Sans,
                                            Token::TextXs,
                                            Token::FontWeightRegular,
                                            cx,
                                        )
                                        .self_start()
                                        .px(sp(1.))
                                        .rounded(theme::px(cx, Token::RadiusSm))
                                        .text_color(theme::color(cx, Token::MutedForeground))
                                        .hover(move |s| s.bg(hover))
                                        .on_click(move |_, _, cx| {
                                            me.update(cx, |b, cx| {
                                                if !b.more.remove(&key) {
                                                    b.more.insert(key.clone());
                                                }
                                                cx.notify();
                                            })
                                            .ok();
                                        })
                                        .child(words)
                                    });
                                    findable(
                                        div()
                                            .id(SharedString::from(cell.clone()))
                                            .aria_label(SharedString::from(c.label.clone())),
                                    )
                                    .relative()
                                    .child(Self::measure(&self.rects, format!("cell:{cell}")))
                                    .flex_none()
                                    .w(col_w)
                                    .min_h(sp(12.))
                                    .flex()
                                    .flex_col()
                                    .gap(sp(1.5))
                                    .p(sp(1.))
                                    .rounded(theme::px(cx, Token::RadiusMd))
                                    .children(drawn.iter().enumerate().map(|(i, t)| {
                                        self.built.set(self.built.get() + 1);
                                        Self::card_slot(
                                            t,
                                            &ctx,
                                            &me,
                                            &self.rects,
                                            moduo_ui::gpui::Pixels::ZERO,
                                            cx,
                                        )
                                        .mb(parts::drift_fix(offset + i, scale, cx))
                                    }))
                                    .children(more)
                                    .into_any_element()
                                }))
                        });
                    div()
                        .flex()
                        .flex_col()
                        .pt(sp(2.))
                        .child(
                            div()
                                .flex_none()
                                .self_start()
                                .min_w(sp(60.))
                                .rounded(theme::px(cx, Token::RadiusMd))
                                .bg(theme::color(cx, Token::Background))
                                .child(head),
                        )
                        .children(cells)
                        .into_any_element()
                })
                .collect();
        div()
            .id("board-lanes")
            .size_full()
            .overflow_scroll()
            .pb(sp(1.))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .child(
                        div()
                            .flex()
                            .gap(sp(3.))
                            .pb(sp(1.5))
                            .bg(theme::color(cx, Token::Background))
                            .children(heads),
                    )
                    .children(lanes),
            )
            .into_any_element()
    }
}

impl Render for TaskBoard {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.built.set(0);
        let focus = self.focus_handle(cx);
        let body: AnyElement = if self.lane_list.is_empty() {
            div()
                .id("board-columns")
                .size_full()
                .flex()
                .gap(sp(3.))
                .overflow_x_scroll()
                .pb(sp(1.))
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
            self.lane_board(window.scale_factor(), cx)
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
