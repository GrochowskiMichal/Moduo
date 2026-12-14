//! The month grid (`calendar.tsx`, react-day-picker): six weeks starting on the region's day. The
//! selected day is the accent fill; today is a quiet ring; days outside the month are muted. Arrows
//! move by day and week, PageUp and PageDown by month, Home and End to the week's ends, Enter picks.

use std::rc::Rc;

use jiff::civil::Date;
use jiff::ToSpan;
use moduo_tokens::Token;
use rune::{col, el, row, El, Key, KeyEvent, Shadow, Tx};

use crate::dates::{grid_start, month_name, spoken_day, weekday_index, weekday_name};
use crate::focus;
use crate::icon::{icon_in, IconName, IconSize};
use crate::region::time_region;
use crate::space::sp;
use crate::style::{self, Tone};
use crate::text::{self, Family};
use crate::theme::{self, c};

/// What a calendar keeps between frames: the day the keys move (and so the month shown), and
/// whether the grid has keyboard focus. The owner keeps one in its state per calendar.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct CalendarState {
    /// The keyboard's day; `None` until the grid is first drawn or moved (the selected day, else
    /// today).
    pub cursor: Option<Date>,
    /// Whether the grid holds focus (the cursor day is drawn only then).
    pub focused: bool,
}

impl CalendarState {
    /// The day the keys move from: the cursor, else the selected day, else today.
    pub fn at(&self, selected: Option<Date>, today: Date) -> Date {
        self.cursor.or(selected).unwrap_or(today)
    }
}

type Lens<S> = Rc<dyn Fn(&mut S) -> &mut CalendarState>;
type OnSelect<S> = Rc<dyn Fn(&mut S, Date, &mut Tx)>;

/// The month grid. Controlled: the owner holds the selected day and a [`CalendarState`], and
/// hears each pick through [`Calendar::on_select`].
pub struct Calendar<S> {
    id: String,
    selected: Option<Date>,
    state: CalendarState,
    lens: Lens<S>,
    today: Option<Date>,
    autofocus: bool,
    on_select: Option<OnSelect<S>>,
}

/// Today on this device (or the frozen clock's day).
pub fn device_today() -> Date {
    crate::clock::now().date()
}

/// Where a key moves the cursor from `d`, for a week starting on `week_start`.
pub fn step(d: Date, key: &Key, week_start: u8) -> Option<Date> {
    let wd = weekday_index(d);
    let into_week = i64::from((wd + 7 - week_start % 7) % 7);
    match key {
        Key::Left => d.checked_sub(1.day()).ok(),
        Key::Right => d.checked_add(1.day()).ok(),
        Key::Up => d.checked_sub(7.days()).ok(),
        Key::Down => d.checked_add(7.days()).ok(),
        Key::PageUp => d.checked_sub(1.month()).ok(),
        Key::PageDown => d.checked_add(1.month()).ok(),
        Key::Home => d.checked_sub(into_week.days()).ok(),
        Key::End => d.checked_add((6 - into_week).days()).ok(),
        _ => None,
    }
}

fn plain(ev: &KeyEvent) -> bool {
    let m = ev.mods;
    !(m.shift || m.cmd || m.alt || m.ctrl || m.logo)
}

impl<S: 'static> Calendar<S> {
    /// A grid keyed `id`, showing `selected`, with the owner's `state` and the lens to it.
    pub fn new(
        id: impl Into<String>,
        selected: Option<Date>,
        state: &CalendarState,
        lens: impl Fn(&mut S) -> &mut CalendarState + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            selected,
            state: *state,
            lens: Rc::new(lens),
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

    /// A day was picked (pressed, or Enter / Space on the cursor).
    pub fn on_select(mut self, f: impl Fn(&mut S, Date, &mut Tx) + 'static) -> Self {
        self.on_select = Some(Rc::new(f));
        self
    }

    fn nav(&self, which: &str, delta: i64) -> El {
        let lens = self.lens.clone();
        let (selected, today) = (self.selected, self.today.unwrap_or_else(device_today));
        let (label, name) = if delta < 0 {
            ("Previous month", IconName::ChevronLeft)
        } else {
            ("Next month", IconName::ChevronRight)
        };
        let button = el()
            .key(format!("{}-{which}", self.id))
            .role("button")
            .label(label)
            .size(sp(7.0), sp(7.0))
            .items_center()
            .justify_center()
            .radius(theme::px(Token::RadiusMd))
            .on_press(move |s: &mut S| {
                let st = lens(s);
                let at = st.at(selected, today);
                st.cursor = at.checked_add(delta.months()).ok().or(Some(at));
            })
            .child(icon_in(name, IconSize::Sm, Token::MutedForeground));
        style::state_layer(button, Tone::Quiet, false)
    }

    fn cell(&self, n: i64, day: Date, month: i8, today: Date, cursor: Date) -> El {
        let selected = self.selected == Some(day);
        let outside = day.month() != month;
        let is_cursor = self.state.focused && day == cursor;
        let ink = if selected {
            Token::PrimaryForeground
        } else if outside {
            Token::SubtleForeground
        } else {
            Token::Foreground
        };
        let mut cell = el()
            .key(format!("{}-cell-{n}", self.id))
            .role("gridcell")
            .label(spoken_day(day))
            .focus_selected(selected)
            .size(sp(8.0), sp(8.0))
            .items_center()
            .justify_center()
            .radius(theme::px(Token::RadiusMd))
            .child(
                rune::text(day.day().to_string())
                    .font(text::font(
                        Family::Sans,
                        Token::TextSm,
                        Token::FontWeightRegular,
                    ))
                    .color(c(ink)),
            );
        if selected {
            cell = cell.fill(c(Token::Primary));
        } else {
            cell = cell.hover_fill(c(Token::StateHover));
        }
        // `today: [&>button]:ring-1 ring-ring`: a pixel outside the day's box.
        if day == today && !selected {
            cell = cell.box_shadow(Shadow {
                x: 0.0,
                y: 0.0,
                blur: 0.0,
                spread: 1.0, // design-literal: ring-1 is one pixel
                color: c(Token::Ring),
                inset: false,
            });
        }
        if is_cursor {
            if !selected {
                cell = cell.fill(c(Token::StateActive));
            }
            cell = cell.box_shadow(Shadow {
                x: 0.0,
                y: 0.0,
                blur: 0.0,
                spread: 2.0, // design-literal: the focus ring is ring-2
                color: c(Token::Ring),
                inset: false,
            });
            // The selected day is filled: an inner gap keeps the full ring visible (TH-2).
            if selected {
                cell = cell.box_shadow(focus::inner_gap_shadow());
            }
        }
        let (lens, pick) = (self.lens.clone(), self.on_select.clone());
        cell.on_press_tx(move |s: &mut S, tx: &mut Tx| {
            lens(s).cursor = Some(day);
            if let Some(f) = &pick {
                f(s, day, tx);
            }
        })
    }

    /// The grid as an element.
    pub fn build(self) -> El {
        let today = self.today.unwrap_or_else(device_today);
        let cursor = self.state.at(self.selected, today);
        let week_start = time_region().week_start;
        let month = cursor.first_of_month();
        let start = grid_start(month, week_start);

        let caption_text = format!("{} {}", month_name(month.month()), month.year());
        // The nav overlays the caption row `px-1` in from its ends (`nav` in `calendar.tsx`).
        let caption = row()
            .h(sp(7.0))
            .px(sp(1.0))
            .items_center()
            .justify_between()
            .child(self.nav("prev", -1))
            .child(
                rune::text(caption_text.clone())
                    .key(format!("{}-caption", self.id))
                    .label(caption_text)
                    .font(text::font(
                        Family::Display,
                        Token::TextSm,
                        Token::FontWeightMedium,
                    ))
                    .color(c(Token::Foreground)),
            )
            .child(self.nav("next", 1));

        let mut heads = row().gap(sp(0.5));
        for i in 0..7u8 {
            let name = weekday_name(week_start + i)[..2].to_string();
            heads = heads.child(
                el().key(format!("{}-wd-{i}", self.id))
                    .label(name.clone())
                    .w(sp(8.0))
                    .justify_center()
                    .child(
                        rune::text(name)
                            .font(text::font(
                                Family::Sans,
                                Token::Text2xs,
                                Token::FontWeightRegular,
                            ))
                            .color(c(Token::MutedForeground)),
                    ),
            );
        }

        // As many weeks as the month spans (react-day-picker without `fixedWeeks`).
        let span = (month.last_of_month() - start).get_days() + 1;
        let rows = (span + 6) / 7;
        let mut weeks = col().gap(sp(1.0));
        for w in 0..i64::from(rows) {
            let mut week = row().gap(sp(0.5));
            for d in 0..7 {
                let n = w * 7 + d;
                let Ok(day) = start.checked_add(n.days()) else {
                    continue;
                };
                week = week.child(self.cell(n, day, month.month(), today, cursor));
            }
            weeks = weeks.child(week);
        }

        let (keys_lens, focus_lens) = (self.lens.clone(), self.lens.clone());
        let pick = self.on_select.clone();
        let selected = self.selected;
        let mut root = col()
            .key(self.id.clone())
            .role("grid")
            .label(format!("{} {}", month_name(month.month()), month.year()))
            .focusable(true)
            .gap(sp(3.0))
            .padding(sp(3.0))
            .radius(theme::px(Token::RadiusMd))
            .on_focus_change(move |s: &mut S, focused, _| focus_lens(s).focused = focused)
            .on_key(move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
                if !plain(ev) {
                    return false;
                }
                let at = keys_lens(s).at(selected, today);
                let picks =
                    matches!(&ev.key, Key::Enter) || matches!(&ev.key, Key::Text(t) if t == " ");
                if picks {
                    keys_lens(s).cursor = Some(at);
                    if let Some(f) = &pick {
                        f(s, at, tx);
                    }
                    return true;
                }
                match step(at, &ev.key, week_start) {
                    Some(next) => {
                        keys_lens(s).cursor = Some(next);
                        true
                    }
                    None => false,
                }
            })
            .child(caption)
            .child(col().gap(sp(1.0)).child(heads).child(weeks));
        if self.autofocus {
            root = root.autofocus();
        }
        root
    }
}
