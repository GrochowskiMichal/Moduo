//! The Timeline (NT-46, NT-47, NT-53; `task-timeline-view.tsx`, `timeline-row.tsx`,
//! `timeline-header.tsx`, `timeline-toolbar.tsx`, `timeline-no-date-panel.tsx`,
//! `use-timeline-viewport.ts`): a name column and a track of days, with a two-tier header, zoom,
//! folds and a no-date panel.
//!
//! The traps this module exists for:
//!   - **Rows are worked out once per change** (`build_timeline_rows` in `sync`), never per frame;
//!     the drawing builds only the rows that show (`virtual_rows`).
//!   - **Days, not dates, are the unit** (`moduo_tasks_core::timeline::scale`): x = (day − range
//!     start) × day width, so marks never drift across a DST change.
//!   - **The Timeline's cursor is its own row key and may be None** (Esc clears it); the page's
//!     selected task is `ctx.cursor`, drawn selected on its row. Enter hands that cursor the task.
//!   - **Today is in view on open**: once the track's width is known (`set_track_width`), the
//!     scroll puts today a quarter of the way across.
//!   - **Editing keys only ask** (NT-47): ⌥←/→, ⇧D and drags push a `TimelineIntent` the app runs
//!     as one write with one Undo; d opens the due picker here; nothing without edit rights.

use std::sync::Arc;

mod drag;
mod draw;
pub(crate) mod header;
mod keys;
mod marks;
mod track;

use std::collections::HashSet;
use std::rc::Rc;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::LabelColor;
use moduo_tasks_core::display::TaskLayout;
use moduo_tasks_core::timeline::{
    build_timeline_rows, day_center_x, day_num_of_date, initial_range, scroll_left_for, step_zoom,
    undated_tasks, visible_days, zoom_anchor, DaySpan, DayWindow, Extent, TimelineGroup,
    TimelinePoint, TimelineRange, TimelineRow, TimelineRowsInput, TimelineScope, TimelineSubtasks,
    TimelineZoom,
};

pub use drag::{DependencyLine, TimelineDrag, TimelineGrab};
pub use draw::*;
pub use header::*;
pub use track::*;

use moduo_ui::primitives::MenuState;

use crate::board::Bounds;
use crate::choices::{Choice, ChoiceKind, Choices, Pick};
use crate::edit::TaskEdit;
use crate::intent::{SpanTarget, TasksIntent};
use crate::keys::TaskKey;
use crate::ui::{Ctx, Out, Surface};

/// What a row is, for drawing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TimelineItemKind {
    Area,
    Group,
    Project,
    Section,
    Task,
}

/// One row as the view draws it: owned facts out of a [`TimelineRow`].
#[derive(Clone, Debug, PartialEq)]
pub struct TimelineItem {
    pub key: String,
    pub kind: TimelineItemKind,
    pub label: String,
    pub depth: usize,
    pub task_id: Option<String>,
    pub point: Option<TimelinePoint>,
    pub band: Option<DaySpan>,
    pub milestone: Option<i64>,
    pub foldable: bool,
    pub folded: bool,
    /// Whose dates the band is, when a drag may edit them.
    pub target: Option<SpanTarget>,
    /// A project's colour (its dot, its bar's cap).
    pub hue: Option<LabelColor>,
    /// A task's assignee (the face beside its title).
    pub assignee: Option<String>,
    /// A closed task (its title muted).
    pub closed: bool,
    /// A project bar with both dates set by a person.
    pub solid: bool,
    /// A project's share of done work (its bar's progress line).
    pub progress: f32,
}

impl TimelineItem {
    fn of(row: &TimelineRow<'_>, group_folds: &HashSet<String>) -> Self {
        let mut item = TimelineItem {
            key: row.key().to_string(),
            kind: TimelineItemKind::Area,
            label: String::new(),
            depth: 0,
            task_id: None,
            point: None,
            band: None,
            milestone: None,
            foldable: false,
            folded: false,
            target: None,
            hue: None,
            assignee: None,
            closed: false,
            solid: false,
            progress: 0.,
        };
        match row {
            TimelineRow::Area { label, .. } => item.label = label.clone(),
            TimelineRow::Group { key, label, .. } => {
                item.kind = TimelineItemKind::Group;
                item.label = label.clone();
                item.foldable = true;
                item.folded = group_folds.contains(key);
            }
            TimelineRow::Project {
                project,
                depth,
                bar,
                expandable,
                expanded,
                progress,
                ..
            } => {
                item.kind = TimelineItemKind::Project;
                item.hue = Some(moduo_tasks_core::sidebar::bucket_dot_color(
                    project.color.as_deref(),
                ));
                item.solid = bar.as_ref().is_some_and(|b| b.solid);
                if progress.total > 0 {
                    item.progress = progress.done as f32 / progress.total as f32;
                }
                item.label = project.name.clone();
                item.depth = *depth;
                item.band = bar.as_ref().map(|b| DaySpan {
                    start: b.start,
                    end: b.end,
                });
                item.target = Some(SpanTarget::Project(project.id.clone()));
                item.foldable = *expandable;
                item.folded = *expandable && !*expanded;
            }
            TimelineRow::Section {
                section,
                depth,
                band,
                milestone,
                folded,
                ..
            } => {
                item.kind = TimelineItemKind::Section;
                item.label = section.map_or_else(|| "No section".to_string(), |s| s.name.clone());
                item.depth = *depth;
                item.band = *band;
                item.milestone = *milestone;
                item.target = section.map(|s| SpanTarget::Section(s.id.clone()));
                item.foldable = true;
                item.folded = *folded;
            }
            TimelineRow::Task {
                task,
                depth,
                point,
                band,
                ..
            } => {
                item.kind = TimelineItemKind::Task;
                item.label = if task.title.is_empty() {
                    "Untitled".to_string()
                } else {
                    task.title.clone()
                };
                item.depth = *depth;
                item.task_id = Some(task.id.clone());
                item.point = *point;
                item.band = *band;
                item.assignee = task.assignee_id.clone();
                item.closed = task.category().is_closed();
            }
        }
        item
    }
}

/// The Timeline's state (the old `TimelineView` entity).
pub struct TimelineState {
    place: String,
    zoom: TimelineZoom,
    range: TimelineRange,
    extent: Option<Extent>,
    /// Shared, so the drawing's lazy rows capture them without a copy.
    items: Rc<Vec<TimelineItem>>,
    /// The tasks with no date: id and title (the no-date panel).
    undated: Vec<(String, String)>,
    /// Section rows folded, projects expanded (the model's), group rows folded (the view's).
    folded: HashSet<String>,
    expanded: HashSet<String>,
    group_folds: HashSet<String>,
    /// The cursor's row key; None when nothing is selected.
    cursor: Option<String>,
    /// The selected task ids, in the order they were picked.
    selected: Vec<String>,
    scroll_left: f64,
    /// Today goes in view once the track's width is known.
    pending_today: bool,
    names_shown: bool,
    no_date_open: bool,
    /// The track's width as drawn (0 until the drawing reports it).
    track_width: f64,
    /// The row to scroll into view, once per cursor move.
    scroll_to: Option<(String, u64)>,
    seq: u64,
    drag: Option<TimelineDrag>,
    /// The track's box as drawn (window coordinates): a pointer's day is read against it.
    track_rect: Option<Bounds>,
    /// The tasks the due picker d opened is for (NT-53).
    date_picker: Option<Vec<String>>,
    /// The due picker's menu (open while `date_picker` is set and the person hasn't closed it).
    pub date_menu: MenuState,
}

impl Default for TimelineState {
    fn default() -> Self {
        Self {
            place: String::new(),
            zoom: TimelineZoom::Month,
            range: initial_range(0, None),
            extent: None,
            items: Rc::default(),
            undated: Vec::new(),
            folded: HashSet::new(),
            expanded: HashSet::new(),
            group_folds: HashSet::new(),
            cursor: None,
            selected: Vec::new(),
            scroll_left: 0.0,
            pending_today: true,
            names_shown: true,
            no_date_open: false,
            track_width: 0.0,
            scroll_to: None,
            seq: 0,
            drag: None,
            track_rect: None,
            date_picker: None,
            date_menu: MenuState::default(),
        }
    }
}

impl TimelineState {
    // ── reading ──

    pub fn place(&self) -> &str {
        &self.place
    }

    /// The rows the view shows now (folded rows left out).
    pub fn rows(&self) -> &[TimelineItem] {
        &self.items
    }

    /// The rows, shared (the drawing's lazy rows capture them).
    pub fn rows_rc(&self) -> Rc<Vec<TimelineItem>> {
        self.items.clone()
    }

    pub fn undated(&self) -> &[(String, String)] {
        &self.undated
    }

    /// The cursor's row key; None when nothing is selected.
    pub fn cursor(&self) -> Option<&str> {
        self.cursor.as_deref()
    }

    /// The selected task ids, in the order they were picked.
    pub fn selected(&self) -> &[String] {
        &self.selected
    }

    pub fn zoom(&self) -> TimelineZoom {
        self.zoom
    }

    pub fn range(&self) -> TimelineRange {
        self.range
    }

    pub fn extent(&self) -> Option<Extent> {
        self.extent
    }

    pub fn scroll_left(&self) -> f64 {
        self.scroll_left
    }

    pub fn name_column_shown(&self) -> bool {
        self.names_shown
    }

    pub fn no_date_open(&self) -> bool {
        self.no_date_open
    }

    /// The row the drawing scrolls into view, with the move it belongs to.
    pub fn scroll_to(&self) -> Option<&(String, u64)> {
        self.scroll_to.as_ref()
    }

    pub fn track_width(&self) -> f64 {
        self.track_width
    }

    pub fn day_width(&self) -> f64 {
        self.zoom.day_width()
    }

    /// Today, as a day number on the clock.
    pub fn today(ctx: &Ctx) -> i64 {
        day_num_of_date(ctx.clock.now.date())
    }

    /// The days the track shows now.
    pub fn window_days(&self) -> DayWindow {
        visible_days(
            self.range,
            self.day_width(),
            self.scroll_left,
            self.track_width,
        )
    }

    /// The x of a day's middle on the track, as drawn now.
    pub fn x_on_track(&self, day: i64) -> f64 {
        day_center_x(self.range, self.day_width(), day) - self.scroll_left
    }

    /// The tasks the open date picker is for.
    pub fn date_picker(&self) -> Option<&[String]> {
        self.date_picker.as_deref()
    }

    // ── inputs from the drawing ──

    /// The track's width as drawn: today goes in view the first time it is known.
    pub fn set_track_width(&mut self, w: f64, ctx: &Ctx) {
        self.track_width = w.max(0.0);
        self.settle_today(ctx);
    }

    fn settle_today(&mut self, ctx: &Ctx) {
        if self.pending_today && self.track_width > 0.0 {
            self.scroll_to_today(ctx);
            self.pending_today = false;
        }
    }

    // ── what the person does ──

    /// The zoom's segmented control.
    pub fn set_zoom(&mut self, zoom: TimelineZoom, ctx: &Ctx) {
        self.zoom_to(zoom, ctx);
    }

    /// A horizontal scroll of the track.
    pub fn set_scroll_left(&mut self, x: f64) {
        self.scroll_left = x.max(0.0);
        self.pending_today = false;
    }

    /// The toolbar's "No date · n".
    pub fn toggle_no_date(&mut self) {
        self.no_date_open = !self.no_date_open;
    }

    pub fn set_no_date_open(&mut self, open: bool) {
        self.no_date_open = open;
    }

    /// ⇧[: the name column shown or hidden.
    pub fn toggle_names(&mut self) {
        self.names_shown = !self.names_shown;
    }

    /// Today a quarter of the way across (the Today button, t).
    pub fn scroll_to_today(&mut self, ctx: &Ctx) {
        // Whole pixels, as a browser's scrollLeft: today's line and pill land where React's do.
        self.scroll_left = scroll_left_for(
            self.range,
            self.day_width(),
            Self::today(ctx),
            self.track_width,
            0.25,
        )
        .round();
    }

    /// A new zoom, holding Today (or the middle) still.
    pub fn zoom_to(&mut self, zoom: TimelineZoom, ctx: &Ctx) {
        if zoom == self.zoom {
            return;
        }
        let a = zoom_anchor(
            self.range,
            self.day_width(),
            self.scroll_left,
            self.track_width,
            Self::today(ctx),
            None,
        );
        self.zoom = zoom;
        self.scroll_left = ((a.day - self.range.start as f64) * zoom.day_width() - a.at).max(0.0);
    }

    /// = and −: one zoom step in (−1) or out (1).
    pub fn step(&mut self, direction: i32, ctx: &Ctx) {
        self.zoom_to(step_zoom(self.zoom, direction), ctx);
    }

    /// A click on a row: the cursor goes there.
    pub fn click_row(&mut self, key: &str, out: &mut Out) {
        self.cursor = Some(key.to_string());
        out.focus("timeline");
    }

    pub(crate) fn set_cursor_row(&mut self, key: Option<String>) {
        if let Some(k) = &key {
            self.seq += 1;
            self.scroll_to = Some((k.clone(), self.seq));
        }
        self.cursor = key;
    }

    /// d: the due picker for these tasks (the List's choices), opened over the track.
    pub fn open_date_picker(&mut self, ids: Vec<String>) {
        if !ids.is_empty() {
            self.date_picker = Some(ids);
            self.date_menu.open();
        }
    }

    pub fn close_date_picker(&mut self) {
        self.date_picker = None;
        self.date_menu.close();
    }

    /// The open date picker's menu: the due menu of the first task, its choice made for each.
    pub fn date_menu(&self, ctx: &Ctx) -> Option<Choices> {
        let ids = self.date_picker.clone()?;
        let task = ctx.snapshot.tasks.iter().find(|t| t.id == ids[0])?;
        let mut menu = crate::date_pickers::due_menu(task, &ctx.clock);
        for c in menu.items.iter_mut() {
            fan_out(c, &ids);
        }
        Some(menu)
    }

    /// ⇧↓/↑: the cursor's task and the next (or previous) row's join the selection; the cursor
    /// moves.
    pub fn extend_selection(&mut self, step: i32) {
        let n = self.items.len();
        let Some(i) = self.cursor_index() else {
            return;
        };
        let next = (i as i64 + step as i64).clamp(0, n as i64 - 1) as usize;
        for at in [i, next] {
            if let Some(id) = self.items[at].task_id.clone() {
                if !self.selected.contains(&id) {
                    self.selected.push(id);
                }
            }
        }
        self.set_cursor_row(Some(self.items[next].key.clone()));
    }

    pub(crate) fn cursor_index(&self) -> Option<usize> {
        let c = self.cursor.as_deref()?;
        self.items.iter().position(|i| i.key == c)
    }

    // ── building ──

    /// A new place: the cursor, the selection and the picker go; today comes back in view.
    fn set_place(&mut self, place: &str, ctx: &Ctx) {
        self.place = place.into();
        self.close_date_picker();
        self.cursor = None;
        self.selected.clear();
        self.drag = None;
        self.pending_today = true;
        self.rebuild(ctx);
        self.settle_today(ctx);
    }

    pub(crate) fn rebuild(&mut self, ctx: &Ctx) {
        let snap = &ctx.snapshot;
        let tasks: Vec<Arc<Task>> = crate::board::place_tasks(ctx, &self.place);
        let tz = ctx.clock.now.time_zone().clone();
        let today = Self::today(ctx);
        let now = ctx.clock.now.timestamp();
        let me = snap.user_id.clone();
        let inbox = snap
            .buckets
            .iter()
            .find(|b| b.is_system && b.owner_id == me)
            .map(|b| b.id.clone());
        let is_project = snap
            .buckets
            .iter()
            .any(|b| b.id == self.place && !b.is_system);
        let (scope, group) = match self.place.as_str() {
            "all" if !is_project => (TimelineScope::Workspace, TimelineGroup::Area),
            _ if is_project => (
                TimelineScope::Project(self.place.clone()),
                TimelineGroup::Section,
            ),
            _ => (TimelineScope::Tasks, TimelineGroup::Project),
        };
        let hidden = |t: &Task| t.category().is_closed();
        let person = |id: &str| id.to_string();
        let input = TimelineRowsInput {
            scope,
            tasks: &tasks,
            all_tasks: Some(&snap.tasks[..]),
            projects: snap.buckets.as_slice(),
            areas: snap.areas.as_slice(),
            sections: snap.sections.as_slice(),
            sessions: snap.sessions.as_slice(),
            group,
            subtasks: TimelineSubtasks::Hidden,
            show_undated: false,
            show_sessions: true,
            is_hidden: &hidden,
            expanded: &self.expanded,
            folded: &self.folded,
            today,
            now,
            filtering: false,
            inbox_id: inbox.as_deref(),
            person_name: &person,
            tz: &tz,
        };
        let result = build_timeline_rows(&input);
        let mut items = Vec::with_capacity(result.rows.len());
        let mut skipping = false;
        for row in &result.rows {
            let item = TimelineItem::of(row, &self.group_folds);
            if matches!(item.kind, TimelineItemKind::Group | TimelineItemKind::Area) {
                skipping = item.folded;
                items.push(item);
            } else if !skipping {
                items.push(item);
            }
        }
        self.items = Rc::new(items);
        self.undated = undated_tasks(&tasks, &snap.sessions, today, now, &tz)
            .into_iter()
            .map(|t| (t.id.clone(), t.title.clone()))
            .collect();
        self.extent = result.extent;
        let range = initial_range(today, result.extent);
        if range != self.range {
            let shift = (self.range.start - range.start) as f64 * self.day_width();
            self.scroll_left = (self.scroll_left + shift).max(0.0);
            self.range = range;
        }
        if let Some(c) = &self.cursor {
            if !self.items.iter().any(|i| &i.key == c) {
                self.cursor = None;
            }
        }
    }
}

/// A due choice made for every task the picker is for; picking closes the picker.
fn fan_out(c: &mut Choice, ids: &[String]) {
    if let ChoiceKind::Submenu(items) = &mut c.kind {
        for i in items.iter_mut() {
            fan_out(i, ids);
        }
    }
    let Some(Pick::Out(TasksIntent::Edit(TaskEdit::Patch { change, .. }))) = c.pick.clone() else {
        return;
    };
    let ids = ids.to_vec();
    c.pick = Some(Pick::ui(move |t| {
        for id in &ids {
            t.out.push(TasksIntent::Edit(TaskEdit::Patch {
                id: id.clone(),
                change: change.clone(),
            }));
        }
        t.timeline.close_date_picker();
    }));
}

impl Surface for TimelineState {
    /// The old app's `sync_timeline`: only while the place's Display is a Timeline (never Focus).
    fn stale(&self, ctx: &Ctx) -> bool {
        ctx.display.layout == TaskLayout::Timeline && *ctx.place != "today"
    }

    fn sync(&mut self, ctx: &Ctx, _out: &mut Out) {
        if ctx.display.layout != TaskLayout::Timeline || *ctx.place == "today" {
            return;
        }
        if self.place != *ctx.place {
            self.set_place(&ctx.place, ctx);
        } else {
            self.rebuild(ctx);
        }
    }

    fn key(&mut self, key: TaskKey, ctx: &Ctx, out: &mut Out) -> bool {
        self.handle_key(key, ctx, out)
    }
}
