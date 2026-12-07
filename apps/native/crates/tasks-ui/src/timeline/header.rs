//! The Timeline's toolbar and time header (NV-14; `timeline-toolbar.tsx` :33-82,
//! `timeline-header.tsx` :102-207): "No date · n" on the left, Today and the zoom's segmented
//! control on the right; then two tiers (months over days) with the Today pill and the month
//! lines. What each says and where it sits on the track is worked out here; the drawing lays it
//! out with tokens.

use moduo_tasks_core::timeline::{
    bottom_tier, day_center_x, strong_lines, top_tier, x_of_day, HeaderCell, TimelineZoom,
    TIMELINE_ZOOMS,
};
use moduo_ui::rune::{self, El};

use super::TimelineState;
use crate::host::TasksHost;
use crate::ui::{Ctx, TasksUi};

/// `labelFits`: below this width (px) a cell's label would crowd its neighbours.
pub fn label_fits(text: &str, width: f64) -> bool {
    width >= text.chars().count() as f64 * 7. + 6.
}

/// A label placed on the track: its left x (scroll applied), its width, its words.
#[derive(Clone, Debug, PartialEq)]
pub struct TierLabel {
    pub x: f64,
    pub w: f64,
    pub text: Option<String>,
    pub today: bool,
    pub weekend: bool,
}

/// The zoom choices for the segmented control: value and label.
pub fn zoom_choices() -> Vec<(&'static str, &'static str)> {
    TIMELINE_ZOOMS
        .into_iter()
        .map(|z| (z.as_str(), z.label()))
        .collect()
}

impl TimelineState {
    /// The toolbar's "No date" button: its count words ("· 1"), when any task has no date.
    pub fn no_date_count(&self) -> Option<String> {
        (!self.undated.is_empty()).then(|| format!("· {}", self.undated.len()))
    }

    /// The zoom's label ("Month").
    pub fn zoom_label(&self) -> &'static str {
        self.zoom.label()
    }

    /// The segmented control picked a value ("week" …).
    pub fn pick_zoom(&mut self, value: &str, ctx: &Ctx) {
        if let Some(z) = TimelineZoom::parse(value) {
            self.set_zoom(z, ctx);
        }
    }

    /// Months (years at Year): each name sticks at the track's left edge while its month shows,
    /// short ("Oct") when the full name doesn't fit, left out when neither does.
    pub fn top_labels(&self, ctx: &Ctx) -> Vec<TierLabel> {
        let window = self.window_days();
        let first = window.from;
        let (range, dw, scroll) = (self.range, self.day_width(), self.scroll_left);
        top_tier(self.zoom, window, Self::today(ctx))
            .into_iter()
            .filter_map(|c: HeaderCell| {
                let width = (c.end - c.start + 1) as f64 * dw;
                let short: String = c.label.chars().take(3).collect();
                if !label_fits(&short, width) {
                    return None;
                }
                let text = if label_fits(&c.label, width) {
                    c.label.clone()
                } else {
                    short
                };
                let shown = if first <= c.start {
                    width
                } else {
                    ((c.end - first) as f64 * dw).max(0.)
                };
                if !label_fits(&text, shown) {
                    return None;
                }
                Some(TierLabel {
                    x: (x_of_day(range, dw, c.start) - scroll).max(0.),
                    w: width,
                    text: Some(text),
                    today: c.today,
                    weekend: c.weekend,
                })
            })
            .collect()
    }

    /// Days, weeks or months, each centred in its cell (no label where it doesn't fit).
    pub fn bottom_labels(&self, ctx: &Ctx) -> Vec<TierLabel> {
        let (range, dw, scroll) = (self.range, self.day_width(), self.scroll_left);
        bottom_tier(self.zoom, self.window_days(), Self::today(ctx), 1)
            .into_iter()
            .map(|c| {
                let w = (c.end - c.start + 1) as f64 * dw;
                TierLabel {
                    x: x_of_day(range, dw, c.start) - scroll,
                    w,
                    text: label_fits(&c.label, w).then_some(c.label),
                    today: c.today,
                    weekend: c.weekend,
                }
            })
            .collect()
    }

    /// The month (year) lines' xs on the track.
    pub fn strong_line_xs(&self) -> Vec<f64> {
        let (range, dw, scroll) = (self.range, self.day_width(), self.scroll_left);
        strong_lines(self.zoom, self.window_days())
            .into_iter()
            .map(|d| x_of_day(range, dw, d) - scroll)
            .collect()
    }

    /// Today's middle on the track (the pill and the line).
    pub fn today_x(&self, ctx: &Ctx) -> f64 {
        day_center_x(self.range, self.day_width(), Self::today(ctx)) - self.scroll_left
    }
}

/// The toolbar: "No date · n" (`toggle_no_date`), Today (`scroll_to_today`), the zoom
/// (`pick_zoom`).
pub fn toolbar_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `timeline_header.rs` `fn toolbar`).
    rune::text("toolbar")
}

/// The two tiers, the Today pill, the name column's corner and the month lines; reports the
/// track's width (`set_track_width`).
pub fn header_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `timeline_header.rs` `fn header`, `top_tier_el`,
    // `bottom_tier_el`).
    rune::text("header")
}
