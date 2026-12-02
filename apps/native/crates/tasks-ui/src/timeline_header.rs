//! The Timeline's toolbar and time header (NV-14; `timeline-toolbar.tsx` :33-82,
//! `timeline-header.tsx` :102-207): "No date · n" on the left, Today and the zoom's segmented
//! control on the right; then two `--ctrl-h-xs` tiers (months over days) with the Today pill, the
//! name column's corner and the month lines.

use moduo_tasks_core::timeline::{
    bottom_tier, day_center_x, strong_lines, top_tier, x_of_day, HeaderCell, TimelineZoom,
    TIMELINE_ZOOMS,
};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{canvas, div, prelude::*, AnyElement, Context, SharedString};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{Button, ButtonSize, ButtonVariant, SegmentedControl, SegmentedSize};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use crate::timeline_view::TimelineView;

pub(crate) fn pxf(x: f64) -> moduo_ui::gpui::Pixels {
    moduo_ui::gpui::Pixels::from(x as f32)
}

/// A hairline: the 1 px of CSS's `border` and `w-px`.
pub(crate) fn hairline() -> moduo_ui::gpui::Pixels {
    moduo_ui::gpui::px(1.) // design-literal: a hairline is one CSS pixel, as `border` and `w-px`
}

/// `labelFits`: below this width a cell's label would crowd its neighbours.
fn label_fits(text: &str, width: f64) -> bool {
    width >= text.chars().count() as f64 * 7. + 6.
}

impl TimelineView {
    pub(crate) fn toolbar(&self, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity().downgrade();
        let no_date = (!self.undated.is_empty()).then(|| {
            let me = me.clone();
            Button::new("timeline-no-date", "No date")
                .leading(IconName::CalendarOff)
                .count(format!("· {}", self.undated.len()))
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .compact(true)
                .pressed(self.no_date_open)
                .tooltip("Show the tasks with no date")
                .on_click(move |_, cx| {
                    me.update(cx, |v, cx| {
                        v.no_date_open = !v.no_date_open;
                        cx.notify();
                    })
                    .ok();
                })
        });
        let today = {
            let me = me.clone();
            Button::new("timeline-today-button", "Today")
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .tooltip("Go to today")
                .hint("T")
                .on_click(move |w, cx| {
                    me.update(cx, |v, cx| {
                        let tw = v.track_w(w);
                        v.scroll_to_today(tw);
                        cx.notify();
                    })
                    .ok();
                })
        };
        let mut zoom = SegmentedControl::new("timeline-zoom-control", self.zoom.as_str())
            .size(SegmentedSize::Sm)
            .on_change(move |value, _, cx| {
                if let Some(z) = TimelineZoom::parse(value) {
                    me.update(cx, |v, cx| v.set_zoom(z, cx)).ok();
                }
            });
        for z in TIMELINE_ZOOMS {
            zoom = zoom.item(z.as_str(), z.label());
        }
        // `-mt-1 mb-2 flex shrink-0 items-center gap-1.5`.
        div()
            .flex()
            .flex_none()
            .items_center()
            .gap(sp(1.5))
            .mt(-sp(1.))
            .mb(sp(2.))
            .children(no_date)
            .child(div().flex_1())
            .child(today)
            .child(
                findable(
                    div()
                        .id("timeline-zoom")
                        .aria_label(SharedString::from(self.zoom.label())),
                )
                .child(zoom),
            )
            .into_any_element()
    }

    pub(crate) fn header(&self, track_w: f64, cx: &mut Context<Self>) -> AnyElement {
        let window = self.window_days(track_w);
        let today = self.today();
        let top = top_tier(self.zoom, window, today);
        let bottom = bottom_tier(self.zoom, window, today, 1);
        let width = self.track_width.clone();
        let measure = canvas(
            move |b, window, _| {
                let w = f32::from(b.size.width);
                if w != width.get() {
                    width.set(w);
                    window.refresh();
                }
            },
            |_, _, _, _| {},
        )
        .absolute()
        .inset_0()
        .size_full();
        let card = theme::color(cx, Token::Card);
        let hairline = theme::color(cx, Token::Hairline);
        let hair = crate::timeline_header::hairline();
        let strong = theme::color(cx, Token::TimelineGridStrong);
        let (range, dw, scroll) = (self.range, self.day_width(), self.scroll_left);
        let lines: Vec<AnyElement> = strong_lines(self.zoom, window)
            .into_iter()
            .map(|d| {
                div()
                    .absolute()
                    .top_0()
                    .bottom_0()
                    .left(pxf(x_of_day(range, dw, d) - scroll))
                    .w(hair)
                    .bg(strong)
                    .into_any_element()
            })
            .collect();
        let today_x = day_center_x(range, dw, today) - scroll;
        let pill = findable(div().id("timeline-today-pill").aria_label("Today"))
            .absolute()
            .top(sp(1.))
            .h(sp(4.))
            .left(pxf(today_x))
            .flex()
            .justify_center()
            .w_0()
            .child(
                text::font(
                    div(),
                    Family::Sans,
                    Token::Text2xs,
                    Token::FontWeightMedium,
                    cx,
                )
                .flex_none()
                .h(sp(4.))
                .flex()
                .items_center()
                .px(sp(1.5))
                .rounded_full()
                .whitespace_nowrap()
                .bg(theme::color(cx, Token::Primary))
                .text_color(theme::color(cx, Token::PrimaryForeground))
                .child("Today"),
            );
        let top = self.top_tier_el(top, window.from, pill.into_any_element(), cx);
        let bottom = self.bottom_tier_el(bottom, cx);
        div()
            .flex()
            .flex_none()
            .bg(card)
            .children(self.names_shown.then(|| {
                findable(div().id("timeline-names").aria_label("Name"))
                    .w(self.name_width())
                    .flex_none()
                    .bg(card)
                    .border_r(hair)
                    .border_color(hairline)
            }))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .relative()
                    .overflow_hidden()
                    .flex()
                    .flex_col()
                    .child(measure)
                    .child(top)
                    .child(bottom)
                    .children(lines),
            )
            .into_any_element()
    }

    /// Months (years at Year): each name sticks at the name column's edge while its month shows.
    fn top_tier_el(
        &self,
        cells: Vec<HeaderCell>,
        first: i64,
        pill: AnyElement,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let (range, dw, scroll) = (self.range, self.day_width(), self.scroll_left);
        let labels: Vec<AnyElement> = cells
            .into_iter()
            .filter_map(|c| {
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
                let left = (x_of_day(range, dw, c.start) - scroll).max(0.);
                Some(
                    text::font(
                        div(),
                        Family::Sans,
                        Token::TextXs,
                        Token::FontWeightMedium,
                        cx,
                    )
                    .absolute()
                    .top_0()
                    .bottom_0()
                    .left(pxf(left))
                    .flex()
                    .items_center()
                    .pl(sp(2.))
                    .whitespace_nowrap()
                    .text_color(muted)
                    .child(text)
                    .into_any_element(),
                )
            })
            .collect();
        findable(div().id("timeline-tier-top").aria_label("Months"))
            .relative()
            .flex_none()
            .h(theme::px(cx, Token::CtrlHXs))
            .children(labels)
            .child(pill)
            .into_any_element()
    }

    /// Days, weeks or months, centred in their cells.
    fn bottom_tier_el(&self, cells: Vec<HeaderCell>, cx: &mut Context<Self>) -> AnyElement {
        let fg = theme::color(cx, Token::Foreground);
        let muted = theme::color(cx, Token::MutedForeground);
        let subtle = theme::color(cx, Token::SubtleForeground);
        let (range, dw, scroll) = (self.range, self.day_width(), self.scroll_left);
        let faces = [
            crate::timeline_track::Face::of(Token::Text2xs, Token::FontWeightRegular, cx),
            crate::timeline_track::Face::of(Token::Text2xs, Token::FontWeightSemibold, cx),
        ];
        let cells: Vec<AnyElement> = cells
            .into_iter()
            .map(|c| {
                let x = x_of_day(range, dw, c.start) - scroll;
                let w = (c.end - c.start + 1) as f64 * dw;
                let (face, color) = if c.today {
                    (&faces[1], fg)
                } else if c.weekend {
                    (&faces[0], subtle)
                } else {
                    (&faces[0], muted)
                };
                let fits = label_fits(&c.label, w);
                text::tabular(face.apply(div()))
                    .absolute()
                    .top_0()
                    .bottom_0()
                    .left(pxf(x))
                    .w(pxf(w))
                    .flex()
                    .items_center()
                    .justify_center()
                    .whitespace_nowrap()
                    .text_color(color)
                    .when(fits, |d| d.child(c.label))
                    .into_any_element()
            })
            .collect();
        findable(div().id("timeline-tier-bottom").aria_label("Days"))
            .relative()
            .flex_none()
            .h(theme::px(cx, Token::CtrlHXs))
            .children(cells)
            .into_any_element()
    }
}
