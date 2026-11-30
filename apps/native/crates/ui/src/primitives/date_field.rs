//! The date field (`date-field.tsx`): the date as text you can type ("Tomorrow", "Dec 3",
//! "2026-12-03"), and a picker with presets and the month grid. Enter or leaving the field saves a
//! date that reads; one that doesn't, or Esc, puts the value back. Up and Down move the date a day.
//! A pick saves at once and closes; Esc closes the picker and saves nothing. Saves happen once.

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    anchored, deferred, div, prelude::*, App, Bounds, Context, ElementId, Entity, EventEmitter,
    KeyDownEvent, MouseDownEvent, Pixels, SharedString, Subscription, Window,
};
use jiff::civil::Date;
use jiff::ToSpan;
use moduo_tokens::Token;

use super::calendar::{device_today, Calendar};
use super::pressable::pressable;
use super::text_field::{FieldVariant, TextField, TextFieldEvent};
use super::{Button, ButtonSize, ButtonVariant};
use crate::dates::{format_day, parse_date};
use crate::icon::{Icon, IconName, IconSize};
use crate::region::time_region;
use crate::space::sp;
use crate::{style, theme};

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

/// What a date field tells its owner: the new date, or none when cleared. Sent once per save.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DateFieldEvent {
    Change(Option<Date>),
}

pub struct DateField {
    id: SharedString,
    value: Option<Date>,
    today: Option<Date>,
    variant: DateFieldVariant,
    placeholder: SharedString,
    field: Entity<TextField>,
    open: bool,
    anchor: Bounds<Pixels>,
    _sub: Subscription,
}

impl EventEmitter<DateFieldEvent> for DateField {}

impl DateField {
    pub fn new(id: impl Into<SharedString>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let id = id.into();
        let text_id = ElementId::Name(format!("{id}-text").into());
        let field = cx.new(|cx| {
            TextField::single_line(text_id, window, cx)
                .variant(FieldVariant::Bare)
                .placeholder("Set date")
        });
        let sub = cx.subscribe_in(&field, window, Self::on_text);
        Self {
            id,
            value: None,
            today: None,
            variant: DateFieldVariant::Ghost,
            placeholder: "Set date".into(),
            field,
            open: false,
            anchor: Bounds::default(),
            _sub: sub,
        }
    }

    pub fn value(mut self, value: Option<Date>) -> Self {
        self.value = value;
        self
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

    pub fn placeholder(mut self, text: impl Into<SharedString>) -> Self {
        self.placeholder = text.into();
        self
    }

    /// The owner's value changed.
    pub fn set_value(&mut self, value: Option<Date>, window: &mut Window, cx: &mut Context<Self>) {
        self.value = value;
        self.show(window, cx);
    }

    pub fn get(&self) -> Option<Date> {
        self.value
    }

    fn today_now(&self) -> Date {
        self.today.unwrap_or_else(device_today)
    }

    fn display(&self) -> SharedString {
        match self.value {
            Some(d) => format_day(d, self.today_now()).into(),
            None => SharedString::default(),
        }
    }

    /// Puts the formatted value in the text, as committed.
    fn show(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let text = self.display();
        self.field.update(cx, |f, cx| f.set_value(text, window, cx));
        cx.notify();
    }

    fn save(&mut self, next: Option<Date>, window: &mut Window, cx: &mut Context<Self>) {
        if next != self.value {
            self.value = next;
            cx.emit(DateFieldEvent::Change(next));
        }
        self.show(window, cx);
    }

    fn on_text(
        &mut self,
        _: &Entity<TextField>,
        event: &TextFieldEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        match event {
            TextFieldEvent::Commit(text) => {
                if text.trim().is_empty() {
                    self.save(None, window, cx);
                } else {
                    let parsed = parse_date(text, self.today_now(), time_region(cx).date_order);
                    match parsed {
                        Some(d) => self.save(Some(d), window, cx),
                        // Text that is not a date puts the value back.
                        None => self.show(window, cx),
                    }
                }
            }
            TextFieldEvent::Cancel | TextFieldEvent::Change(_) => {}
        }
    }

    fn nudge(&mut self, days: i64, window: &mut Window, cx: &mut Context<Self>) {
        let text = self.field.read(cx).value(cx);
        let base = parse_date(&text, self.today_now(), time_region(cx).date_order)
            .or(self.value)
            .unwrap_or_else(|| self.today_now());
        if let Ok(next) = base.checked_add(days.days()) {
            self.save(Some(next), window, cx);
        }
    }

    fn close(&mut self, cx: &mut Context<Self>) {
        if self.open {
            self.open = false;
            cx.notify();
        }
    }

    fn picker(&self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let me = cx.entity();
        let today = self.today_now();
        let preset = |id: &str, label: &'static str, date: Date, me: Entity<DateField>| {
            Button::new(ElementId::Name(format!("{}-{id}", self.id).into()), label)
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .on_click(move |window, cx| {
                    me.update(cx, |f, cx| {
                        f.close(cx);
                        f.save(Some(date), window, cx);
                    })
                })
        };
        let week_start = time_region(cx).week_start;
        let next_week = crate::dates::grid_start(today, week_start)
            .checked_add(7.days())
            .unwrap_or(today);
        let tomorrow = today.checked_add(1.day()).unwrap_or(today);
        let pick = me.clone();
        let esc = me.clone();
        let out = me.clone();
        let clear = me.clone();
        let hairline = theme::color(cx, Token::Hairline);
        let surface = style::floating_surface(
            div()
                .id(ElementId::Name(format!("{}-picker", self.id).into()))
                .test_support()
                .occlude()
                .flex()
                .flex_col()
                .on_key_down(move |e: &KeyDownEvent, _, cx| {
                    if e.keystroke.key == "escape" && !e.keystroke.modifiers.modified() {
                        cx.stop_propagation();
                        esc.update(cx, |f, cx| f.close(cx));
                    }
                })
                .on_mouse_down_out(move |_: &MouseDownEvent, _, cx| {
                    out.update(cx, |f, cx| f.close(cx))
                }),
            cx,
        )
        .child(
            div()
                .flex()
                .flex_wrap()
                .gap(sp(1.))
                .p(sp(2.))
                .border_b_1()
                .border_color(hairline)
                .child(preset("today", "Today", today, me.clone()))
                .child(preset("tomorrow", "Tomorrow", tomorrow, me.clone()))
                .child(preset("next-week", "Next week", next_week, me.clone())),
        )
        .child(
            Calendar::new(format!("{}-cal", self.id), self.value)
                .today(today)
                .autofocus(true)
                .on_select(move |d, window, cx| {
                    pick.update(cx, |f, cx| {
                        f.close(cx);
                        f.save(Some(d), window, cx);
                    })
                }),
        )
        .when(self.value.is_some(), |el| {
            el.child(
                div().p(sp(1.)).border_t_1().border_color(hairline).child(
                    Button::new(
                        ElementId::Name(format!("{}-clear", self.id).into()),
                        "Clear",
                    )
                    .leading(IconName::X)
                    .variant(ButtonVariant::Ghost)
                    .size(ButtonSize::Sm)
                    .on_click(move |window, cx| {
                        clear.update(cx, |f, cx| {
                            f.close(cx);
                            f.save(None, window, cx);
                        })
                    }),
                ),
            )
        });
        let _ = window;
        div().absolute().top_0().left_0().size_0().child(
            deferred(
                anchored()
                    .attach(self.anchor, gpui_kit::Anchor::BottomLeft)
                    .anchor(gpui_kit::Anchor::TopLeft)
                    .offset(gpui_kit::point(sp(0.), sp(1.)))
                    .snap_to_window_with_margin(sp(2.))
                    .child(surface),
            )
            .with_priority(super::menu::floating_priority(cx)),
        )
    }
}

impl Render for DateField {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // First frame: the text shows the value.
        if self.field.read(cx).value(cx).is_empty()
            && self.value.is_some()
            && !self.field.read(cx).focus_handle(cx).is_focused(window)
        {
            self.show(window, cx);
        }
        let me = cx.entity();
        let toggle = me.clone();
        let (pick, _) = pressable(
            ElementId::Name(format!("{}-pick", self.id).into()),
            false,
            Some(std::rc::Rc::new(move |_: &mut Window, cx: &mut App| {
                toggle.update(cx, |f, cx| {
                    f.open = !f.open;
                    cx.notify();
                })
            })),
            window,
            cx,
        );
        let muted = theme::color(cx, Token::MutedForeground);
        let pick = pick
            .aria_label("Pick a date")
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .size(sp(5.))
            .rounded(theme::px(cx, Token::RadiusSm))
            .text_color(muted)
            .child(Icon::new(IconName::CalendarDays).size(IconSize::Sm));
        let nudge = me.clone();
        let measure = me.clone();
        let hover = theme::color(cx, Token::StateHover);
        let shell = div()
            .id(ElementId::Name(format!("{}-input", self.id).into()))
            .test_support()
            .aria_label(self.display())
            .relative()
            .flex()
            .items_center()
            .gap(sp(1.5))
            .h(theme::px(cx, Token::CtrlHSm))
            .px(sp(1.5))
            .rounded(theme::px(cx, Token::RadiusMd))
            .when(self.variant != DateFieldVariant::Outline, |el| {
                el.hover(move |s| s.bg(hover))
            })
            .when(self.variant == DateFieldVariant::Outline, |el| {
                el.border_1()
                    .border_color(theme::color(cx, Token::Hairline))
            })
            .when(self.variant == DateFieldVariant::Property, |el| {
                el.ml(-sp(1.5))
            })
            .capture_key_down(move |e: &KeyDownEvent, window, cx| {
                if e.keystroke.modifiers.modified() {
                    return;
                }
                let days = match e.keystroke.key.as_str() {
                    "up" => 1,
                    "down" => -1,
                    _ => return,
                };
                cx.stop_propagation();
                nudge.update(cx, |f, cx| f.nudge(days, window, cx));
            })
            .child(pick)
            .child(div().flex_1().min_w(sp(24.)).child(self.field.clone()))
            .child(
                gpui_kit::canvas(
                    move |bounds, _, cx| measure.update(cx, |f, _| f.anchor = bounds),
                    |_, _, _, _| {},
                )
                .absolute()
                .inset_0()
                .size_full(),
            );
        let picker = self.open.then(|| self.picker(window, cx));
        shell.children(picker)
    }
}
