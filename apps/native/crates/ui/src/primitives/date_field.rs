//! The date field (`date-field.tsx`): the date as text you can type ("Tomorrow", "Dec 3",
//! "2026-12-03"), and a picker with presets and the month grid. Enter or leaving the field saves a
//! date that reads; one that doesn't, or Esc, puts the value back. Up and Down move the date a day.
//! A pick saves at once and closes; Esc closes the picker and saves nothing. Saves happen once.
//!
//! Controlled: the owner keeps a [`DateFieldState`] (the value, the text, the picker) and hears
//! each save through [`DateField::on_change`]. A value changed elsewhere goes in with
//! [`DateFieldState::set_value`]; the field also shows the state's value whenever it is not
//! being edited.

use std::rc::Rc;

use jiff::civil::Date;
use jiff::ToSpan;
use moduo_tokens::Token;
use rune::{col, el, row, El, Key, KeyEvent};

use super::calendar::{device_today, Calendar, CalendarState};
use super::popover::{Overlays, Popover};
use super::text_field::{FieldVariant, TextField, TextFieldState};
use super::{Button, ButtonSize, ButtonVariant};
use crate::dates::{format_day, grid_start, parse_date};
use crate::icon::{icon_in, IconName, IconSize};
use crate::region::time_region;
use crate::space::sp;
use crate::style::{self, Tone};
use crate::theme::{self, c};

/// How the field sits.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum DateFieldVariant {
    /// Transparent until hovered.
    #[default]
    Ghost,
    /// A hairline box.
    Outline,
    /// A detail panel's property value: no box, the hover fill only.
    Property,
}

impl DateFieldVariant {
    pub const ALL: [DateFieldVariant; 3] = [Self::Ghost, Self::Outline, Self::Property];
}

/// What a date field keeps between view passes: its value, the text being typed, whether the
/// picker is open and the picker's grid.
#[derive(Clone, Debug, Default)]
pub struct DateFieldState {
    value: Option<Date>,
    /// The typed text (Rune's editor underneath).
    pub field: TextFieldState,
    /// Whether the picker is open.
    pub open: bool,
    /// The picker's month grid.
    pub calendar: CalendarState,
}

impl DateFieldState {
    /// A field holding `value` (its text is filled in on the first view pass).
    pub fn new(value: Option<Date>) -> Self {
        Self {
            value,
            ..Self::default()
        }
    }

    /// The saved value.
    pub fn value(&self) -> Option<Date> {
        self.value
    }

    /// The owner's value changed elsewhere: the field shows it, nothing is reported.
    pub fn set_value(&mut self, value: Option<Date>, today: Date) {
        self.value = value;
        self.field.set_value(display(value, today));
    }

    /// Saves `next` (reported once, only when it changed) and shows it as committed.
    fn save(&mut self, next: Option<Date>, today: Date) -> bool {
        let changed = next != self.value;
        self.value = next;
        self.field.set_value(display(next, today));
        changed
    }
}

/// How a value reads in the field: "Today", "Fri", "Dec 3", or nothing.
pub fn display(value: Option<Date>, today: Date) -> String {
    value.map(|d| format_day(d, today)).unwrap_or_default()
}

type Lens<S> = Rc<dyn for<'a> Fn(&'a mut S) -> &'a mut DateFieldState>;
type OnChange<S> = Rc<dyn Fn(&mut S, Option<Date>)>;

/// A typed date with a picker.
pub struct DateField<'a, S> {
    id: String,
    state: &'a DateFieldState,
    lens: Lens<S>,
    today: Option<Date>,
    variant: DateFieldVariant,
    placeholder: String,
    on_change: Option<OnChange<S>>,
}

impl<'a, S: 'static> DateField<'a, S> {
    /// A field keyed `id` (`{id}-input`, `{id}-text`, `{id}-pick`, `{id}-picker`).
    pub fn new(
        id: impl Into<String>,
        state: &'a DateFieldState,
        lens: impl for<'b> Fn(&'b mut S) -> &'b mut DateFieldState + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            state,
            lens: Rc::new(lens),
            today: None,
            variant: DateFieldVariant::Ghost,
            placeholder: "Set date".into(),
            on_change: None,
        }
    }

    /// The day relative words count from (the device's by default).
    pub fn today(mut self, today: Date) -> Self {
        self.today = Some(today);
        self
    }

    pub fn variant(mut self, variant: DateFieldVariant) -> Self {
        self.variant = variant;
        self
    }

    pub fn placeholder(mut self, text: impl Into<String>) -> Self {
        self.placeholder = text.into();
        self
    }

    /// A save: the new date, or none when cleared. Once per save, never for an unchanged value.
    pub fn on_change(mut self, f: impl Fn(&mut S, Option<Date>) + 'static) -> Self {
        self.on_change = Some(Rc::new(f));
        self
    }

    /// Saves through the lens and tells the owner when the value changed.
    fn saver(&self, today: Date) -> impl Fn(&mut S, Option<Date>) + Clone + 'static {
        let (lens, change) = (self.lens.clone(), self.on_change.clone());
        move |s: &mut S, next: Option<Date>| {
            if lens(s).save(next, today) {
                if let Some(f) = &change {
                    f(s, next);
                }
            }
        }
    }

    fn picker(&self, today: Date) -> El {
        let save = self.saver(today);
        let lens = self.lens.clone();
        let preset = |which: &str, label: &str, date: Date| {
            let (save, lens) = (save.clone(), lens.clone());
            Button::new(label)
                .key(format!("{}-{which}", self.id))
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .on_press(move |s: &mut S| {
                    lens(s).open = false;
                    save(s, Some(date));
                })
                .build()
        };
        let next_week = grid_start(today, time_region().week_start)
            .checked_add(7.days())
            .unwrap_or(today);
        let tomorrow = today.checked_add(1.day()).unwrap_or(today);
        let presets = row()
            .flex_wrap()
            .gap(sp(1.0))
            .padding(sp(2.0))
            .border_sides([0.0, 0.0, 1.0, 0.0], c(Token::Hairline))
            .child(preset("today", "Today", today))
            .child(preset("tomorrow", "Tomorrow", tomorrow))
            .child(preset("next-week", "Next week", next_week));
        let (pick_save, pick_lens) = (save.clone(), lens.clone());
        let cal_lens = lens.clone();
        let grid = Calendar::new(
            format!("{}-cal", self.id),
            self.state.value,
            &self.state.calendar,
            move |s: &mut S| &mut cal_lens(s).calendar,
        )
        .today(today)
        .autofocus(true)
        .on_select(move |s: &mut S, d, _| {
            pick_lens(s).open = false;
            pick_save(s, Some(d));
        })
        .build();
        let mut body = col().child(presets).child(grid);
        if self.state.value.is_some() {
            let (save, lens) = (save.clone(), lens.clone());
            body = body.child(
                el().padding(sp(1.0))
                    .border_sides([1.0, 0.0, 0.0, 0.0], c(Token::Hairline))
                    .child(
                        Button::new("Clear")
                            .key(format!("{}-clear", self.id))
                            .leading(IconName::X)
                            .variant(ButtonVariant::Ghost)
                            .size(ButtonSize::Sm)
                            .on_press(move |s: &mut S| {
                                lens(s).open = false;
                                save(s, None);
                            })
                            .build(),
                    ),
            );
        }
        body
    }

    /// The field, with its picker pushed into `overlays` while open.
    pub fn build(self, overlays: &mut Overlays) -> El {
        let today = self.today.unwrap_or_else(device_today);
        let shown = display(self.state.value, today);
        let save = self.saver(today);

        // Not being edited, the field shows the value, whatever the text last held.
        let stale = TextFieldState::new(shown.clone());
        let editing = self.state.field.is_focused() || self.state.field.committed() == shown;
        let text_state = if editing { &self.state.field } else { &stale };
        let (lens, commit_save) = (self.lens.clone(), save.clone());
        let order = time_region().date_order;
        let text = TextField::new(format!("{}-text", self.id), text_state, move |s: &mut S| {
            &mut lens(s).field
        })
        .variant(FieldVariant::Bare)
        .focus_ring(false)
        .placeholder(self.placeholder.clone())
        .on_commit({
            let lens = self.lens.clone();
            move |s: &mut S, typed: &str| {
                if typed.trim().is_empty() {
                    commit_save(s, None);
                    return;
                }
                match parse_date(typed, today, order) {
                    Some(d) => commit_save(s, Some(d)),
                    // Text that is not a date puts the value back.
                    None => {
                        let st = lens(s);
                        let value = st.value;
                        st.field.set_value(display(value, today));
                    }
                }
            }
        })
        .build();

        let pick = el()
            .key(format!("{}-pick-button", self.id))
            .role("button")
            .label("Pick a date")
            .focusable(true)
            .size(sp(5.0), sp(5.0))
            .items_center()
            .justify_center()
            .radius(theme::px(Token::RadiusSm))
            .child(icon_in(
                IconName::CalendarDays,
                IconSize::Sm,
                Token::MutedForeground,
            ));
        let open_lens = self.lens.clone();
        let picker = Popover::new(
            format!("{}-pick", self.id),
            style::state_layer(pick, Tone::Quiet, false),
        )
        .open(self.state.open)
        .side(super::Side::Bottom)
        .padding(0.0)
        .surface_key(format!("{}-picker", self.id))
        .on_open_change(move |s: &mut S, open| {
            let st = open_lens(s);
            st.open = open;
            if open {
                st.calendar = CalendarState::default();
            }
        });
        let picker = if self.state.open {
            picker.content(self.picker(today))
        } else {
            picker
        }
        .build(overlays);

        let (nudge_lens, nudge_save) = (self.lens.clone(), save);
        let sync_lens = self.lens.clone();
        let mut shell = row()
            .key(format!("{}-input", self.id))
            .label(shown.clone())
            .items_center()
            .gap(sp(1.5))
            .h(theme::px(Token::CtrlHSm))
            .px(sp(1.5))
            .radius(theme::px(Token::RadiusMd))
            // Focus coming in: the text starts from the value, never from a stale draft.
            .on_focus_within_change(move |s: &mut S, focused, _| {
                if focused {
                    let st = sync_lens(s);
                    let shown = display(st.value, today);
                    if st.field.committed() != shown {
                        st.field.set_value(shown);
                    }
                }
            })
            .on_key_preview(move |s: &mut S, ev: &KeyEvent, _| {
                let m = ev.mods;
                if m.shift || m.cmd || m.alt || m.ctrl || m.logo {
                    return false;
                }
                let days: i64 = match ev.key {
                    Key::Up => 1,
                    Key::Down => -1,
                    _ => return false,
                };
                let st = nudge_lens(s);
                if !st.field.is_focused() {
                    return false;
                }
                let base = parse_date(st.field.value(), today, order)
                    .or(st.value)
                    .unwrap_or(today);
                if let Ok(next) = base.checked_add(days.days()) {
                    nudge_save(s, Some(next));
                }
                true
            })
            .child(picker)
            .child(el().grow(1.0).min_w(sp(24.0)).child(text));
        shell = match self.variant {
            DateFieldVariant::Outline => shell.border(1.0, c(Token::Hairline)),
            DateFieldVariant::Ghost => shell.hover_fill(c(Token::StateHover)),
            DateFieldVariant::Property => shell.hover_fill(c(Token::StateHover)).ml(-sp(1.5)),
        };
        shell
    }
}
