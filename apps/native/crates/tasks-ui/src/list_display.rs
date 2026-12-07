//! The Display panel (`display-menu.tsx` over `tasksDisplayControls`): "Display" opens a `w-80`
//! popover of rows, a label and a control each (the layout's icons, Group by and Order by
//! selects, Completed, Subtasks and Rows segments), "Show on rows" as pressed buttons under a
//! hairline, and Reset to default. A choice applies at once; the panel stays open.

use moduo_tasks_core::display::{
    tasks_display_controls, tasks_display_defaults, ControlKind, GroupChoices, TasksDisplay,
    TimelineRoleDefaults,
};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, Context, SharedString, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    Button, ButtonSize, ButtonVariant, DisplayRow, SegmentedControl, SegmentedSize, Select,
    SelectSize,
};
use moduo_ui::space::sp;
use moduo_ui::theme;
use serde_json::Value;

use super::TaskList;

fn icon_of(name: &str) -> IconName {
    match name {
        "Columns3" => IconName::Columns3,
        "ChartGantt" => IconName::ChartGantt,
        _ => IconName::List,
    }
}

/// One field of the Display value, read and written by its control's id (the stored key).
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

impl TaskList {
    fn set_display_field(
        &mut self,
        id: &str,
        value: Value,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some(mut next) = with_field(&self.display(), id, value) else {
            return;
        };
        // A new Order by starts in its own direction.
        if id == "order" {
            next.order_dir = moduo_tasks_core::display::OrderDirection::Asc;
        }
        self.choose(|d| *d = next, window, cx);
    }

    /// The panel's content, drawn while it is open.
    pub(super) fn display_panel(&self, cx: &mut Context<Self>) -> AnyElement {
        let d = self.display();
        let choices = GroupChoices {
            teams: !self.snapshot.teams.is_empty(),
            areas: true,
        };
        let controls = tasks_display_controls(&self.place, d.layout, choices, d.rows);
        let me = cx.entity().downgrade();
        let hairline = theme::color(cx, Token::Hairline);
        let mut rows: Vec<AnyElement> = Vec::new();
        for (index, c) in controls.iter().enumerate() {
            let row_id = SharedString::from(format!("display-row-{}", c.id));
            let control_id = format!("display-{}", c.id);
            // Group by shows the place's default while nothing was chosen: a project's is Section
            // (`tasksDisplayDefaults`) even with no sections yet, when its list shows flat.
            let current = if c.id == "group" {
                let chosen = self.displays.contains_key(&self.place) || self.group_by.is_some();
                let by = match self.effective_group_by() {
                    moduo_tasks_core::GroupBy::None
                        if !chosen && moduo_tasks_core::display::is_project_scope(&self.place) =>
                    {
                        moduo_tasks_core::GroupBy::Section
                    }
                    by => by,
                };
                Value::String(by.key().into())
            } else {
                field(&d, c.id)
            };
            let key = c.id;
            match c.kind {
                ControlKind::Toggles => {
                    let on: Vec<String> = current
                        .as_array()
                        .map(|a| {
                            a.iter()
                                .filter_map(|v| v.as_str().map(str::to_string))
                                .collect()
                        })
                        .unwrap_or_default();
                    if index > 0 {
                        rows.push(
                            div()
                                .my(sp(1.5))
                                .border_t_1()
                                .border_color(hairline)
                                .into_any_element(),
                        );
                    }
                    rows.push(
                        findable(div().id(row_id).aria_label(c.label))
                            .child(DisplayRow::new(c.label, div()))
                            .into_any_element(),
                    );
                    let order: Vec<&'static str> = c.options.iter().map(|o| o.value).collect();
                    let buttons = c.options.iter().map(|o| {
                        let pressed = on.iter().any(|v| v == o.value);
                        let (me, on, order, value) =
                            (me.clone(), on.clone(), order.clone(), o.value);
                        Button::new(
                            SharedString::from(format!("{control_id}-{}", o.value)),
                            o.label,
                        )
                        .variant(ButtonVariant::Outline)
                        .size(ButtonSize::Sm)
                        .compact(true)
                        .shaped()
                        .pressed(pressed)
                        .quiet(!pressed)
                        .on_click(move |w, cx| {
                            let next: Vec<Value> = order
                                .iter()
                                .filter(|v| {
                                    if pressed {
                                        **v != value && on.iter().any(|x| x == *v)
                                    } else {
                                        **v == value || on.iter().any(|x| x == *v)
                                    }
                                })
                                .map(|v| Value::String((*v).into()))
                                .collect();
                            me.update(cx, |l, cx| {
                                l.set_display_field(key, Value::Array(next), w, cx)
                            })
                            .ok();
                        })
                    });
                    rows.push(
                        div()
                            .flex()
                            .flex_wrap()
                            .min_w_0()
                            .gap(sp(1.))
                            .px(sp(2.))
                            .pb(sp(1.5))
                            .children(buttons)
                            .into_any_element(),
                    );
                }
                ControlKind::Segmented => {
                    let value = current.as_str().unwrap_or_default().to_string();
                    let mut seg = SegmentedControl::new(control_id.clone(), value)
                        .size(SegmentedSize::Sm)
                        .icon_only(c.icon_only);
                    for o in &c.options {
                        seg = match o.icon.filter(|_| c.icon_only) {
                            Some(i) => seg.icon_item(o.value, icon_of(i), o.label),
                            None => seg.item(o.value, o.label),
                        };
                    }
                    let me = me.clone();
                    let seg = seg.on_change(move |v, w, cx| {
                        let v = Value::String(v.to_string());
                        me.update(cx, |l, cx| l.set_display_field(key, v, w, cx))
                            .ok();
                    });
                    rows.push(
                        findable(div().id(row_id).aria_label(c.label))
                            .child(DisplayRow::new(c.label, seg))
                            .into_any_element(),
                    );
                }
                ControlKind::Select => {
                    let value = current.as_str().unwrap_or_default().to_string();
                    let mut sel = Select::new(control_id.clone(), value)
                        .size(SelectSize::Sm)
                        .filled_quiet();
                    for o in &c.options {
                        sel = sel.option(o.value, o.label);
                    }
                    let me = me.clone();
                    let sel = sel.on_change(move |v, w, cx| {
                        let v = Value::String(v.to_string());
                        me.update(cx, |l, cx| l.set_display_field(key, v, w, cx))
                            .ok();
                    });
                    rows.push(
                        findable(div().id(row_id).aria_label(c.label))
                            .child(DisplayRow::new(c.label, sel))
                            .into_any_element(),
                    );
                }
            }
        }
        // Reset puts the choices back, not the layout you're looking at or the zoom.
        let mut defaults =
            tasks_display_defaults(&self.place, d.rows, TimelineRoleDefaults::default());
        defaults.rows = moduo_tasks_core::display::tasks_display_base().rows;
        defaults.layout = d.layout;
        defaults.timeline_zoom = d.timeline_zoom;
        // Nothing chosen yet is the defaults, whatever the place's grouping falls back to.
        let chosen = self.displays.contains_key(&self.place) || self.group_by.is_some();
        let same = !chosen || defaults == d;
        let reset = Button::new("display-reset", "Reset to default")
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            // `px-2` (`display-menu.tsx`).
            .compact(true)
            .quiet(true)
            .disabled(same)
            .on_click(move |w, cx| {
                let defaults = defaults.clone();
                me.update(cx, |l, cx| l.choose(|d| *d = defaults, w, cx))
                    .ok();
            });
        findable(div().id("display-options").aria_label("Display options"))
            .w_full()
            .flex()
            .flex_col()
            .children(rows)
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_end()
                    .gap(sp(1.))
                    .px(sp(1.))
                    .pt(sp(1.))
                    .child(reset),
            )
            .into_any_element()
    }
}
