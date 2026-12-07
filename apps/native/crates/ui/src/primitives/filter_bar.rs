//! The filter bar (`filter-bar.tsx`): "+ Filter" goes field → value in one menu (arrows, →, typing,
//! Enter, all from the keyboard); each condition is a chip that reads as a sentence, whose operator
//! and values are menus of their own and whose × removes it (focus goes to "+ Filter"). "N of M ·
//! Clear" follows. The bar knows nothing about what it filters: dimensions come from the caller.

use std::collections::HashMap;
use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{div, prelude::*, App, ElementId, FocusHandle, Global, Role, SharedString, Window};
use moduo_tokens::Token;

use super::filter::{
    condition_value_text, describe_condition, operators_for, replace_condition,
    toggle_filter_value, FilterCondition, FilterDimension,
};
use super::menu::{DropdownMenu, MenuItem, MenuModel};
use super::pressable::pressable;
use super::{Button, ButtonSize, ButtonVariant};
use crate::icon::{Icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{style, theme};

type OnChange = Rc<dyn Fn(Vec<FilterCondition>, &mut Window, &mut App)>;

/// Where "+ Filter" buttons are, by id, so a removed chip can hand focus to one.
#[derive(Default)]
struct AddButtons(HashMap<SharedString, FocusHandle>);
impl Global for AddButtons {}

/// "+ Filter": the field → value menu.
#[derive(IntoElement)]
pub struct FilterButton {
    id: SharedString,
    dimensions: Rc<Vec<FilterDimension>>,
    value: Vec<FilterCondition>,
    on_change: OnChange,
    icon_only: bool,
}

impl FilterButton {
    pub fn new(
        id: impl Into<SharedString>,
        dimensions: Vec<FilterDimension>,
        value: Vec<FilterCondition>,
        on_change: impl Fn(Vec<FilterCondition>, &mut Window, &mut App) + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            dimensions: Rc::new(dimensions),
            value,
            on_change: Rc::new(on_change),
            icon_only: false,
        }
    }

    /// The icon alone (a narrow toolbar); it keeps its name.
    pub fn icon_only(mut self, on: bool) -> Self {
        self.icon_only = on;
        self
    }
}

impl RenderOnce for FilterButton {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let (el, handle) = pressable(ElementId::Name(self.id.clone()), false, None, window, cx);
        cx.default_global::<AddButtons>()
            .0
            .insert(self.id.clone(), handle);
        let hover = theme::color(cx, Token::StateHover);
        let h = theme::px(cx, Token::CtrlHSm);
        let trigger = text::font(
            el.role(Role::Button)
                .aria_label("Add filter")
                .h(h)
                .flex()
                .items_center()
                .gap(sp(1.5))
                .when(self.icon_only, |el| el.w(h).justify_center())
                .when(!self.icon_only, |el| el.px(sp(2.)))
                .rounded(theme::px(cx, Token::RadiusMd))
                .text_color(theme::color(cx, Token::Foreground))
                .hover(move |s| s.bg(hover)),
            Family::Display,
            Token::TextBase,
            Token::FontWeightMedium,
            cx,
        )
        .child(Icon::new(IconName::ListFilter).size(IconSize::Sm))
        .when(!self.icon_only, |el| el.child("Filter"));
        let (id, dims, value, change) = (
            self.id.clone(),
            self.dimensions.clone(),
            self.value.clone(),
            self.on_change.clone(),
        );
        DropdownMenu::new(self.id.clone(), trigger, move |_, _| {
            let items = dims
                .iter()
                .map(|d| {
                    let picked = value.iter().find(|c| c.dimension == d.id);
                    let children = d
                        .options
                        .iter()
                        .map(|o| {
                            let on = picked.is_some_and(|c| c.values.contains(&o.value));
                            let (dim, val, now, change) =
                                (d.clone(), o.value.clone(), value.clone(), change.clone());
                            MenuItem::checkbox(
                                format!("{id}-val-{}-{}", d.id, o.value),
                                o.label.clone(),
                                on,
                            )
                            .keep_open()
                            .on_select(move |window, cx| {
                                change(toggle_filter_value(&now, &dim, &val), window, cx)
                            })
                        })
                        .collect();
                    MenuItem::submenu(format!("{id}-dim-{}", d.id), d.label.clone(), children)
                })
                .collect();
            MenuModel::new(items)
        })
    }
}

/// The active conditions as chips; nothing while none is active.
#[derive(IntoElement)]
pub struct FilterBar {
    id: SharedString,
    dimensions: Rc<Vec<FilterDimension>>,
    value: Vec<FilterCondition>,
    on_change: OnChange,
    counts: Option<(usize, usize)>,
    focus_after_remove: Option<SharedString>,
}

impl FilterBar {
    pub fn new(
        id: impl Into<SharedString>,
        dimensions: Vec<FilterDimension>,
        value: Vec<FilterCondition>,
        on_change: impl Fn(Vec<FilterCondition>, &mut Window, &mut App) + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            dimensions: Rc::new(dimensions),
            value,
            on_change: Rc::new(on_change),
            counts: None,
            focus_after_remove: None,
        }
    }

    /// "N of M": how many items pass, of how many.
    pub fn counts(mut self, matched: usize, total: usize) -> Self {
        self.counts = Some((matched, total));
        self
    }

    /// The "+ Filter" button (its id) that takes focus when a chip is removed.
    pub fn focus_after_remove(mut self, add_button: impl Into<SharedString>) -> Self {
        self.focus_after_remove = Some(add_button.into());
        self
    }
}

fn segment(id: String, label: SharedString, window: &mut Window, cx: &mut App) -> impl IntoElement {
    let (el, _) = pressable(ElementId::Name(id.into()), false, None, window, cx);
    let hover = theme::color(cx, Token::StateHover);
    el.h_full()
        .flex()
        .items_center()
        .px(sp(1.5))
        .hover(move |s| s.bg(hover))
        .child(text::Label::new(label))
}

impl RenderOnce for FilterBar {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        if self.value.is_empty() {
            return div().into_any_element();
        }
        let muted = theme::color(cx, Token::MutedForeground);
        let mut row = text::font(
            div().flex().flex_wrap().items_center().gap(sp(1.5)),
            Family::Display,
            Token::TextSm,
            Token::FontWeightRegular,
            cx,
        );
        for (index, c) in self.value.iter().enumerate() {
            // A stale dimension gets no chip; Clear still drops it.
            let Some(dim) = self.dimensions.iter().find(|d| d.id == c.dimension) else {
                continue;
            };
            let base = format!("{}-{}", self.id, dim.id);
            let (now, change, d) = (self.value.clone(), self.on_change.clone(), dim.clone());
            let op_menu = {
                let (now, change, d, base) = (now.clone(), change.clone(), d.clone(), base.clone());
                let current = c.operator;
                let count = c.values.len();
                move |_: &mut Window, _: &mut App| {
                    MenuModel::new(
                        operators_for(&d, count)
                            .into_iter()
                            .map(|op| {
                                let (now, change, d) = (now.clone(), change.clone(), d.clone());
                                MenuItem::radio(
                                    format!("{base}-op-{}", op.key()),
                                    op.label(),
                                    op == current,
                                )
                                .on_select(move |window, cx| {
                                    let mut next = now[index].clone();
                                    next.operator = op;
                                    change(
                                        replace_condition(&now, index, Some(next), &d),
                                        window,
                                        cx,
                                    )
                                })
                            })
                            .collect(),
                    )
                }
            };
            let values_menu = {
                let (now, change, d, base) = (now.clone(), change.clone(), d.clone(), base.clone());
                let picked = c.values.clone();
                move |_: &mut Window, _: &mut App| {
                    MenuModel::new(
                        d.options
                            .iter()
                            .map(|o| {
                                let (now, change, d, v) =
                                    (now.clone(), change.clone(), d.clone(), o.value.clone());
                                MenuItem::checkbox(
                                    format!("{base}-v-{}", o.value),
                                    o.label.clone(),
                                    picked.contains(&o.value),
                                )
                                .keep_open()
                                .on_select(move |window, cx| {
                                    change(toggle_filter_value(&now, &d, &v), window, cx)
                                })
                            })
                            .collect(),
                    )
                }
            };
            let target = self.focus_after_remove.clone();
            let (remove, _) = pressable(
                ElementId::Name(format!("{base}-remove").into()),
                false,
                Some(Rc::new(move |window: &mut Window, cx: &mut App| {
                    change(replace_condition(&now, index, None, &d), window, cx);
                    let handle = target
                        .as_ref()
                        .and_then(|t| cx.default_global::<AddButtons>().0.get(t).cloned());
                    if let Some(h) = handle {
                        h.focus(window, cx);
                    }
                })),
                window,
                cx,
            );
            let sentence: SharedString = describe_condition(c, dim).into();
            let op_trigger = segment(format!("{base}-op"), c.operator.label().into(), window, cx);
            let values_trigger = segment(
                format!("{base}-values"),
                condition_value_text(c, dim).into(),
                window,
                cx,
            );
            let chip = div()
                .id(ElementId::Name(base.clone().into()))
                .test_support()
                .role(Role::Group)
                .aria_label(sentence.clone())
                .flex()
                .items_center()
                .h(theme::px(cx, Token::CtrlHSm))
                .overflow_hidden()
                .rounded(theme::px(cx, Token::RadiusMd))
                .shadow(vec![style::inset_ring(theme::color(cx, Token::Hairline))])
                .text_color(theme::color(cx, Token::Foreground))
                .child(div().px(sp(2.)).text_color(muted).child(dim.label.clone()))
                .child(DropdownMenu::new(format!("{base}-op"), op_trigger, op_menu))
                .child(DropdownMenu::new(
                    format!("{base}-values"),
                    values_trigger,
                    values_menu,
                ))
                .child(
                    remove
                        .aria_label(SharedString::from(format!("Remove filter: {sentence}")))
                        .h_full()
                        .px(sp(1.5))
                        .flex()
                        .items_center()
                        .text_color(muted)
                        .child(Icon::new(IconName::X).size(IconSize::Sm)),
                );
            row = row.child(chip);
        }
        if let Some((m, t)) = self.counts {
            row = row.child(div().text_color(muted).child(format!("{m} of {t}")));
        }
        let clear = self.on_change.clone();
        row.child(
            Button::new(
                ElementId::Name(format!("{}-clear", self.id).into()),
                "Clear",
            )
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            .on_click(move |window, cx| clear(Vec::new(), window, cx)),
        )
        .into_any_element()
    }
}
