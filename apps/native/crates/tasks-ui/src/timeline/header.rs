//! The Timeline's toolbar and time header (NV-14; `timeline-toolbar.tsx` :33-82,
//! `timeline-header.tsx` :102-207): "No date · n" on the left, Today and the zoom's segmented
//! control on the right; then two tiers (months over days) with the Today pill and the month
//! lines. What each says and where it sits on the track is worked out here; the drawing lays it
//! out with tokens.

use moduo_tasks_core::timeline::{
    bottom_tier, day_center_x, strong_lines, top_tier, x_of_day, HeaderCell, TimelineZoom,
    TIMELINE_ZOOMS,
};
use moduo_tokens::Token;
use moduo_ui::primitives::{Button, ButtonSize, ButtonVariant, SegmentedControl, SegmentedSize};
use moduo_ui::rune::{self, El};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme, IconName};

use super::TimelineState;
use crate::host::{on, TasksHost};
use crate::ui::{Ctx, TasksUi};

/// A hairline: the 1 px of CSS's `border` and `w-px`.
pub fn hairline() -> f32 {
    1.0 // design-literal: a hairline is one CSS pixel, as `border` and `w-px`
}

/// The name column's width (`w-70`, 280 px), or nothing while it is hidden (⇧[).
pub fn name_width(t: &TimelineState) -> f32 {
    if t.name_column_shown() {
        sp(70.0)
    } else {
        0.0
    }
}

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

/// The toolbar (`-mt-1 mb-2 flex items-center gap-1.5`): "No date · n" (`toggle_no_date`) on
/// the left, Today (`scroll_to_today`) and the zoom (`pick_zoom`) on the right.
pub fn toolbar_view<S: TasksHost>(t: &TasksUi) -> El {
    let tl = &t.timeline;
    let no_date = tl.no_date_count().map(|count| {
        Button::new("No date")
            .key("timeline-no-date")
            .icon(IconName::CalendarOff)
            .count(count)
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            .compact(true)
            .pressed(tl.no_date_open())
            .tooltip("Show the tasks with no date")
            .on_press(on::<S>(|t| t.timeline.toggle_no_date()))
            .build()
    });
    let today = Button::new("Today")
        .key("timeline-today-button")
        .variant(ButtonVariant::Ghost)
        .size(ButtonSize::Sm)
        .tooltip("Go to today")
        .hint("T")
        .on_press(on::<S>(|t| {
            let ctx = &t.ctx;
            t.timeline.scroll_to_today(ctx);
        }))
        .build();
    let mut zoom = SegmentedControl::new("timeline-zoom-control", tl.zoom().as_str())
        .size(SegmentedSize::Sm)
        .on_change(|s: &mut S, value: &str| {
            let value = value.to_string();
            on::<S>(move |t| {
                let ctx = &t.ctx;
                t.timeline.pick_zoom(&value, ctx);
            })(s)
        });
    for (value, label) in zoom_choices() {
        zoom = zoom.item(value, label);
    }
    rune::row()
        .key("timeline-toolbar")
        .w_full()
        .items_center()
        .gap(sp(1.5))
        .mt(-sp(1.0))
        .mb(sp(2.0))
        .children(no_date)
        .child(rune::el().grow(1.0))
        .child(today)
        .child(
            rune::row()
                .key("timeline-zoom")
                .label(tl.zoom_label())
                .child(zoom.build()),
        )
}

/// A label stretched over the tier's height from `x`, `w` wide (or as wide as its words).
fn at_x(x: f64, w: Option<f64>) -> El {
    let el = rune::row()
        .pin(Some(x as f32), Some(0.0), None, Some(0.0))
        .items_center();
    match w {
        Some(w) => el.w(w as f32).justify_center(),
        None => el,
    }
}

/// The two tiers, the Today pill, the name column's corner and the month lines; reports the
/// track's width (`set_track_width`).
pub fn header_view<S: TasksHost>(t: &TasksUi) -> El {
    let tl = &t.timeline;
    let tier_h = theme::px(Token::CtrlHXs);
    let muted = Token::MutedForeground;
    let top: Vec<El> = tl
        .top_labels(&t.ctx)
        .into_iter()
        .filter_map(|l| {
            let words = l.text?;
            Some(at_x(l.x, None).pl(sp(2.0)).child(text::styled(
                words,
                text::font(Family::Sans, Token::TextXs, Token::FontWeightMedium),
                muted,
            )))
        })
        .collect();
    let pill = rune::row()
        .key("timeline-today-pill")
        .label("Today")
        .pin(Some(tl.today_x(&t.ctx) as f32), Some(sp(1.0)), None, None)
        .w(0.0)
        .h(sp(4.0))
        .justify_center()
        .child(
            rune::row()
                .h(sp(4.0))
                .items_center()
                .px(sp(1.5))
                .radius(sp(2.0))
                .fill(theme::c(Token::Primary))
                .child(text::styled(
                    "Today",
                    text::font(Family::Sans, Token::Text2xs, Token::FontWeightMedium),
                    Token::PrimaryForeground,
                )),
        );
    let top = rune::el()
        .key("timeline-tier-top")
        .label("Months")
        .w_full()
        .h(tier_h)
        .children(top)
        .child(pill);
    let bottom: Vec<El> = tl
        .bottom_labels(&t.ctx)
        .into_iter()
        .map(|l| {
            let (weight, tone) = if l.today {
                (Token::FontWeightSemibold, Token::Foreground)
            } else if l.weekend {
                (Token::FontWeightRegular, Token::SubtleForeground)
            } else {
                (Token::FontWeightRegular, muted)
            };
            let cell = at_x(l.x, Some(l.w));
            match l.text {
                Some(words) => cell.child(text::styled(
                    words,
                    text::font(Family::Sans, Token::Text2xs, weight).features("'tnum' 1"),
                    tone,
                )),
                None => cell,
            }
        })
        .collect();
    let bottom = rune::el()
        .key("timeline-tier-bottom")
        .label("Days")
        .w_full()
        .h(tier_h)
        .children(bottom);
    let strong = theme::c(Token::TimelineGridStrong);
    let lines: Vec<El> = tl
        .strong_line_xs()
        .into_iter()
        .map(|x| {
            rune::el()
                .pin(Some(x as f32), Some(0.0), None, Some(0.0))
                .w(hairline())
                .fill(strong)
        })
        .collect();
    let names = tl.name_column_shown().then(|| {
        rune::el()
            .key("timeline-names")
            .label("Name")
            .w(name_width(tl))
            .fill(theme::c(Token::Card))
            .border_sides([0.0, hairline(), 0.0, 0.0], theme::c(Token::Hairline))
    });
    let track = rune::col()
        .key("timeline-header-track")
        .grow(1.0)
        .min_w(0.0)
        .clip_soft(0.0)
        .on_layout(|s: &mut S, r: [f32; 4]| {
            let w = f64::from(r[2]);
            on::<S>(move |t| {
                if (t.timeline.track_width() - w).abs() > 0.5 {
                    let ctx = &t.ctx;
                    t.timeline.set_track_width(w, ctx);
                }
            })(s)
        })
        .child(top)
        .child(bottom)
        .children(lines);
    rune::row()
        .key("timeline-header")
        .w_full()
        .fill(theme::c(Token::Card))
        .children(names)
        .child(track)
}
