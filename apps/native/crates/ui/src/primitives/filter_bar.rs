//! The filter bar (`filter-bar.tsx`): "+ Filter" goes field → value in one menu (arrows, →, typing,
//! Enter, all from the keyboard); each condition is a chip that reads as a sentence, whose operator
//! and values are menus of their own and whose × removes it (focus goes to "+ Filter"). "N of M ·
//! Clear" follows. The bar knows nothing about what it filters: dimensions come from the caller.
//!
//! Controlled: the owner keeps the conditions and hears every change as the whole next list. The
//! "+ Filter" menu keeps a [`MenuState`]; the chips share one [`FilterBarState`] (one chip menu is
//! open at a time).

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{el, row, El, Tx};

use super::filter::{
    condition_value_text, describe_condition, operators_for, replace_condition,
    toggle_filter_value, FilterCondition, FilterDimension,
};
use super::menu::{DropdownMenu, MenuItem, MenuLens, MenuModel, MenuState};
use super::popover::Overlays;
use super::{Button, ButtonSize, ButtonVariant};
use crate::icon::{icon_in, IconName, IconSize};
use crate::space::sp;
use crate::style::{self, Tone};
use crate::text::{self, Family};
use crate::theme::{self, c};

/// The owner's change handler: the whole next list of conditions.
type OnChange<S> = Rc<dyn Fn(&mut S, Vec<FilterCondition>, &mut Tx)>;

/// What a bar's chips keep between view passes: the one chip menu that can be open, and which
/// segment opened it (`{bar}-{dimension}-op` or `-values`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct FilterBarState {
    pub menu: MenuState,
    pub open: Option<String>,
}

/// "+ Filter": the field → value menu.
pub struct FilterButton<S> {
    id: String,
    dimensions: Rc<Vec<FilterDimension>>,
    value: Vec<FilterCondition>,
    on_change: OnChange<S>,
    icon_only: bool,
}

impl<S: 'static> FilterButton<S> {
    /// `id` keys the trigger (the key [`FilterBar::focus_after_remove`] names).
    pub fn new(
        id: impl Into<String>,
        dimensions: Vec<FilterDimension>,
        value: Vec<FilterCondition>,
        on_change: impl Fn(&mut S, Vec<FilterCondition>, &mut Tx) + 'static,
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

    /// The trigger, with its menu pushed into `overlays` while `menu` is open.
    pub fn build(self, menu: &MenuState, lens: MenuLens<S>, overlays: &mut Overlays) -> El {
        let h = theme::px(Token::CtrlHSm);
        let mut trigger = row()
            .key(self.id.clone())
            .role("button")
            .label("Add filter")
            .focusable(true)
            .h(h)
            .items_center()
            .gap(sp(1.5))
            .radius(theme::px(Token::RadiusMd))
            .child(icon_in(
                IconName::ListFilter,
                IconSize::Sm,
                Token::Foreground,
            ));
        trigger = if self.icon_only {
            trigger.w(h).justify_center()
        } else {
            trigger.px(sp(2.0)).child(
                rune::text("Filter")
                    .font(text::font(
                        Family::Display,
                        Token::TextBase,
                        Token::FontWeightMedium,
                    ))
                    .color(c(Token::Foreground)),
            )
        };
        let trigger = style::state_layer(trigger, Tone::Quiet, false);
        let id = &self.id;
        let items = self
            .dimensions
            .iter()
            .map(|d| {
                let picked = self.value.iter().find(|c| c.dimension == d.id);
                let children = d
                    .options
                    .iter()
                    .map(|o| {
                        let on = picked.is_some_and(|c| c.values.contains(&o.value));
                        let (dim, val, now, change) = (
                            d.clone(),
                            o.value.clone(),
                            self.value.clone(),
                            self.on_change.clone(),
                        );
                        MenuItem::checkbox(format!("{id}-val-{}-{}", d.id, o.value), &o.label, on)
                            .keep_open()
                            .on_select_tx(move |s: &mut S, tx: &mut Tx| {
                                change(s, toggle_filter_value(&now, &dim, &val), tx)
                            })
                    })
                    .collect();
                MenuItem::submenu(format!("{id}-dim-{}", d.id), &d.label, children)
            })
            .collect();
        DropdownMenu::new(id.clone(), trigger, MenuModel::new(items), menu, lens).build(overlays)
    }
}

/// The active conditions as chips; nothing while none is active.
pub struct FilterBar<S> {
    id: String,
    dimensions: Rc<Vec<FilterDimension>>,
    value: Vec<FilterCondition>,
    on_change: OnChange<S>,
    counts: Option<(usize, usize)>,
    focus_after_remove: Option<String>,
}

/// One pressable segment of a chip (the operator, the values): a menu's trigger.
fn segment(key: &str, label: String) -> El {
    let seg = el()
        .key(key.to_string())
        .role("button")
        .label(label.clone())
        .focusable(true)
        .h_full()
        .px(sp(1.5))
        .items_center()
        .child(
            rune::text(label)
                .font(text::font(
                    Family::Display,
                    Token::TextSm,
                    Token::FontWeightRegular,
                ))
                .color(c(Token::Foreground)),
        );
    style::state_layer(seg, Tone::Quiet, false)
}

impl<S: 'static> FilterBar<S> {
    pub fn new(
        id: impl Into<String>,
        dimensions: Vec<FilterDimension>,
        value: Vec<FilterCondition>,
        on_change: impl Fn(&mut S, Vec<FilterCondition>, &mut Tx) + 'static,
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

    /// The "+ Filter" button (its key) that takes focus when a chip is removed.
    pub fn focus_after_remove(mut self, add_button: impl Into<String>) -> Self {
        self.focus_after_remove = Some(add_button.into());
        self
    }

    /// A segment that opens `model`: the live menu when it is the one open, else a trigger
    /// that opens it. Both sit in the same `{key}-anchor` row, so focus stays put.
    #[allow(clippy::too_many_arguments)]
    fn menu_segment(
        key: String,
        label: String,
        model: MenuModel<S>,
        state: &FilterBarState,
        lens: fn(&mut S) -> &mut FilterBarState,
        menu: MenuLens<S>,
        overlays: &mut Overlays,
    ) -> El {
        let trigger = segment(&key, label);
        if state.menu.is_open() && state.open.as_deref() == Some(key.as_str()) {
            return DropdownMenu::new(key, trigger, model, &state.menu, menu).build(overlays);
        }
        let opener = key.clone();
        row()
            .key(format!("{key}-anchor"))
            .h_full()
            .child(trigger.on_press(move |s: &mut S| {
                let st = lens(s);
                st.open = Some(opener.clone());
                st.menu.open();
            }))
    }

    /// The chips, with an open chip menu pushed into `overlays`. `lens` finds `state` again in
    /// handlers and `menu` its `menu` (`|s| &mut s.bar.menu`).
    pub fn build(
        self,
        state: &FilterBarState,
        lens: fn(&mut S) -> &mut FilterBarState,
        menu: MenuLens<S>,
        overlays: &mut Overlays,
    ) -> El {
        if self.value.is_empty() {
            return el().key(self.id.clone());
        }
        let muted = Token::MutedForeground;
        let body = text::font(Family::Display, Token::TextSm, Token::FontWeightRegular);
        let mut bar = row()
            .key(self.id.clone())
            .flex_wrap()
            .items_center()
            .gap(sp(1.5));
        for (index, cond) in self.value.iter().enumerate() {
            // A stale dimension gets no chip; Clear still drops it.
            let Some(dim) = self.dimensions.iter().find(|d| d.id == cond.dimension) else {
                continue;
            };
            let base = format!("{}-{}", self.id, dim.id);
            let sentence = describe_condition(cond, dim);

            let ops = operators_for(dim, cond.values.len())
                .into_iter()
                .map(|op| {
                    let (now, change, d) =
                        (self.value.clone(), self.on_change.clone(), dim.clone());
                    MenuItem::radio(
                        format!("{base}-op-{}", op.key()),
                        op.label(),
                        op == cond.operator,
                    )
                    .on_select_tx(move |s: &mut S, tx: &mut Tx| {
                        let mut next = now[index].clone();
                        next.operator = op;
                        change(s, replace_condition(&now, index, Some(next), &d), tx)
                    })
                })
                .collect();
            let values = dim
                .options
                .iter()
                .map(|o| {
                    let (now, change, d, v) = (
                        self.value.clone(),
                        self.on_change.clone(),
                        dim.clone(),
                        o.value.clone(),
                    );
                    MenuItem::checkbox(
                        format!("{base}-v-{}", o.value),
                        &o.label,
                        cond.values.contains(&o.value),
                    )
                    .keep_open()
                    .on_select_tx(move |s: &mut S, tx: &mut Tx| {
                        change(s, toggle_filter_value(&now, &d, &v), tx)
                    })
                })
                .collect();

            let (now, change, d) = (self.value.clone(), self.on_change.clone(), dim.clone());
            let target = self.focus_after_remove.clone();
            let remove = el()
                .key(format!("{base}-remove"))
                .role("button")
                .label(format!("Remove filter: {sentence}"))
                .focusable(true)
                .h_full()
                .px(sp(1.5))
                .items_center()
                .on_press_tx(move |s: &mut S, tx: &mut Tx| {
                    change(s, replace_condition(&now, index, None, &d), tx);
                    if let Some(t) = &target {
                        tx.focus(t.clone(), true);
                    }
                })
                .child(icon_in(IconName::X, IconSize::Sm, muted));

            let chip = row()
                .key(base.clone())
                .role("group")
                .label(sentence)
                .items_center()
                .h(theme::px(Token::CtrlHSm))
                .clip_rounded(theme::px(Token::RadiusMd))
                .radius(theme::px(Token::RadiusMd))
                .box_shadow(style::inset_ring(c(Token::Hairline)))
                .child(
                    el().px(sp(2.0))
                        .child(rune::text(dim.label.clone()).font(body).color(c(muted))),
                )
                .child(Self::menu_segment(
                    format!("{base}-op"),
                    cond.operator.label().to_string(),
                    MenuModel::new(ops),
                    state,
                    lens,
                    menu,
                    overlays,
                ))
                .child(Self::menu_segment(
                    format!("{base}-values"),
                    condition_value_text(cond, dim),
                    MenuModel::new(values),
                    state,
                    lens,
                    menu,
                    overlays,
                ))
                .child(style::state_layer(remove, Tone::Quiet, false));
            bar = bar.child(chip);
        }
        if let Some((m, t)) = self.counts {
            bar = bar.child(
                rune::text(format!("{m} of {t}"))
                    .key(format!("{}-counts", self.id))
                    .font(body)
                    .color(c(muted)),
            );
        }
        let clear = self.on_change.clone();
        bar.child(
            Button::new("Clear")
                .key(format!("{}-clear", self.id))
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .on_press_tx(move |s: &mut S, tx: &mut Tx| clear(s, Vec::new(), tx))
                .build(),
        )
    }
}
