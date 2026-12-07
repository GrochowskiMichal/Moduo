//! The month grid (`calendar.tsx`, react-day-picker): six weeks starting on the region's day. The
//! selected day is the accent fill; today is a quiet ring; days outside the month are muted. Arrows
//! move by day and week, PageUp and PageDown by month, Home and End to the week's ends, Enter picks.

use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    div, prelude::*, App, ElementId, FocusHandle, KeyDownEvent, MouseButton, Role, SharedString,
    Window,
};
use jiff::civil::Date;
use jiff::ToSpan;
use moduo_tokens::Token;

use super::pressable::pressable;
use crate::dates::{grid_start, month_name, spoken_day, weekday_name};
use crate::icon::{Icon, IconName, IconSize};
use crate::region::time_region;
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

type OnSelect = Rc<dyn Fn(Date, &mut Window, &mut App)>;

/// What a calendar keeps between frames: the day the keys move and the month shown.
pub struct CalendarState {
    cursor: Option<Date>,
    focus: FocusHandle,
    focused_once: bool,
}

#[derive(IntoElement)]
pub struct Calendar {
    id: SharedString,
    selected: Option<Date>,
    today: Option<Date>,
    autofocus: bool,
    on_select: Option<OnSelect>,
}

impl Calendar {
    pub fn new(id: impl Into<SharedString>, selected: Option<Date>) -> Self {
        Self {
            id: id.into(),
            selected,
            today: None,
            autofocus: false,
            on_select: None,
        }
    }

    /// The day drawn as today (the device's by default).
    pub fn today(mut self, today: Date) -> Self {
        self.today = Some(today);
        self
    }

    /// Takes focus when it first shows (inside a picker).
    pub fn autofocus(mut self, on: bool) -> Self {
        self.autofocus = on;
        self
    }

    pub fn on_select(mut self, f: impl Fn(Date, &mut Window, &mut App) + 'static) -> Self {
        self.on_select = Some(Rc::new(f));
        self
    }
}

/// Today on this device.
pub fn device_today() -> Date {
    crate::clock::now().date()
}

fn step(d: Date, key: &str, week_start: u8) -> Option<Date> {
    let wd = crate::dates::weekday_index(d);
    let into_week = i64::from((wd + 7 - week_start % 7) % 7);
    match key {
        "left" => d.checked_sub(1.day()).ok(),
        "right" => d.checked_add(1.day()).ok(),
        "up" => d.checked_sub(7.days()).ok(),
        "down" => d.checked_add(7.days()).ok(),
        "pageup" => d.checked_sub(1.month()).ok(),
        "pagedown" => d.checked_add(1.month()).ok(),
        "home" => d.checked_sub(into_week.days()).ok(),
        "end" => d.checked_add((6 - into_week).days()).ok(),
        _ => None,
    }
}

impl RenderOnce for Calendar {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let today = self.today.unwrap_or_else(device_today);
        let state = window.use_keyed_state(
            ElementId::Name(format!("{}-state", self.id).into()),
            cx,
            |_, cx| CalendarState {
                cursor: None,
                focus: cx.focus_handle(),
                focused_once: false,
            },
        );
        let (cursor, focus) = state.update(cx, |s, _| {
            let c = *s.cursor.get_or_insert(self.selected.unwrap_or(today));
            (c, s.focus.clone())
        });
        if self.autofocus && !state.read(cx).focused_once {
            state.update(cx, |s, _| s.focused_once = true);
            focus.focus(window, cx);
        }
        let region = time_region(cx);
        let month = cursor.first_of_month();
        let start = grid_start(month, region.week_start);
        let focused = focus.is_focused(window);

        let keys_state = state.clone();
        let keys_select = self.on_select.clone();
        let week_start = region.week_start;
        let press_focus = focus.clone();
        let mut root = div()
            .id(ElementId::Name(self.id.clone()))
            .test_support()
            .role(Role::Grid)
            .track_focus(&focus)
            .flex()
            .flex_col()
            .gap(sp(3.))
            .p(sp(3.))
            .on_mouse_down(MouseButton::Left, move |_, window, cx| {
                press_focus.focus(window, cx)
            })
            .on_key_down(move |e: &KeyDownEvent, window, cx| {
                if e.keystroke.modifiers.modified() {
                    return;
                }
                let key = e.keystroke.key.as_str();
                let at = keys_state.read(cx).cursor.unwrap_or(today);
                if key == "enter" || key == "space" {
                    cx.stop_propagation();
                    if let Some(f) = &keys_select {
                        f(at, window, cx);
                    }
                    return;
                }
                if let Some(next) = step(at, key, week_start) {
                    cx.stop_propagation();
                    keys_state.update(cx, |s, cx| {
                        s.cursor = Some(next);
                        cx.notify();
                    });
                    window.refresh();
                }
            });
        root = crate::focus::ring(root.tab_index(0), cx);

        let nav =
            |dir: &'static str, icon: IconName, delta: i64, window: &mut Window, cx: &mut App| {
                let st = state.clone();
                let (el, _) = pressable(
                    ElementId::Name(format!("{}-{dir}", self.id).into()),
                    false,
                    Some(Rc::new(move |window: &mut Window, cx: &mut App| {
                        st.update(cx, |s, cx| {
                            s.cursor = s.cursor.and_then(|d| d.checked_add(delta.months()).ok());
                            cx.notify();
                        });
                        window.refresh();
                    })),
                    window,
                    cx,
                );
                let hover = theme::color(cx, Token::StateHover);
                el.aria_label(if delta < 0 {
                    "Previous month"
                } else {
                    "Next month"
                })
                .size(sp(7.))
                .flex()
                .items_center()
                .justify_center()
                .rounded(theme::px(cx, Token::RadiusMd))
                .text_color(theme::color(cx, Token::MutedForeground))
                .hover(move |s| s.bg(hover))
                .child(Icon::new(icon).size(IconSize::Sm))
            };
        let caption_text: SharedString =
            format!("{} {}", month_name(month.month()), month.year()).into();
        // The nav overlays the caption row `px-1` in from its ends (`nav` in `calendar.tsx`).
        let caption = div()
            .h(sp(7.))
            .px(sp(1.))
            .flex()
            .items_center()
            .justify_between()
            .child(nav("prev", IconName::ChevronLeft, -1, window, cx))
            .child(
                text::font(
                    div()
                        .id(ElementId::Name(format!("{}-caption", self.id).into()))
                        .test_support()
                        .aria_label(caption_text.clone()),
                    Family::Display,
                    Token::TextSm,
                    Token::FontWeightMedium,
                    cx,
                )
                .text_color(theme::color(cx, Token::Foreground))
                .child(caption_text),
            )
            .child(nav("next", IconName::ChevronRight, 1, window, cx));

        // The weekdays' line is 16.5 px; Chromium paints every edge under it snapped to a whole
        // pixel, the half rounded up, so the weeks, the separator and the panel's foot all sit
        // half a pixel lower than the layout says. The row takes the whole pixel itself.
        let heads_h = {
            let line = f32::from(theme::px(cx, Token::Text2xs))
                * text::companion_leading(Token::Text2xs, theme::tokens(cx));
            gpui_kit::Pixels::from((line + 0.5).floor())
        };
        let mut heads = div().flex().h(heads_h).gap(sp(0.5));
        for i in 0..7u8 {
            let name: SharedString = weekday_name(week_start + i)[..2].to_string().into();
            heads = heads.child(
                text::font(
                    div()
                        .id(ElementId::Name(format!("{}-wd-{i}", self.id).into()))
                        .test_support()
                        .aria_label(name.clone())
                        .w(sp(8.))
                        .flex()
                        .justify_center(),
                    Family::Sans,
                    Token::Text2xs,
                    Token::FontWeightRegular,
                    cx,
                )
                .text_color(theme::color(cx, Token::MutedForeground))
                .child(name),
            );
        }

        let mut weeks = div().flex().flex_col().gap(sp(1.));
        // As many weeks as the month spans (react-day-picker without `fixedWeeks`).
        let last = month.last_of_month();
        let span = (last - start).get_days() + 1;
        let rows = (span + 6) / 7;
        for w in 0..rows {
            let mut row = div().flex().gap(sp(0.5));
            for d in 0..7 {
                let n = w * 7 + d;
                let Ok(day) = start.checked_add(i64::from(n).days()) else {
                    continue;
                };
                let selected = self.selected == Some(day);
                let outside = day.month() != month.month();
                let is_cursor = focused && day == cursor;
                let pick = self.on_select.clone();
                let st = state.clone();
                let hover = theme::color(cx, Token::StateHover);
                let cell = div()
                    .id(ElementId::Name(format!("{}-cell-{n}", self.id).into()))
                    .test_support()
                    .role(Role::GridCell)
                    .aria_label(SharedString::from(spoken_day(day)))
                    .aria_selected(selected)
                    .size(sp(8.))
                    .flex()
                    .items_center()
                    .justify_center()
                    .rounded(theme::px(cx, Token::RadiusMd))
                    .text_color(if selected {
                        theme::color(cx, Token::PrimaryForeground)
                    } else if outside {
                        theme::color(cx, Token::SubtleForeground)
                    } else {
                        theme::color(cx, Token::Foreground)
                    })
                    .when(selected, |el| el.bg(theme::color(cx, Token::Primary)))
                    .when(!selected, |el| el.hover(move |s| s.bg(hover)))
                    // `today: [&>button]:ring-1 ring-ring`: a pixel outside the day's 32 px, its
                    // corners a pixel rounder (a spread shadow; GPUI fills under an outer one).
                    .when(day == today && !selected, |el| {
                        let ring = gpui_kit::px(1.); // design-literal: ring-1 is one pixel
                        el.relative().child(
                            div()
                                .absolute()
                                .top(-ring)
                                .left(-ring)
                                .right(-ring)
                                .bottom(-ring)
                                .border_1()
                                .border_color(theme::color(cx, Token::Ring))
                                .rounded(theme::px(cx, Token::RadiusMd) + ring),
                        )
                    })
                    .when(is_cursor && !selected, |el| {
                        el.bg(theme::color(cx, Token::StateActive))
                    })
                    .when(is_cursor, |el| {
                        el.shadow(vec![crate::focus::ring_shadow(cx)])
                    })
                    .on_click(move |_, window, cx| {
                        st.update(cx, |s, cx| {
                            s.cursor = Some(day);
                            cx.notify();
                        });
                        if let Some(f) = &pick {
                            f(day, window, cx);
                        }
                    })
                    .child(day.day().to_string());
                row = row.child(text::font(
                    cell,
                    Family::Sans,
                    Token::TextSm,
                    Token::FontWeightRegular,
                    cx,
                ));
            }
            weeks = weeks.child(row);
        }
        // The grid (`month_grid`): the weekdays, then each week `mt-1` under the one before.
        root.child(caption).child(
            div()
                .flex()
                .flex_col()
                .gap(sp(1.))
                .child(heads)
                .child(weeks),
        )
    }
}
