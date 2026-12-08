//! The Board (NT-38; `task-board-view.tsx` :220, `board-parts.tsx`, `task-card.tsx`): columns by
//! status, section or another field (`moduo_tasks_core::board`), optional lanes, and cards; the
//! List's keys with ←→ moving between columns, ⌥⇧↑/↓ moving a card in its column and ⌥⇧←/→ to the
//! next column that takes it (its field changes).
//!
//! The traps this module exists for:
//!   - **Linear-quiet**: the whole card is the handle (NT-39), so no separate grip.
//!   - **Cards take facts**, never the store: [`BoardState`] keeps each card's [`RowFacts`] per
//!     task while its task and inputs hold; a column virtualizes from 40 cards (drawing).
//!   - **The Board's folds are its own** (`board_fold_key`): loaded with `LoadFolds`, answered by
//!     `Reply::BoardFolds`, saved with `SaveFold`; never the List's.
//!   - **⌥⇧←/→ are the Board's** (`KeyScope::Board`), so they never collide with Upcoming's day
//!     moves.
//!   - **Built only while shown**: `sync` does nothing unless the place's Display is a Board (the
//!     old app's `sync_board`).

use std::sync::Arc;

mod card;
mod drag;
mod parts;
mod view;

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use moduo_contracts::model::Task;
use moduo_tasks_core::board::{
    build_board_columns, build_board_lanes, effective_lanes, move_in_grid, BoardAdd, BoardAssignee,
    BoardBucket, BoardColumn, BoardContext, BoardLane, BoardSection, BoardTarget, GridDir,
};
use moduo_tasks_core::display::{BoardGroupBy, BoardLanes, TaskLayout};
use moduo_tasks_core::drops::step_position;
use moduo_tasks_core::folds::{board_fold_key, FoldChoices};
use moduo_tasks_core::order::TaskOrder;
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_ui::primitives::MenuState;

pub use drag::Bounds;
pub use parts::{
    add_label, assignee_label, column_menu, empty_words, folded_label, initials, lane_cell_id,
    more_words, options_label, place_tasks, priority_bars, LANE_CELL_CARDS, VIRTUAL_FROM,
};
pub use view::*;

use crate::facts::RowFacts;
use crate::intent::{ListIntent, TasksIntent};
use crate::keys::TaskKey;
use crate::ui::{Ctx, Out, Surface, UiRequest};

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

/// The fold key of a place's board, for its Group by (the old app's `fold_key`).
pub fn fold_key_of(workspace: &str, place: &str, group: BoardGroupBy) -> String {
    board_fold_key(workspace, place, &format!("{group:?}").to_lowercase())
}

/// The Board's state (the old `TaskBoard` entity).
pub struct BoardState {
    place: String,
    group: BoardGroupBy,
    lanes: BoardLanes,
    order: TaskOrder,
    columns: Vec<BoardColumn>,
    lane_list: Vec<BoardLane>,
    /// Folds by column key, or `lane:<by>:<lane key>`.
    folds: HashMap<String, bool>,
    /// The key the folds are kept under (`board_fold_key`); empty until the Board first shows.
    fold_key: String,
    /// Bumped per cursor move: the column holding the cursor scrolls its card into view once per
    /// move, so a wheel scroll afterwards is never pulled back (NT-58).
    scroll_seq: u64,
    /// Each card's facts, kept per task while its task and inputs hold.
    facts: HashMap<String, parts::Card>,
    /// What the last rebuild read (the snapshot, the place, the people, the clock's epoch), its
    /// rows and its context: a new snapshot that changed only tasks off the board keeps the
    /// columns, and reads only the changed cards' facts again (native perf plan, step 4).
    built: Option<(Arc<moduo_tasks_store::store::Snapshot>, BuiltKey)>,
    built_rows: Vec<Arc<Task>>,
    built_cx: Option<(BoardContext, BoardLanes)>,
    /// Solo workspaces and My tasks leave the avatar out (D4-4).
    show_assignee: bool,
    /// Lane cells showing every card ("+ n more" pressed).
    more: HashSet<String>,
    /// The drag (NT-39): the press before it, the card dragged, the boxes drawn.
    press: Option<(String, (f32, f32))>,
    dragging: Option<String>,
    rects: HashMap<String, Bounds>,
    /// What the drawing captures into its lazy rows: each card's facts and each column's card
    /// ids, shared, rebuilt per change.
    cards: Rc<HashMap<String, Rc<RowFacts>>>,
    column_ids: HashMap<String, Rc<Vec<String>>>,
    /// The column headers' ⋯ menu: one state, for the column `menu_for` names.
    pub col_menu: MenuState,
    menu_for: Option<String>,
}

/// The place, the people and the clock's epoch a rebuild read.
type BuiltKey = (String, HashMap<String, String>, u64);

impl Default for BoardState {
    fn default() -> Self {
        Self {
            place: "all".into(),
            group: BoardGroupBy::Status,
            lanes: BoardLanes::None,
            order: TaskOrder::Manual,
            columns: Vec::new(),
            lane_list: Vec::new(),
            folds: HashMap::new(),
            fold_key: String::new(),
            scroll_seq: 0,
            facts: HashMap::new(),
            built: None,
            built_rows: Vec::new(),
            built_cx: None,
            show_assignee: false,
            more: HashSet::new(),
            press: None,
            dragging: None,
            rects: HashMap::new(),
            cards: Rc::default(),
            column_ids: HashMap::new(),
            col_menu: MenuState::default(),
            menu_for: None,
        }
    }
}

impl BoardState {
    // ── reading ──

    pub fn columns(&self) -> &[BoardColumn] {
        &self.columns
    }

    pub fn lanes(&self) -> &[BoardLane] {
        &self.lane_list
    }

    /// The lanes' grouping word (`lane:<by>:<key>` folds).
    pub fn lanes_by(&self) -> String {
        format!("{:?}", self.lanes).to_lowercase()
    }

    pub fn place(&self) -> &str {
        &self.place
    }

    pub fn fold_key(&self) -> &str {
        &self.fold_key
    }

    /// Drops the kept facts: they read a clock that has moved on (`TasksUi::set_clock`), so the
    /// next sync works every card out again.
    pub(crate) fn forget_facts(&mut self) {
        self.facts.clear();
        self.built = None;
    }

    /// The columns, lanes, card ids and every card's facts, as text: the catch-up's differential
    /// test compares it with a whole rebuild's.
    #[doc(hidden)]
    pub fn model_dump(&self) -> String {
        use std::fmt::Write;
        let mut s = String::new();
        for c in &self.columns {
            let ids: Vec<&str> = c.tasks.iter().map(|t| t.id.as_str()).collect();
            let _ = writeln!(
                s,
                "column {} {:?} {:?} {:?}",
                c.key,
                c.label,
                ids,
                self.column_ids(&c.key)
            );
        }
        for l in &self.lane_list {
            let ids: Vec<&str> = l.tasks.iter().map(|t| t.id.as_str()).collect();
            let _ = writeln!(s, "lane {} {ids:?}", l.key);
        }
        let mut cards: Vec<_> = self.cards.iter().collect();
        cards.sort_by(|a, b| a.0.cmp(b.0));
        for (id, f) in cards {
            let _ = writeln!(s, "card {id} {f:?}");
        }
        s
    }

    /// A card's facts.
    pub fn facts(&self, id: &str) -> Option<&RowFacts> {
        self.facts.get(id).map(|(_, _, f)| &**f)
    }

    pub fn show_assignee(&self) -> bool {
        self.show_assignee
    }

    pub fn scroll_seq(&self) -> u64 {
        self.scroll_seq
    }

    /// Whether a column is folded (its own choice, else Backlog and Won't do start folded).
    pub fn folded(&self, c: &BoardColumn) -> bool {
        self.folds.get(&c.key).copied().unwrap_or(c.starts_folded)
    }

    /// A lane's fold key (`lane:<by>:<lane key>`, for `toggle_lane`).
    pub fn lane_fold_key(&self, lane: &BoardLane) -> String {
        format!("lane:{}:{}", self.lanes_by(), lane.key)
    }

    /// Whether a lane is folded; a lane holding the cursor stays open.
    pub fn lane_folded(&self, lane: &BoardLane, cursor: Option<&str>) -> bool {
        let key = self.lane_fold_key(lane);
        self.folds.get(&key).copied().unwrap_or(false)
            && !cursor.is_some_and(|c| lane.tasks.iter().any(|t| t.id == c))
    }

    /// Whether a lane cell shows every card.
    pub fn more_open(&self, cell: &str) -> bool {
        self.more.contains(cell)
    }

    /// Every card's facts, shared (the drawing's lazy rows capture it).
    pub fn cards(&self) -> Rc<HashMap<String, Rc<RowFacts>>> {
        self.cards.clone()
    }

    /// A column's card ids in order, shared.
    pub fn column_ids(&self, key: &str) -> Rc<Vec<String>> {
        self.column_ids.get(key).cloned().unwrap_or_default()
    }

    /// The column whose ⋯ menu `col_menu` is (the trigger pressed last).
    pub fn menu_for(&self) -> Option<&str> {
        self.menu_for.as_deref()
    }

    /// A column's ⋯ trigger was pressed: the one menu state is now that column's.
    pub fn set_menu_for(&mut self, key: &str) {
        if self.menu_for.as_deref() != Some(key) {
            self.col_menu.close();
            self.menu_for = Some(key.to_string());
        }
    }

    /// The card being dragged (past the threshold).
    pub fn dragging(&self) -> Option<&str> {
        self.dragging.as_deref()
    }

    // ── inputs from the owner ──

    /// The folds kept for this board (`Reply::BoardFolds`); another key's are not ours.
    pub fn set_folds(&mut self, key: &str, folds: FoldChoices) {
        if key == self.fold_key {
            self.folds = folds.into_iter().collect();
        }
    }

    // ── what the person does ──

    /// A card pressed: the cursor goes there (and a drag may start, `press_card`).
    pub fn select(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if ctx.cursor.as_deref() != Some(id) {
            out.cursor(Some(id.to_string()));
        }
        out.focus("board");
    }

    /// A column's fold, by its header's ⋯ → Fold or the folded column's button.
    pub fn toggle_fold(&mut self, key: &str, out: &mut Out) {
        let Some(c) = self.columns.iter().find(|c| c.key == key) else {
            return;
        };
        let folded = !self.folded(c);
        self.save_fold(key.to_string(), folded, out);
    }

    /// A lane's fold, by its header (`key` is `lane:<by>:<lane key>`).
    pub fn toggle_lane(&mut self, key: &str, out: &mut Out) {
        let folded = !self.folds.get(key).copied().unwrap_or(false);
        self.save_fold(key.to_string(), folded, out);
    }

    fn save_fold(&mut self, group: String, folded: bool, out: &mut Out) {
        self.folds.insert(group.clone(), folded);
        out.push(TasksIntent::SaveFold {
            key: self.fold_key.clone(),
            group,
            folded,
        });
    }

    /// "+ n more" / "Show fewer" in a lane cell.
    pub fn toggle_more(&mut self, cell: &str) {
        if !self.more.remove(cell) {
            self.more.insert(cell.to_string());
        }
    }

    /// A column's "+": quick add opens for the place (a disabled "+" does nothing).
    pub fn add(&mut self, column: &str, ctx: &Ctx, out: &mut Out) {
        let Some(c) = self.columns.iter().find(|c| c.key == column) else {
            return;
        };
        if matches!(c.add, BoardAdd::Add { .. }) {
            out.request(UiRequest::OpenCapture {
                place: (*ctx.place).clone(),
                queue: false,
            });
        }
    }

    /// The column keys and the card ids each shows (a folded column shows none).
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

    /// ↓ j ↑ k ← →: the next card in the grid.
    pub fn go(&mut self, dir: GridDir, ctx: &Ctx, out: &mut Out) {
        if let Some(next) = move_in_grid(&self.grid(), ctx.cursor.as_deref(), dir) {
            if ctx.cursor.as_ref() != Some(&next) {
                out.cursor(Some(next));
            }
        }
    }

    /// Space, x, ⌘⌫ on the cursor's card.
    fn intent(&self, make: fn(String) -> ListIntent, ctx: &Ctx, out: &mut Out) {
        if let (true, Some(id)) = (*ctx.can_edit, (*ctx.cursor).clone()) {
            out.push(TasksIntent::List(make(id)));
        }
    }

    fn column_of(&self, id: &str) -> Option<usize> {
        self.columns
            .iter()
            .position(|c| c.tasks.iter().any(|t| t.id == id))
    }

    /// ⌥⇧↑/↓: the card one place up or down among its column's cards.
    pub fn move_in_column(&mut self, step: i32, ctx: &Ctx, out: &mut Out) {
        if !*ctx.can_edit {
            return;
        }
        let Some(id) = (*ctx.cursor).clone() else {
            return;
        };
        let Some(col) = self.column_of(&id) else {
            return;
        };
        let siblings = &self.columns[col].tasks;
        let Some(task) = siblings.iter().find(|t| t.id == id) else {
            return;
        };
        let mut all: Vec<Arc<Task>> = ctx.snapshot.tasks.to_vec();
        all.sort_by(|a, b| a.position.cmp(&b.position));
        if let Some(position) = step_position(&all, siblings, task, step) {
            out.push(TasksIntent::Drop(BulkWrite {
                task_id: id,
                position: Some(position),
                ..BulkWrite::default()
            }));
        }
    }

    /// ⌥⇧←/→: the card into the next column that takes it.
    pub fn move_to_column(&mut self, step: i32, ctx: &Ctx, out: &mut Out) {
        if !*ctx.can_edit {
            return;
        }
        let Some(id) = (*ctx.cursor).clone() else {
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
                out.push(TasksIntent::Drop(w));
                return;
            }
            i += step as i64;
        }
    }

    // ── building ──

    fn context(&self, ctx: &Ctx) -> BoardContext {
        let s = &ctx.snapshot;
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
            inbox_id: parts::inbox_of(s),
            can_edit: *ctx.can_edit,
            today: ctx.clock.now.date().to_string(),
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

    /// The cards whose facts a new snapshot may have moved (a changed task, its parents and its
    /// dependents), when it follows the last rebuild's with the same place, people and clock;
    /// None: read every card again.
    fn refresh_set(&self, ctx: &Ctx) -> Option<HashSet<String>> {
        let (old, key) = self.built.as_ref()?;
        let s = &*ctx.snapshot;
        if key.0 != self.place || key.1 != *ctx.people || key.2 != *ctx.clock_epoch {
            return None;
        }
        if Arc::ptr_eq(old, s) {
            return Some(HashSet::new());
        }
        let step = crate::step::step(old, s).filter(|st| st.tasks_only)?;
        let mut out = HashSet::new();
        for c in &step.tasks {
            out.insert(c.clone());
            for snap in [&**old, s] {
                let row = snap.tasks.get(c).or_else(|| snap.archived_tasks.get(c));
                out.extend(row.and_then(|t| t.parent_id.clone()));
                out.extend(
                    snap.indexes
                        .dependents_of(c, &snap.tasks)
                        .map(|t| t.id.clone()),
                );
            }
        }
        Some(out)
    }

    fn rebuild(&mut self, ctx: &Ctx) {
        let mut tasks: Vec<Arc<Task>> = place_tasks(ctx, &self.place);
        // A subtask whose parent is on the board rides its parent's card, not one of its own
        // (`nestedSubtaskIds`; Focus's Today keeps every task a card).
        let nested = moduo_tasks_core::subtasks::nested_subtask_ids(&tasks, self.place != "today");
        // Won't do sits in its own place, as in the List (`use-plan-scope` `live`).
        tasks.retain(|t| {
            !nested.contains(&t.id) && t.status != moduo_contracts::vocab::TaskStatus::Archived
        });
        tasks.sort_by(|a, b| a.position.cmp(&b.position));
        let bctx = self.context(ctx);
        // The very same rows and context as the last rebuild: the columns and lanes stand.
        let lanes = effective_lanes(self.lanes, &self.place);
        let same = self
            .built_cx
            .as_ref()
            .is_some_and(|(c, l)| *c == bctx && *l == lanes)
            && self.built_rows.len() == tasks.len()
            && self
                .built_rows
                .iter()
                .zip(&tasks)
                .all(|(a, b)| Arc::ptr_eq(a, b));
        if !same {
            self.columns = build_board_columns(&tasks, &bctx);
            self.lane_list = build_board_lanes(&tasks, lanes, &bctx);
        }
        let only = self.refresh_set(ctx);
        self.facts = parts::build_facts(
            std::mem::take(&mut self.facts),
            &tasks,
            &self.place,
            ctx,
            only.as_ref(),
        );
        self.built = Some((
            (*ctx.snapshot).clone(),
            (self.place.clone(), (*ctx.people).clone(), *ctx.clock_epoch),
        ));
        self.built_rows = tasks;
        self.built_cx = Some((bctx, lanes));
        if same && only.is_some() {
            // The cards' facts moved at most: the columns' ids stand.
            self.cards = Rc::new(
                self.facts
                    .iter()
                    .map(|(id, (_, _, f))| (id.clone(), f.clone()))
                    .collect(),
            );
            return;
        }
        self.cards = Rc::new(
            self.facts
                .iter()
                .map(|(id, (_, _, f))| (id.clone(), f.clone()))
                .collect(),
        );
        self.column_ids = self
            .columns
            .iter()
            .map(|c| {
                let ids = c.tasks.iter().map(|t| t.id.clone()).collect();
                (c.key.clone(), Rc::new(ids))
            })
            .collect();
    }
}

impl Surface for BoardState {
    /// The old app's `sync_board`: only while the place's Display is a Board.
    fn stale(&self, ctx: &Ctx) -> bool {
        // Hidden behind the List or the Timeline: nothing to work out until it shows.
        ctx.display.layout == TaskLayout::Board
    }

    fn sync(&mut self, ctx: &Ctx, out: &mut Out) {
        let d = &ctx.display;
        if d.layout != TaskLayout::Board {
            return;
        }
        self.place = (*ctx.place).clone();
        self.group = d.board_group;
        self.lanes = d.board_lanes;
        self.order = d.order;
        self.show_assignee = ctx.people.len() > 1 && self.place != "mine";
        let key = fold_key_of(&ctx.snapshot.workspace_id, &self.place, self.group);
        if key != self.fold_key {
            self.folds.clear();
            self.more.clear();
            self.fold_key = key.clone();
            out.push(TasksIntent::LoadFolds { key });
        }
        self.rebuild(ctx);
    }

    fn cursor_changed(&mut self, _ctx: &Ctx) {
        self.scroll_seq += 1;
    }

    fn key(&mut self, key: TaskKey, ctx: &Ctx, out: &mut Out) -> bool {
        match key {
            TaskKey::CursorNext => self.go(GridDir::Down, ctx, out),
            TaskKey::CursorPrev => self.go(GridDir::Up, ctx, out),
            TaskKey::ExpandRow => self.go(GridDir::Right, ctx, out),
            TaskKey::CollapseRow => self.go(GridDir::Left, ctx, out),
            TaskKey::ToggleDone => self.intent(ListIntent::ToggleDone, ctx, out),
            TaskKey::DeleteTask => self.intent(ListIntent::Delete, ctx, out),
            TaskKey::MoveUp => self.move_in_column(-1, ctx, out),
            TaskKey::MoveDown => self.move_in_column(1, ctx, out),
            TaskKey::MoveLeft => self.move_to_column(-1, ctx, out),
            TaskKey::MoveRight => self.move_to_column(1, ctx, out),
            _ => return false,
        }
        true
    }
}
