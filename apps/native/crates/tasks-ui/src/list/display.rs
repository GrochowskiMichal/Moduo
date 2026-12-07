//! The Display choices per place and the Display panel's model (`display-menu.tsx` over
//! `tasksDisplayControls`; old `list_display.rs`, `list_header.rs`): a choice applies at once, is
//! kept for the place (`SaveDisplay`) and every surface syncs again (`DisplayChanged`); the panel
//! stays open.

use moduo_tasks_core::display::{
    is_project_scope, tasks_display_base, tasks_display_controls, tasks_display_defaults,
    ControlKind, DisplayControl, GroupChoices, OrderDirection, TaskLayout, TasksDisplay,
    TimelineRoleDefaults,
};
use moduo_tasks_core::GroupBy;
use moduo_tokens::Token;
use moduo_ui::primitives::{
    Button, ButtonSize, ButtonVariant, DisplayRow as PanelRow, MenuState, Overlays,
    SegmentedControl, SegmentedSize, Select, SelectSize,
};
use moduo_ui::rune::{self, El};
use moduo_ui::{sp, theme, IconName};
use serde_json::Value;

use super::draw::{lo, named};
use super::ListState;
use crate::host::TasksHost;
use crate::intent::TasksIntent;
use crate::ui::{Ctx, Out, TasksUi, UiRequest};

/// One row of the Display panel: its control and the value it shows now.
#[derive(Clone, Debug, PartialEq)]
pub struct DisplayRow {
    pub control: DisplayControl,
    pub current: Value,
}

/// One field of the Display value, read by its control's id (the stored key).
fn field(d: &TasksDisplay, id: &str) -> Value {
    serde_json::to_value(d)
        .ok()
        .and_then(|v| v.get(id).cloned())
        .unwrap_or(Value::Null)
}

fn with_field(d: &TasksDisplay, id: &str, value: Value) -> Option<TasksDisplay> {
    let mut v = serde_json::to_value(d).ok()?;
    v.as_object_mut()?.insert(id.to_string(), value);
    serde_json::from_value(v).ok()
}

impl ListState {
    /// The Display in force for the place now.
    pub fn display(&self) -> TasksDisplay {
        self.displays.get(&self.place).cloned().unwrap_or_else(|| {
            let mut d = tasks_display_base();
            d.group = self.effective_group_by();
            d
        })
    }

    /// Whether a Display was chosen (or a grouping) for the place.
    fn chosen(&self) -> bool {
        self.displays.contains_key(&self.place) || self.group_by.is_some()
    }

    /// A place's remembered Display (`Reply::Display`, a saved view): applied, not saved again.
    pub fn set_display(&mut self, place: &str, display: TasksDisplay, ctx: &Ctx, out: &mut Out) {
        if self.displays.get(place) == Some(&display) {
            return;
        }
        self.displays.insert(place.to_string(), display);
        if place == self.place {
            self.rebuild(ctx);
            self.check_fold_key(ctx, out);
            out.request(UiRequest::DisplayChanged);
        }
    }

    /// A choice: applied at once, kept for the place, and every surface syncs again.
    pub fn choose(&mut self, f: impl FnOnce(&mut TasksDisplay), ctx: &Ctx, out: &mut Out) {
        let mut d = self.display();
        f(&mut d);
        let place = self.place.clone();
        self.displays.insert(place.clone(), d.clone());
        self.rebuild(ctx);
        self.check_fold_key(ctx, out);
        out.push(TasksIntent::SaveDisplay { place, display: d });
        out.request(UiRequest::DisplayChanged);
    }

    /// List, Board or Timeline for the place (the view switch).
    pub fn set_layout(&mut self, layout: TaskLayout, ctx: &Ctx, out: &mut Out) {
        if self.display().layout != layout {
            self.choose(|d| d.layout = layout, ctx, out);
        }
    }

    /// A control's new value, by its id (`group`, `order`, `completed`, …).
    pub fn set_display_field(&mut self, id: &str, value: Value, ctx: &Ctx, out: &mut Out) {
        let Some(mut next) = with_field(&self.display(), id, value) else {
            return;
        };
        // A new Order by starts in its own direction.
        if id == "order" {
            next.order_dir = OrderDirection::Asc;
        }
        self.choose(|d| *d = next, ctx, out);
    }

    /// A "Show on rows" toggle pressed: the option in or out, in the control's order.
    pub fn toggle_display_option(&mut self, id: &str, value: &str, ctx: &Ctx, out: &mut Out) {
        let Some(row) = self
            .display_rows(ctx)
            .into_iter()
            .find(|r| r.control.id == id)
        else {
            return;
        };
        let on: Vec<String> = row
            .current
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|v| v.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();
        let pressed = on.iter().any(|v| v == value);
        let next: Vec<Value> = row
            .control
            .options
            .iter()
            .map(|o| o.value)
            .filter(|v| {
                if pressed {
                    *v != value && on.iter().any(|x| x == v)
                } else {
                    *v == value || on.iter().any(|x| x == v)
                }
            })
            .map(|v| Value::String(v.into()))
            .collect();
        self.set_display_field(id, Value::Array(next), ctx, out);
    }

    /// The panel's rows, each control with its value now.
    pub fn display_rows(&self, ctx: &Ctx) -> Vec<DisplayRow> {
        let d = self.display();
        let choices = GroupChoices {
            teams: !ctx.snapshot.teams.is_empty(),
            areas: true,
        };
        tasks_display_controls(&self.place, d.layout, choices, d.rows)
            .into_iter()
            .map(|c| {
                // Group by shows the place's default while nothing was chosen: a project's is
                // Section (`tasksDisplayDefaults`) even with no sections yet.
                let current = if c.id == "group" {
                    let by = match self.effective_group_by() {
                        GroupBy::None if !self.chosen() && is_project_scope(&self.place) => {
                            GroupBy::Section
                        }
                        by => by,
                    };
                    Value::String(by.key().into())
                } else {
                    field(&d, c.id)
                };
                DisplayRow {
                    control: c,
                    current,
                }
            })
            .collect()
    }

    /// What Reset puts back: the choices, not the layout you're looking at or the zoom.
    pub fn display_defaults(&self) -> TasksDisplay {
        let d = self.display();
        let mut defaults =
            tasks_display_defaults(&self.place, d.rows, TimelineRoleDefaults::default());
        defaults.rows = tasks_display_base().rows;
        defaults.layout = d.layout;
        defaults.timeline_zoom = d.timeline_zoom;
        defaults
    }

    /// Reset to default is off while nothing was chosen or the choices are the defaults.
    pub fn display_reset_disabled(&self) -> bool {
        !self.chosen() || self.display_defaults() == self.display()
    }

    pub fn reset_display(&mut self, ctx: &Ctx, out: &mut Out) {
        let defaults = self.display_defaults();
        self.choose(|d| *d = defaults, ctx, out);
    }
}

/// Whether a control is drawn as a segmented control, a select or toggles (the drawing's switch).
pub fn control_kind(row: &DisplayRow) -> ControlKind {
    row.control.kind
}

fn sel_lens<S: TasksHost, const I: usize>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().list.menus.selects[I]
}

/// The lens of the select on row `i` (the panel has at most eight rows).
fn sel_lens_at<S: TasksHost>(i: usize) -> fn(&mut S) -> &mut MenuState {
    match i {
        0 => sel_lens::<S, 0>,
        1 => sel_lens::<S, 1>,
        2 => sel_lens::<S, 2>,
        3 => sel_lens::<S, 3>,
        4 => sel_lens::<S, 4>,
        5 => sel_lens::<S, 5>,
        6 => sel_lens::<S, 6>,
        _ => sel_lens::<S, 7>,
    }
}

fn icon_of(name: &str) -> IconName {
    match name {
        "Columns3" => IconName::Columns3,
        "ChartGantt" => IconName::ChartGantt,
        _ => IconName::List,
    }
}

fn hairline() -> El {
    rune::el()
        .w_full()
        .my(sp(1.5))
        .h(1.0) // design-literal: 1px hairline
        .fill(theme::c(Token::Hairline))
}

/// Draws the Display panel (`w-80`): a row per control, "Show on rows" under a hairline, Reset.
/// The selects' lists go to `ov` (the popover mounts them above the panel).
pub fn display_panel_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let l = &t.list;
    let mut rows: Vec<El> = Vec::new();
    for (index, row) in l.display_rows(&t.ctx).into_iter().enumerate() {
        let c = &row.control;
        let id = c.id;
        let row_key = format!("display-row-{id}");
        let control_id = format!("display-{id}");
        let set = move |s: &mut S, v: &str| {
            let v = Value::String(v.to_string());
            lo::<S>(move |t| t.list.set_display_field(id, v.clone(), &t.ctx, &mut t.out))(s)
        };
        match c.kind {
            ControlKind::Toggles => {
                let on: Vec<String> = row
                    .current
                    .as_array()
                    .map(|a| {
                        a.iter()
                            .filter_map(|v| v.as_str().map(str::to_string))
                            .collect()
                    })
                    .unwrap_or_default();
                if index > 0 {
                    rows.push(hairline());
                }
                rows.push(
                    named(&row_key, c.label)
                        .w_full()
                        .child(PanelRow::new(c.label, rune::el()).build().w_full()),
                );
                let buttons = c.options.iter().map(|o| {
                    let pressed = on.iter().any(|v| v == o.value);
                    let value = o.value;
                    Button::new(o.label)
                        .key(format!("{control_id}-{value}"))
                        .variant(ButtonVariant::Outline)
                        .size(ButtonSize::Sm)
                        .compact(true)
                        .pressed(pressed)
                        .quiet(!pressed)
                        .on_press(lo::<S>(move |t| {
                            t.list.toggle_display_option(id, value, &t.ctx, &mut t.out)
                        }))
                        .build()
                });
                rows.push(
                    rune::row()
                        .flex_wrap()
                        .min_w(0.0)
                        .gap(sp(1.))
                        .px(sp(2.))
                        .pb(sp(1.5))
                        .children(buttons),
                );
            }
            ControlKind::Segmented => {
                let value = row.current.as_str().unwrap_or_default().to_string();
                let mut seg = SegmentedControl::new(control_id, value)
                    .size(SegmentedSize::Sm)
                    .icon_only(c.icon_only);
                for o in &c.options {
                    seg = match o.icon.filter(|_| c.icon_only) {
                        Some(i) => seg.icon_item(o.value, icon_of(i), o.label),
                        None => seg.item(o.value, o.label),
                    };
                }
                let seg = seg.on_change(set).build();
                rows.push(
                    named(&row_key, c.label)
                        .w_full()
                        .child(PanelRow::new(c.label, seg).build().w_full()),
                );
            }
            ControlKind::Select => {
                let value = row.current.as_str().unwrap_or_default().to_string();
                let slot = index.min(l.menus.selects.len() - 1);
                let mut sel = Select::new(
                    control_id,
                    value,
                    &l.menus.selects[slot],
                    sel_lens_at::<S>(slot),
                )
                .size(SelectSize::Sm)
                .filled_quiet();
                for o in &c.options {
                    sel = sel.option(o.value, o.label);
                }
                let sel = sel.on_change(set).build(ov);
                rows.push(
                    named(&row_key, c.label)
                        .w_full()
                        .child(PanelRow::new(c.label, sel).build().w_full()),
                );
            }
        }
    }
    let reset = Button::new("Reset to default")
        .key("display-reset")
        .variant(ButtonVariant::Ghost)
        .size(ButtonSize::Sm)
        // `px-2` (`display-menu.tsx`).
        .compact(true)
        .quiet(true)
        .disabled(l.display_reset_disabled())
        .on_press(lo::<S>(|t| t.list.reset_display(&t.ctx, &mut t.out)))
        .build();
    rune::col()
        .key("display-options")
        .label("Display options")
        .w_full()
        .children(rows)
        .child(
            rune::row()
                .items_center()
                .justify_end()
                .gap(sp(1.))
                .px(sp(1.))
                .pt(sp(1.))
                .child(reset),
        )
}
