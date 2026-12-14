//! The Timeline (NT-46; `task-timeline-view.tsx`, `timeline-row.tsx`, `timeline-header.tsx`,
//! `timeline-toolbar.tsx`, `timeline-no-date-panel.tsx`, `use-timeline-viewport.ts`): a name column and
//! a track of days, with a two-tier header, zoom, folds and a no-date panel. Read only: the
//! editing keys (⌥←/→, d, ⇧D, ⇧↑/↓) emit a [`TimelineIntent`] the owner runs (NT-47).
//!
//! The traps this file exists for:
//!   - **Rows are plain elements in one `VirtualStack`**, so 2,000 tasks build only what shows;
//!     the rows are worked out once per change (`build_timeline_rows`), never per frame.
//!   - **Days, not dates, are the unit** (`moduo_tasks_core::timeline::scale`): x = (day − range
//!     start) × day width, so marks never drift across a DST change.
//!   - **The cursor may be None**: the Timeline can keep nothing selected (Esc clears it).
//!   - **Today is in view on open**: the scroll puts it a quarter of the way across the track.

use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_tasks_core::timeline::drag::SpanEdge;
use moduo_tasks_core::timeline::{
    build_timeline_rows, day_center_x, day_num_of_date, initial_range, scroll_left_for, step_zoom,
    undated_tasks, visible_days, zoom_anchor, DaySpan, DayWindow, Extent, TimelineGroup,
    TimelinePoint, TimelineRange, TimelineRow, TimelineRowsInput, TimelineScope, TimelineSubtasks,
    TimelineZoom,
};
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    div, prelude::*, App, Bounds, Context, FocusHandle, MouseButton, Pixels, SharedString, Window,
};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::keys::*;
use crate::timeline_drag::TimelineDrag;
use crate::words::Clock;

/// What the owner is asked to do; the Timeline never writes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TimelineIntent {
    /// Enter: open the task.
    Open(String),
    /// ⌥←/→ (⇧ a week): move these tasks' dates by `days` (NT-47).
    Shift { task_ids: Vec<String>, days: i64 },
    /// d: pick a date for these tasks (NT-47).
    Date(Vec<String>),
    /// ⇧D: clear these tasks' dates (NT-47).
    ClearDate(Vec<String>),
    /// ⇧↓/↑: extend from the cursor, one row down (1) or up (−1) (NT-47).
    Extend(i32),
    /// A point dragged from one day to another (its due date, or its session's day) (NT-47).
    Move {
        task_id: String,
        from: String,
        to: String,
    },
    /// A band moved or resized from an edge: a section's dates, a project's (NT-47).
    Resize {
        target: SpanTarget,
        edge: SpanEdge,
        from: DaySpan,
        to: DaySpan,
    },
    /// A task from the no-date panel dropped on the track: due on `day` ("2026-10-14") (NT-47).
    DropUndated { task_id: String, day: String },
}

/// What a band's dates belong to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SpanTarget {
    Project(String),
    Section(String),
}

pub type OnTimelineIntent = Rc<dyn Fn(TimelineIntent, &mut Window, &mut App)>;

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
    /// A project's hue (its dot, its bar's cap).
    pub hue: Option<moduo_ui::primitives::AvatarHue>,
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
                item.hue = Some(crate::rail::label_hue(
                    moduo_tasks_core::sidebar::bucket_dot_color(project.color.as_deref()),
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

pub struct TimelineView {
    pub(crate) snapshot: Arc<Snapshot>,
    pub(crate) clock: Clock,
    pub(crate) place: String,
    pub(crate) zoom: TimelineZoom,
    pub(crate) range: TimelineRange,
    pub(crate) extent: Option<Extent>,
    pub(crate) items: Vec<TimelineItem>,
    pub(crate) undated: Vec<(String, String)>,
    /// Section rows folded, projects expanded (the model's), group rows folded (the view's).
    pub(crate) folded: HashSet<String>,
    pub(crate) expanded: HashSet<String>,
    pub(crate) group_folds: HashSet<String>,
    pub(crate) cursor: Option<String>,
    pub(crate) selected: Vec<String>,
    pub(crate) scroll_left: f64,
    /// Today goes in view once the track's width is known.
    pub(crate) pending_today: bool,
    pub(crate) names_shown: bool,
    pub(crate) no_date_open: bool,
    pub(crate) can_edit: bool,
    pub(crate) focus: Option<FocusHandle>,
    pub(crate) on_intent: Option<OnTimelineIntent>,
    pub(crate) built: Rc<Cell<usize>>,
    pub(crate) track_width: Rc<Cell<f32>>,
    pub(crate) scroll_to: Option<(SharedString, u64)>,
    pub(crate) seq: u64,
    pub(crate) drag: Option<TimelineDrag>,
    pub(crate) swallow_click: bool,
    pub(crate) track_rect: Rc<Cell<Option<Bounds<Pixels>>>>,
    pub(crate) mark_rects: Rc<RefCell<HashMap<String, Bounds<Pixels>>>>,
    /// The due picker d opened (NT-53): its tasks and its open request.
    pub(crate) date_picker: Option<(Vec<String>, Rc<Cell<bool>>)>,
    pub(crate) on_edit: Option<crate::edit::OnEdit>,
    /// The workspace's people (id → name): the faces beside the titles (NV-14).
    pub(crate) people: HashMap<String, String>,
    /// The page's selected task (the one the details show): its row and point stand out.
    pub(crate) selected_task: Option<String>,
}

impl TimelineView {
    pub fn new(snapshot: Arc<Snapshot>, clock: Clock) -> Self {
        let today = day_num_of_date(clock.now.date());
        let mut v = Self {
            snapshot,
            clock,
            place: "all".into(),
            zoom: TimelineZoom::Month,
            range: initial_range(today, None),
            extent: None,
            items: Vec::new(),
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
            can_edit: true,
            focus: None,
            on_intent: None,
            built: Rc::default(),
            track_width: Rc::default(),
            scroll_to: None,
            seq: 0,
            drag: None,
            swallow_click: false,
            track_rect: Rc::default(),
            mark_rects: Rc::default(),
            date_picker: None,
            on_edit: None,
            people: HashMap::new(),
            selected_task: None,
        };
        v.rebuild();
        v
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
        self.date_picker = None;
        self.cursor = None;
        self.selected.clear();
        self.rebuild();
        self.pending_today = true;
        cx.notify();
    }

    /// The workspace's people: user id and display name (`listMembers`).
    pub fn set_people(&mut self, people: Vec<(String, String)>, cx: &mut Context<Self>) {
        let next: HashMap<String, String> = people.into_iter().collect();
        if next != self.people {
            self.people = next;
            cx.notify();
        }
    }

    /// The page's selected task (the details' task), drawn selected on its row.
    pub fn set_selected_task(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        if id != self.selected_task {
            self.selected_task = id;
            cx.notify();
        }
    }

    pub fn clock(&self) -> &Clock {
        &self.clock
    }

    pub fn place(&self) -> &str {
        &self.place
    }

    pub fn can_edit(&self) -> bool {
        self.can_edit
    }

    pub fn set_clock(&mut self, clock: Clock) {
        self.clock = clock;
    }

    pub fn set_can_edit(&mut self, can_edit: bool, cx: &mut Context<Self>) {
        self.can_edit = can_edit;
        cx.notify();
    }

    pub fn on_intent(&mut self, f: impl Fn(TimelineIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    /// Where the date picker's choices go (the List's `TaskEdit`s, one per task picked).
    pub fn on_edit(&mut self, f: impl Fn(crate::edit::TaskEdit, &mut Window, &mut App) + 'static) {
        self.on_edit = Some(Rc::new(f));
    }

    /// d: the due picker for these tasks (the List's choices), opened over the track.
    pub fn open_date_picker(&mut self, ids: Vec<String>, cx: &mut Context<Self>) {
        if ids.is_empty() {
            return;
        }
        self.date_picker = Some((ids, Rc::new(Cell::new(true))));
        cx.notify();
    }

    /// The tasks the open date picker is for.
    pub fn date_picker(&self) -> Option<&[String]> {
        self.date_picker.as_ref().map(|(ids, _)| ids.as_slice())
    }

    /// ⇧↓/↑: the cursor's task and the next (or previous) row's join the selection; the cursor moves.
    pub fn extend_selection(&mut self, step: i32, cx: &mut Context<Self>) {
        let n = self.items.len();
        let Some(i) = self
            .cursor
            .as_deref()
            .and_then(|c| self.items.iter().position(|it| it.key == c))
        else {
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
        cx.notify();
    }

    /// The date picker, when d opened one: the due menu of the first task, its choice made for each.
    fn date_menu(&self) -> Option<moduo_ui::gpui::AnyElement> {
        let (ids, request) = self.date_picker.clone()?;
        let on = self.on_edit.clone()?;
        let task = self
            .snapshot
            .tasks
            .iter()
            .find(|t| t.id == ids[0])
            .cloned()?;
        let clock = self.clock.clone();
        let fan: crate::edit::OnEdit = Rc::new(move |edit, w, cx| match edit {
            crate::edit::TaskEdit::Patch { change, .. } => {
                for id in &ids {
                    on(
                        crate::edit::TaskEdit::Patch {
                            id: id.clone(),
                            change: change.clone(),
                        },
                        w,
                        cx,
                    );
                }
            }
            other => on(other, w, cx),
        });
        Some(
            moduo_ui::primitives::DropdownMenu::new("timeline-date-picker", div(), move |_, _| {
                crate::date_pickers::due_menu(&task, &clock, &fan)
            })
            .toggle_on(request)
            .into_any_element(),
        )
    }

    /// Takes the keys (the owner focuses the Timeline when it opens).
    pub fn focus(&mut self, window: &mut Window, cx: &mut App) {
        self.focus_handle(cx).focus(window, cx);
    }

    /// Row elements built in the last frame.
    pub fn rows_built(&self) -> usize {
        self.built.get()
    }

    /// The rows the view shows now (folded rows left out).
    pub fn rows(&self) -> &[TimelineItem] {
        &self.items
    }

    /// The cursor's row key; None when nothing is selected.
    pub fn cursor(&self) -> Option<&str> {
        self.cursor.as_deref()
    }

    /// The selected task ids, in the order they were picked.
    pub fn selected(&self) -> Vec<String> {
        self.selected.clone()
    }

    pub fn zoom(&self) -> TimelineZoom {
        self.zoom
    }

    pub fn set_zoom(&mut self, zoom: TimelineZoom, cx: &mut Context<Self>) {
        self.zoom_to(zoom);
        cx.notify();
    }

    pub fn scroll_left(&self) -> f64 {
        self.scroll_left
    }

    pub fn set_scroll_left(&mut self, x: f64, cx: &mut Context<Self>) {
        self.scroll_left = x.max(0.0);
        self.pending_today = false;
        cx.notify();
    }

    pub fn name_column_shown(&self) -> bool {
        self.names_shown
    }

    pub(crate) fn today(&self) -> i64 {
        day_num_of_date(self.clock.now.date())
    }

    pub(crate) fn day_width(&self) -> f64 {
        self.zoom.day_width()
    }

    pub(crate) fn name_width(&self) -> Pixels {
        if self.names_shown {
            sp(70.)
        } else {
            Pixels::ZERO
        }
    }

    /// The track's width: measured once drawn, else the window less the name column.
    pub(crate) fn track_w(&self, window: &Window) -> f64 {
        let w = self.track_width.get();
        if w > 0.0 {
            return f64::from(w);
        }
        f64::from(f32::from(window.viewport_size().width - self.name_width()))
    }

    pub(crate) fn window_days(&self, track_w: f64) -> DayWindow {
        visible_days(self.range, self.day_width(), self.scroll_left, track_w)
    }

    pub(crate) fn focus_handle(&mut self, cx: &mut App) -> FocusHandle {
        self.focus.get_or_insert_with(|| cx.focus_handle()).clone()
    }

    pub(crate) fn emit(&self, intent: TimelineIntent, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_intent.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
    }

    /// Today a quarter of the way across.
    pub(crate) fn scroll_to_today(&mut self, track_w: f64) {
        // Whole pixels, as a browser's scrollLeft: today's line and pill land where React's do.
        self.scroll_left =
            scroll_left_for(self.range, self.day_width(), self.today(), track_w, 0.25).round();
    }

    /// A new zoom, holding Today (or the middle) still.
    pub(crate) fn zoom_to(&mut self, zoom: TimelineZoom) {
        if zoom == self.zoom {
            return;
        }
        let track_w = f64::from(self.track_width.get());
        let a = zoom_anchor(
            self.range,
            self.day_width(),
            self.scroll_left,
            track_w,
            self.today(),
            None,
        );
        self.zoom = zoom;
        self.scroll_left = ((a.day - self.range.start as f64) * zoom.day_width() - a.at).max(0.0);
    }

    pub(crate) fn step(&mut self, direction: i32) {
        self.zoom_to(step_zoom(self.zoom, direction));
    }

    pub(crate) fn rebuild(&mut self) {
        let snap = self.snapshot.clone();
        let tasks: Vec<Task> = crate::list::place_tasks(&snap, &self.place);
        let tz = self.clock.now.time_zone().clone();
        let today = self.today();
        let now = self.clock.now.timestamp();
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
            all_tasks: Some(snap.tasks.as_slice()),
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
        self.items = items;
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

    /// The x of a day's middle on the track, as drawn now.
    pub(crate) fn x_on_track(&self, day: i64) -> f64 {
        day_center_x(self.range, self.day_width(), day) - self.scroll_left
    }

    pub(crate) fn set_cursor_row(&mut self, key: Option<String>) {
        if let Some(k) = &key {
            self.seq += 1;
            self.scroll_to = Some((SharedString::from(k.clone()), self.seq));
        }
        self.cursor = key;
    }

    pub(crate) fn click_row(&mut self, key: String, window: &mut Window, cx: &mut Context<Self>) {
        self.focus(window, cx);
        self.cursor = Some(key);
        cx.notify();
    }
}

impl Render for TimelineView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.built.set(0);
        self.mark_rects.borrow_mut().clear();
        let track_w = self.track_w(window);
        if self.pending_today && track_w > 0.0 {
            self.scroll_to_today(track_w);
            // Held until the track has been measured: the fallback width is only a guess.
            self.pending_today = self.track_width.get() <= 0.0;
        }
        let focus = self.focus_handle(cx);
        let toolbar = self.toolbar(cx);
        let header = self.header(track_w, cx);
        let body = self.body(track_w, cx);
        let panel = self.no_date_panel(cx);
        let capture = self.drag_capture(window, cx);
        let root = div()
            .size_full()
            .flex()
            .flex_col()
            .key_context(KEY_CONTEXT)
            .on_mouse_move(cx.listener(|v, e, _, cx| v.drag_move(e, cx)))
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|v, e, w, cx| v.drag_up(e, w, cx)),
            )
            .child(toolbar)
            .children(self.date_menu())
            .child(
                findable(div().id("timeline").aria_label("Timeline"))
                    .key_context(TIMELINE_CONTEXT)
                    .track_focus(&focus)
                    .flex_1()
                    .min_h_0()
                    .flex()
                    .flex_col()
                    // Out to the centre's edges, under a hairline (`-mx-(--panel-inset) border-t`).
                    .mx(-theme::px(cx, Token::PanelInset))
                    .border_t_1()
                    .border_color(theme::color(cx, Token::Hairline))
                    .child(header)
                    .child(body),
            )
            .children(panel)
            .children(capture);
        self.with_actions(root, cx)
    }
}
