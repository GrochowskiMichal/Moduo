//! The Timeline's rows (NT-46, NV-14; `timeline-row.tsx` :208-513, `timeline-marks.tsx`,
//! `timeline-canvas-parts.tsx` :20-45, `timeline-no-date-panel.tsx`): one grid under every row
//! (day lines, weekends, month lines, today), then rows of a sticky name cell and a track cell
//! with the row's marks. What each row draws is decided here; the drawing lays it out.
//!
//! The traps: marks are elements keyed `timeline-mark-<taskId>` (a press calls `press`, a click
//! `click_mark`), the grid is paint worked out for the visible days; header rows (area, group,
//! section) are `--row-h-sm`, the rest `--row-h`.

use moduo_tasks_core::timeline::{
    grid_unit, strong_lines, week_start_of, weekday_of, x_of_day, GridUnit, PointKind, TimelineZoom,
};
use moduo_ui::rune::{self, El};

use super::{TimelineItem, TimelineItemKind, TimelineState};
use crate::host::TasksHost;
use crate::ui::{Ctx, TasksUi};

/// An area, a group or a section: a shorter row (`--row-h-sm`).
pub fn is_header(kind: TimelineItemKind) -> bool {
    matches!(
        kind,
        TimelineItemKind::Area | TimelineItemKind::Group | TimelineItemKind::Section
    )
}

/// `indentOf`, in 4px steps: one step per level; tasks line up with their header's name.
pub fn indent_steps(it: &TimelineItem) -> f32 {
    match it.kind {
        TimelineItemKind::Area => 4.,
        TimelineItemKind::Group => 3.,
        TimelineItemKind::Task => (7. + (it.depth as f32 - 1.) * 4.).max(3.),
        TimelineItemKind::Project | TimelineItemKind::Section => 2. + it.depth as f32 * 4.,
    }
}

/// How a row is tinted: picked (in the selection, or the page's task), the cursor's, or none.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RowTint {
    Selected,
    Active,
    None,
}

/// How a point is filled (`timeline-marks.tsx`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MarkLook {
    /// Closed: the card's fill, a subtle edge.
    Closed,
    /// A work session: the card's fill, a muted edge.
    Session,
    /// In the selection or the page's task: the foreground, with the outline ring.
    Chosen,
    Late,
    Plain,
}

/// The grid under the rows: line xs (strong or not) and weekend xs, on the track.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct GridPaint {
    pub lines: Vec<(f64, bool)>,
    pub weekends: Vec<f64>,
    /// A weekend's width (two days).
    pub weekend_w: f64,
}

impl TimelineState {
    /// A row's tint.
    pub fn row_tint(&self, it: &TimelineItem, ctx: &Ctx) -> RowTint {
        let picked = it
            .task_id
            .as_ref()
            .is_some_and(|t| self.selected.contains(t) || ctx.cursor.as_ref() == Some(t));
        if picked {
            RowTint::Selected
        } else if self.cursor.as_deref() == Some(it.key.as_str()) {
            RowTint::Active
        } else {
            RowTint::None
        }
    }

    /// A task's point: how it looks.
    pub fn mark_look(&self, it: &TimelineItem, ctx: &Ctx) -> Option<MarkLook> {
        let p = it.point?;
        let id = it.task_id.as_ref()?;
        let chosen = ctx.cursor.as_ref() == Some(id) || self.selected.contains(id);
        Some(if p.closed {
            MarkLook::Closed
        } else if p.kind == PointKind::Session {
            MarkLook::Session
        } else if chosen {
            MarkLook::Chosen
        } else if p.late {
            MarkLook::Late
        } else {
            MarkLook::Plain
        })
    }

    /// The rows as drawn now: marks and bands where a drag in progress has them.
    pub fn drawn_rows(&self) -> Vec<TimelineItem> {
        self.items
            .iter()
            .map(|it| {
                let mut it = it.clone();
                if let (Some(pt), Some(id)) = (it.point.as_mut(), it.task_id.as_ref()) {
                    pt.day = self.preview_day(id, pt.day);
                }
                if it.target.is_some() {
                    it.band = it.band.map(|b| self.preview_span(it.target.as_ref(), b));
                }
                it
            })
            .collect()
    }

    /// The grid for the visible days.
    pub fn grid_paint(&self) -> GridPaint {
        let window = self.window_days();
        let dw = self.day_width();
        let x = |d: i64| x_of_day(self.range, dw, d) - self.scroll_left;
        let mut lines = Vec::new();
        let mut weekends = Vec::new();
        match grid_unit(self.zoom) {
            GridUnit::Day => {
                for d in window.from..=window.to {
                    lines.push((x(d), false));
                    if weekday_of(d) == 6 && self.zoom != TimelineZoom::Year {
                        weekends.push(x(d));
                    }
                }
                // A Sunday at the left edge still shows its weekend.
                if weekday_of(window.from) == 0 {
                    weekends.push(x(window.from - 1));
                }
            }
            GridUnit::Week => {
                let mut d = week_start_of(window.from, 1);
                while d <= window.to {
                    lines.push((x(d), false));
                    d += 7;
                }
            }
            GridUnit::Month => {}
        }
        lines.extend(
            strong_lines(self.zoom, window)
                .iter()
                .map(|d| (x(*d), true)),
        );
        GridPaint {
            lines,
            weekends,
            weekend_w: dw * 2.0,
        }
    }
}

/// The whole Timeline: toolbar, the date picker, header, body, no-date panel and the drag layer
/// (`.on_key(on_key::<S>(TIMELINE_SCOPES))`).
pub fn timeline_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `timeline_view.rs` `impl Render for TimelineView`, `date_menu`).
    rune::text("timeline")
}

/// The rows: the grid, today's line, the dependency lines and one virtual row per item.
pub fn body_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `timeline_track.rs` `fn body`, `name_cell`, `band_element`,
    // `timeline_drag.rs` `deps_layer`, `track_measure`).
    rune::text("rows")
}

/// The no-date panel: each task a press away from a drag (`TimelineGrab::Undated`).
pub fn no_date_panel_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `timeline_track.rs` `fn no_date_panel`).
    rune::text("no date")
}

/// While dragging, a layer over the window takes the pointer (`drag_move`, `drag_up`).
pub fn drag_capture_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `timeline_drag.rs` `fn drag_capture`).
    rune::text("")
}
