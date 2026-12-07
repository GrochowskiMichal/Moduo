//! The add-filter menu (`filter-bar.tsx` `FilterMenu`, `w-64 p-0` in a popover): a "Filter…" field
//! over the dimensions, each with its icon and a chevron; a dimension opens its values with a
//! check on the picked ones; Backspace on an empty field steps back. Typing narrows the list and
//! adds every dimension's matching values ("Priority › High"). The menu knows nothing of what it
//! filters: the caller hands it dimensions and the picked values, and hears each toggle.

use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    div, prelude::*, AnyElement, App, Context, ElementId, Entity, KeyDownEvent, Role, SharedString,
    Subscription, Window,
};
use moduo_tokens::Token;

use super::text_field::{FieldVariant, TextField, TextFieldEvent};
use crate::icon::{Icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

/// One value of a dimension.
#[derive(Clone, Debug, PartialEq)]
pub struct FilterMenuOption {
    pub value: String,
    pub label: String,
}

/// One dimension: its id, label, icon and values.
#[derive(Clone, Debug, PartialEq)]
pub struct FilterMenuDimension {
    pub id: String,
    pub label: String,
    pub icon: Option<IconName>,
    pub options: Vec<FilterMenuOption>,
}

type OnToggle = Rc<dyn Fn(&str, &str, &mut Window, &mut App)>;

pub struct FilterMenu {
    id: SharedString,
    field: Entity<TextField>,
    dimensions: Vec<FilterMenuDimension>,
    /// Picked values as (dimension, value).
    picked: Vec<(String, String)>,
    open_dimension: Option<String>,
    query: String,
    highlight: usize,
    on_toggle: Option<OnToggle>,
    _subscription: Subscription,
}

impl FilterMenu {
    pub fn new(id: impl Into<SharedString>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let id = id.into();
        let field = cx.new(|cx| {
            TextField::single_line(ElementId::Name(format!("{id}-input").into()), window, cx)
                .variant(FieldVariant::Bare)
                .placeholder("Filter…")
                .focus_ring(false)
        });
        let sub = cx.subscribe_in(&field, window, |m, _, e: &TextFieldEvent, _, cx| {
            if let TextFieldEvent::Change(q) = e {
                m.query = q.to_string();
                m.highlight = 0;
                cx.notify();
            }
        });
        Self {
            id,
            field,
            dimensions: Vec::new(),
            picked: Vec::new(),
            open_dimension: None,
            query: String::new(),
            highlight: 0,
            on_toggle: None,
            _subscription: sub,
        }
    }

    /// What it offers and what is picked, handed in each frame by the owner.
    pub fn set(&mut self, dimensions: Vec<FilterMenuDimension>, picked: Vec<(String, String)>) {
        self.dimensions = dimensions;
        self.picked = picked;
    }

    pub fn on_toggle(&mut self, f: impl Fn(&str, &str, &mut Window, &mut App) + 'static) {
        self.on_toggle = Some(Rc::new(f));
    }

    /// Back to the dimension list with an empty field (each time it opens).
    pub fn reset(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.open_dimension = None;
        self.query.clear();
        self.highlight = 0;
        self.field.update(cx, |f, cx| f.set_value("", window, cx));
    }

    /// The field's focus handle (focused when the menu opens).
    pub fn field_focus(&self, cx: &App) -> gpui_kit::FocusHandle {
        self.field.read(cx).focus_handle(cx)
    }

    fn matches(&self, label: &str) -> bool {
        let q = self.query.trim().to_lowercase();
        q.is_empty() || label.to_lowercase().contains(&q)
    }

    fn row(
        &self,
        ix: usize,
        id: String,
        name: String,
        lead: Option<AnyElement>,
        trail: AnyElement,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let c = |t: Token| theme::color(cx, t);
        let lit = ix == self.highlight;
        let me = cx.entity().downgrade();
        let row = div()
            .id(ElementId::Name(id.clone().into()))
            .test_support()
            .role(Role::ListBoxOption)
            .aria_label(SharedString::from(name.clone()))
            .aria_selected(lit)
            .flex()
            .items_center()
            .gap(sp(2.))
            .px(sp(2.))
            .h(super::menu::snapped_item_height(ix, cx))
            .rounded(theme::px(cx, Token::RadiusSm))
            .text_color(if lit {
                c(Token::Foreground)
            } else {
                c(Token::PopoverForeground)
            })
            .when(lit, |el| el.bg(c(Token::StateActive)))
            .children(lead)
            .child(text::line(name).flex_1())
            .child(trail)
            .on_mouse_move(move |_, _, cx| {
                me.update(cx, |m, cx| {
                    if m.highlight != ix {
                        m.highlight = ix;
                        cx.notify();
                    }
                })
                .ok();
            });
        text::font(
            row,
            Family::Sans,
            Token::TextSm,
            Token::FontWeightRegular,
            cx,
        )
        .into_any_element()
    }

    fn icon(i: IconName, cx: &App) -> AnyElement {
        Icon::new(i)
            .size(IconSize::Sm)
            .color(theme::color(cx, Token::MutedForeground))
            .into_any_element()
    }

    fn check(&self, on: bool, cx: &App) -> AnyElement {
        div()
            .when(!on, |el| el.opacity(0.))
            .child(
                Icon::new(IconName::Check)
                    .size(IconSize::Sm)
                    .color(theme::color(cx, Token::Foreground)),
            )
            .into_any_element()
    }
}

impl Render for FilterMenu {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let mut rows: Vec<AnyElement> = Vec::new();
        let me = cx.entity().downgrade();
        let open = self
            .open_dimension
            .as_ref()
            .and_then(|d| self.dimensions.iter().find(|x| &x.id == d))
            .cloned();
        let mut ix = 0;
        if let Some(dim) = open {
            for o in dim.options.iter().filter(|o| self.matches(&o.label)) {
                let on = self
                    .picked
                    .iter()
                    .any(|(d, v)| *d == dim.id && *v == o.value);
                let trail = self.check(on, cx);
                let row = self.row(
                    ix,
                    format!("filter-{}-{}", dim.id, o.value),
                    o.label.clone(),
                    None,
                    trail,
                    cx,
                );
                let (me, d, v) = (me.clone(), dim.id.clone(), o.value.clone());
                rows.push(
                    div()
                        .id(ElementId::Name(
                            format!("filter-pick-{}-{}", dim.id, o.value).into(),
                        ))
                        .on_click(move |_, w, cx| {
                            if let Some(m) = me.upgrade() {
                                let f = m.read(cx).on_toggle.clone();
                                if let Some(f) = f {
                                    f(&d, &v, w, cx);
                                }
                            }
                        })
                        .child(row)
                        .into_any_element(),
                );
                ix += 1;
            }
        } else {
            let dims: Vec<FilterMenuDimension> = self
                .dimensions
                .iter()
                .filter(|d| self.matches(&d.label))
                .cloned()
                .collect();
            for d in dims {
                let lead = d.icon.map(|i| Self::icon(i, cx));
                let trail = Self::icon(IconName::ChevronRight, cx);
                let row = self.row(
                    ix,
                    format!("filter-dim-{}", d.id),
                    d.label.clone(),
                    lead,
                    trail,
                    cx,
                );
                let (me, id) = (me.clone(), d.id.clone());
                rows.push(
                    div()
                        .id(ElementId::Name(format!("filter-open-{}", d.id).into()))
                        .on_click(move |_, w, cx| {
                            me.update(cx, |m, cx| {
                                m.open_dimension = Some(id.clone());
                                m.query.clear();
                                m.highlight = 0;
                                m.field.update(cx, |f, cx| f.set_value("", w, cx));
                                cx.notify();
                            })
                            .ok();
                        })
                        .child(row)
                        .into_any_element(),
                );
                ix += 1;
            }
            if !self.query.trim().is_empty() {
                let dims = self.dimensions.clone();
                for d in dims {
                    for o in d.options.iter().filter(|o| self.matches(&o.label)) {
                        let on = self.picked.iter().any(|(x, v)| *x == d.id && *v == o.value);
                        let trail = self.check(on, cx);
                        let row = self.row(
                            ix,
                            format!("filter-jump-{}-{}", d.id, o.value),
                            format!("{} › {}", d.label, o.label),
                            None,
                            trail,
                            cx,
                        );
                        let (me, dd, v) = (me.clone(), d.id.clone(), o.value.clone());
                        rows.push(
                            div()
                                .id(ElementId::Name(
                                    format!("filter-jump-pick-{}-{}", d.id, o.value).into(),
                                ))
                                .on_click(move |_, w, cx| {
                                    if let Some(m) = me.upgrade() {
                                        let f = m.read(cx).on_toggle.clone();
                                        if let Some(f) = f {
                                            f(&dd, &v, w, cx);
                                        }
                                    }
                                })
                                .child(row)
                                .into_any_element(),
                        );
                        ix += 1;
                    }
                }
            }
        }
        let c = |t: Token| theme::color(cx, t);
        if rows.is_empty() {
            rows.push(
                text::font(
                    div().py(sp(6.)).text_center(),
                    Family::Sans,
                    Token::TextSm,
                    Token::FontWeightRegular,
                    cx,
                )
                .text_color(c(Token::MutedForeground))
                .child("No matches.")
                .into_any_element(),
            );
        }
        let back = cx.entity().downgrade();
        div()
            .id(ElementId::Name(format!("{}-body", self.id).into()))
            .test_support()
            .w_full()
            .flex()
            .flex_col()
            .text_color(c(Token::PopoverForeground))
            .on_key_down(move |e: &KeyDownEvent, _, cx| {
                if e.keystroke.key == "backspace" {
                    back.update(cx, |m, cx| {
                        if m.query.is_empty() && m.open_dimension.take().is_some() {
                            cx.notify();
                        }
                    })
                    .ok();
                }
            })
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(sp(2.))
                    .px(sp(3.))
                    .border_b_1()
                    .border_color(c(Token::Border))
                    // `CommandInput`'s `size-4` search icon.
                    .child(
                        Icon::new(IconName::Search)
                            .size(IconSize::Md)
                            .color(theme::color(cx, Token::MutedForeground)),
                    )
                    .child(
                        div()
                            .flex_1()
                            .h(sp(11.))
                            .flex()
                            .items_center()
                            .child(self.field.clone()),
                    ),
            )
            .child(
                div()
                    .id(ElementId::Name(format!("{}-list", self.id).into()))
                    .flex()
                    .flex_col()
                    .p(sp(1.))
                    .max_h(sp(80.))
                    .overflow_y_scroll()
                    .children(rows),
            )
    }
}
