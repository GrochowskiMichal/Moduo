//! The rail row (`nav-row.tsx`), the sidebar row of every module:
//! `[icon] label ……… [indicator] [count ⇄ + ⋯]`.
//!
//! - The count and the actions share one trailing slot: on hover the count fades out and the
//!   actions fade in where it was, so nothing reflows. ⋯ is a Tab stop, and a right press opens
//!   the same menu, so it is never hover-only.
//! - The current destination is not a selection: the neutral `state-active`, never the accent.
//! - F2, a double press or the menu's Rename edit the name in place: Enter saves, Esc throws the
//!   draft away, leaving the field saves; an empty name keeps the old one. Focus goes back to the row.

use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    div, prelude::*, App, ClickEvent, ElementId, Entity, FocusHandle, Hsla, KeyDownEvent,
    MouseButton, Role, SharedString, Subscription, Window,
};
use moduo_tokens::Token;

use super::menu::{ContextMenu, DropdownMenu, MenuModel};
use super::pressable::pressable;
use super::text_field::{FieldVariant, TextField, TextFieldEvent};
use super::AvatarHue;
use crate::icon::{Icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{style, theme};

type OnPress = Rc<dyn Fn(&mut Window, &mut App)>;
type OnRename = Rc<dyn Fn(&str, &mut Window, &mut App)>;
type BuildMenu = Rc<dyn Fn(RenameHandle) -> MenuModel>;

/// A rail row's fill: the current destination and a drop target take `state-active`.
pub fn nav_row_fill(current: bool, drop_target: bool, cx: &App) -> Option<Hsla> {
    (current || drop_target).then(|| theme::color(cx, Token::StateActive))
}

/// What a row keeps between frames: whether its name is being edited, and the field.
#[derive(Default)]
pub struct NavRowState {
    field: Option<Entity<TextField>>,
    seen_focus: bool,
    label: SharedString,
    main: Option<FocusHandle>,
    /// Focus goes back to the row on its next frame (the row is not drawn while editing).
    refocus: bool,
    on_rename: Option<OnRename>,
    _sub: Option<Subscription>,
}

/// Starts the row's inline rename (hand it to a menu item with `after_close`).
#[derive(Clone)]
pub struct RenameHandle {
    state: Entity<NavRowState>,
    field_id: SharedString,
}

impl RenameHandle {
    pub fn start(&self, window: &mut Window, cx: &mut App) {
        start(&self.state, &self.field_id, window, cx);
    }
}

fn start(state: &Entity<NavRowState>, field_id: &SharedString, window: &mut Window, cx: &mut App) {
    if state.read(cx).on_rename.is_none() || state.read(cx).field.is_some() {
        return;
    }
    let label = state.read(cx).label.clone();
    let id = ElementId::Name(field_id.clone());
    let field = cx.new(|cx| {
        TextField::single_line(id, window, cx)
            .variant(FieldVariant::Bare)
            .with_value(label, window, cx)
    });
    let owner = state.clone();
    let sub = window.subscribe(
        &field,
        cx,
        move |field, event: &TextFieldEvent, window, cx| match event {
            TextFieldEvent::Commit(_) => {
                let enter = field.read(cx).focus_handle(cx).is_focused(window);
                finish(&owner, true, enter, window, cx);
            }
            TextFieldEvent::Cancel => finish(&owner, false, true, window, cx),
            TextFieldEvent::Change(_) => {}
        },
    );
    state.update(cx, |s, cx| {
        s.field = Some(field.clone());
        s.seen_focus = false;
        s._sub = Some(sub);
        cx.notify();
    });
    window.defer(cx, move |window, cx| {
        let handle = field.read(cx).focus_handle(cx);
        handle.focus(window, cx);
        window.dispatch_action(Box::new(gpui_kit::component::input::SelectAll), cx);
    });
    window.refresh();
}

/// Ends a rename: saves a changed, non-empty name, and puts focus back on the row when asked.
fn finish(
    state: &Entity<NavRowState>,
    save: bool,
    refocus: bool,
    window: &mut Window,
    cx: &mut App,
) {
    let Some(field) = state.read(cx).field.clone() else {
        return;
    };
    let next = field.read(cx).value(cx).trim().to_string();
    let (label, rename, main) = state.update(cx, |s, cx| {
        s.field = None;
        s._sub = None;
        cx.notify();
        (s.label.clone(), s.on_rename.clone(), s.main.clone())
    });
    if save && !next.is_empty() && next != label.as_ref() {
        if let Some(f) = rename {
            f(&next, window, cx);
        }
    }
    let _ = main;
    if refocus {
        state.update(cx, |s, _| s.refocus = true);
    }
    window.refresh();
}

/// The leading dot for a row without an icon (a bucket, a calendar).
#[derive(IntoElement)]
pub struct NavRowDot {
    hue: AvatarHue,
}

impl NavRowDot {
    pub fn new(hue: AvatarHue) -> Self {
        Self { hue }
    }
}

impl RenderOnce for NavRowDot {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        div()
            .flex_none()
            .size(sp(2.))
            .rounded_full()
            .bg(self.hue.color(cx))
    }
}

/// One rail row.
#[derive(IntoElement)]
pub struct NavRow {
    id: SharedString,
    label: SharedString,
    icon: Option<gpui_kit::AnyElement>,
    count: Option<u32>,
    current: bool,
    unread: bool,
    disabled: bool,
    indicator: Option<gpui_kit::AnyElement>,
    menu: Option<BuildMenu>,
    on_select: Option<OnPress>,
    on_rename: Option<OnRename>,
    on_add: Option<OnPress>,
    add_label: Option<SharedString>,
    level: u8,
    drop_target: bool,
    dragging: bool,
}

impl NavRow {
    pub fn new(id: impl Into<SharedString>, label: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            icon: None,
            count: None,
            current: false,
            unread: false,
            disabled: false,
            indicator: None,
            menu: None,
            on_select: None,
            on_rename: None,
            on_add: None,
            add_label: None,
            level: 0,
            drop_target: false,
            dragging: false,
        }
    }

    /// A 16 px icon or a `NavRowDot`; keeps labels aligned.
    pub fn icon(mut self, el: impl IntoElement) -> Self {
        self.icon = Some(el.into_any_element());
        self
    }

    /// The trailing count; hidden at 0.
    pub fn count(mut self, n: u32) -> Self {
        self.count = Some(n);
        self
    }

    /// The destination you are on.
    pub fn current(mut self, v: bool) -> Self {
        self.current = v;
        self
    }

    /// Something new waits here: the strong weight, never a coloured pill.
    pub fn unread(mut self, v: bool) -> Self {
        self.unread = v;
        self
    }

    pub fn disabled(mut self, v: bool) -> Self {
        self.disabled = v;
        self
    }

    /// An always-visible mark before the slot (drift, unread); it never swaps.
    pub fn indicator(mut self, el: impl IntoElement) -> Self {
        self.indicator = Some(el.into_any_element());
        self
    }

    /// The row's actions, drawn as the ⋯ dropdown and as the context menu.
    pub fn menu(mut self, build: impl Fn(RenameHandle) -> MenuModel + 'static) -> Self {
        self.menu = Some(Rc::new(build));
        self
    }

    pub fn on_select(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_select = Some(Rc::new(f));
        self
    }

    /// Enables inline rename (F2, a double press, or the menu's Rename).
    pub fn on_rename(mut self, f: impl Fn(&str, &mut Window, &mut App) + 'static) -> Self {
        self.on_rename = Some(Rc::new(f));
        self
    }

    /// A hover "+" just before ⋯.
    pub fn on_add(
        mut self,
        label: impl Into<SharedString>,
        f: impl Fn(&mut Window, &mut App) + 'static,
    ) -> Self {
        self.add_label = Some(label.into());
        self.on_add = Some(Rc::new(f));
        self
    }

    /// Indent for nested rows (0, 1 or 2).
    pub fn level(mut self, level: u8) -> Self {
        self.level = level.min(2);
        self
    }

    pub fn drop_target(mut self, v: bool) -> Self {
        self.drop_target = v;
        self
    }

    pub fn dragging(mut self, v: bool) -> Self {
        self.dragging = v;
        self
    }
}

/// The ⋯ trigger: a slot button with no press of its own (its menu opens it).
pub(crate) fn slot_button(
    id: SharedString,
    icon: IconName,
    label: SharedString,
    group: SharedString,
    reveal: bool,
    window: &mut Window,
    cx: &mut App,
) -> impl IntoElement {
    let (el, _) = pressable(ElementId::Name(id), false, None, window, cx);
    let hover = theme::color(cx, Token::StateActive);
    let fg = theme::color(cx, Token::Foreground);
    el.aria_label(label.clone())
        .size(sp(5.))
        .flex()
        .items_center()
        .justify_center()
        .rounded(theme::px(cx, Token::RadiusSm))
        .text_color(theme::color(cx, Token::MutedForeground))
        .opacity(if reveal { 1. } else { 0. })
        .group_hover(group, |s| s.opacity(1.))
        .hover(move |s| s.bg(hover).text_color(fg))
        .tooltip(super::tooltip::tooltip(label))
        .tooltip_show_delay(super::tooltip::TOOLTIP_DELAY)
        .child(Icon::new(icon).size(IconSize::Sm))
}

/// A 20 px slot action (⋯, +), fading in on the row's hover, placed over the count.
#[allow(clippy::too_many_arguments)]
pub(crate) fn slot_action(
    id: SharedString,
    icon: IconName,
    label: SharedString,
    group: SharedString,
    right: gpui_kit::Pixels,
    on_press: Option<OnPress>,
    reveal: bool,
    window: &mut Window,
    cx: &mut App,
) -> impl IntoElement {
    let (el, _) = pressable(ElementId::Name(id), false, on_press, window, cx);
    let hover = theme::color(cx, Token::StateActive);
    let fg = theme::color(cx, Token::Foreground);
    let el = el
        .aria_label(label.clone())
        .size(sp(5.))
        .flex()
        .items_center()
        .justify_center()
        .rounded(theme::px(cx, Token::RadiusSm))
        .text_color(theme::color(cx, Token::MutedForeground))
        .opacity(if reveal { 1. } else { 0. })
        .group_hover(group, |s| s.opacity(1.))
        .hover(move |s| s.bg(hover).text_color(fg))
        .tooltip(super::tooltip::tooltip(label))
        .tooltip_show_delay(super::tooltip::TOOLTIP_DELAY)
        .child(Icon::new(icon).size(IconSize::Sm));
    div().absolute().top_0().right(right).child(el)
}

/// The trailing slot: the count, and the actions that fade in over it.
pub(crate) fn count_slot(
    id: &SharedString,
    count: Option<u32>,
    group: &SharedString,
    actions: usize,
    reveal: bool,
    cx: &App,
) -> gpui_kit::Div {
    let swaps = actions > 0;
    let show = count.filter(|n| *n > 0);
    text::font(
        div()
            .relative()
            .flex_none()
            .h(sp(5.))
            .flex()
            .items_center()
            .justify_end()
            .when(swaps, |el| el.min_w(sp(5.) * actions as f32)),
        Family::Sans,
        Token::TextXs,
        Token::FontWeightRegular,
        cx,
    )
    .text_color(theme::color(cx, Token::MutedForeground))
    .children(show.map(|n| {
        div()
            .id(ElementId::Name(format!("{id}-count").into()))
            .test_support()
            .when(swaps && reveal, |el| el.opacity(0.))
            .when(swaps, |el| el.group_hover(group.clone(), |s| s.opacity(0.)))
            .child(n.to_string())
    }))
}

impl RenderOnce for NavRow {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let state = window.use_keyed_state(
            ElementId::Name(format!("{}-nav", self.id).into()),
            cx,
            |_, _| NavRowState::default(),
        );
        let field_id = SharedString::from(format!("{}-name", self.id));
        let rename = RenameHandle {
            state: state.clone(),
            field_id: field_id.clone(),
        };
        let group = SharedString::from(format!("nav-{}", self.id));
        let editing = state.read(cx).field.clone();
        let fill = nav_row_fill(self.current, self.drop_target, cx);
        let fg = theme::color(
            cx,
            if self.current || self.unread || self.drop_target {
                Token::Foreground
            } else {
                Token::MutedForeground
            },
        );
        let hover_fill = theme::color(cx, Token::StateHover);
        let hover_fg = theme::color(cx, Token::Foreground);
        let pad = match self.level {
            0 => sp(2.),
            1 => sp(6.),
            _ => sp(10.),
        };
        let icon_slot = |icon: gpui_kit::AnyElement, cx: &App| {
            div()
                .flex_none()
                .w(theme::px(cx, Token::Icon))
                .flex()
                .items_center()
                .justify_center()
                .child(icon)
        };

        let mut row = div()
            .id(ElementId::Name(format!("{}-row", self.id).into()))
            .group(group.clone())
            .relative()
            .flex()
            .items_center()
            .gap(sp(2.5))
            .min_w_0()
            .h(theme::px(cx, Token::RowH))
            .pl(pad)
            .pr(sp(1.5))
            .rounded(theme::px(cx, Token::RadiusMd))
            .text_color(fg)
            .when_some(fill, |el, f| el.bg(f))
            .when(fill.is_none() && !self.disabled, |el| {
                el.hover(move |s| s.bg(hover_fill).text_color(hover_fg))
            })
            .when(self.drop_target, |el| {
                el.shadow(vec![style::inset_ring(theme::color_alpha(
                    cx,
                    Token::Primary,
                    60.0,
                ))])
            })
            .when(self.dragging, |el| el.opacity(super::DRAG_SOURCE_OPACITY))
            .when(self.disabled, |el| el.opacity(0.5));
        let weight = if self.unread {
            Token::FontWeightSemibold
        } else {
            Token::FontWeightMedium
        };

        if let Some(field) = editing {
            // Leaving the field saves (Enter and Esc arrive as its events).
            let focused = field.read(cx).focus_handle(cx).is_focused(window);
            let seen = state.read(cx).seen_focus;
            if focused && !seen {
                state.update(cx, |s, _| s.seen_focus = true);
            } else if !focused && seen {
                finish(&state, true, false, window, cx);
            }
            row = row
                .shadow(vec![crate::focus::ring_shadow(cx)])
                .children(self.icon.map(|i| icon_slot(i, cx)))
                .child(
                    text::font(
                        div().flex_1().min_w_0().h_full().flex().items_center(),
                        Family::Display,
                        Token::TextBase,
                        Token::FontWeightMedium,
                        cx,
                    )
                    .child(field),
                );
        } else {
            let (main, handle) = pressable(
                ElementId::Name(self.id.clone()),
                self.disabled,
                None,
                window,
                cx,
            );
            let refocus = state.update(cx, |s, _| {
                s.label = self.label.clone();
                s.main = Some(handle.clone());
                s.on_rename = self.on_rename.clone();
                std::mem::take(&mut s.refocus)
            });
            if refocus {
                handle.focus(window, cx);
            }
            let select = self.on_select.clone();
            let dbl = state.clone();
            let f2 = state.clone();
            let can_rename = self.on_rename.is_some() && !self.disabled;
            let (dbl_id, f2_id) = (field_id.clone(), field_id.clone());
            let focus_right = handle.clone();
            let main = text::font(
                main.role(Role::Button)
                    .aria_selected(self.current)
                    .aria_label(self.label.clone())
                    .flex_1()
                    .min_w_0()
                    .h_full()
                    .flex()
                    .items_center()
                    .gap(sp(2.5))
                    .when(!self.disabled, |el| {
                        el.on_click(move |e: &ClickEvent, window, cx| {
                            if can_rename && e.click_count() >= 2 {
                                start(&dbl, &dbl_id, window, cx);
                            } else if let Some(f) = &select {
                                f(window, cx);
                            }
                        })
                        .on_key_down(move |e: &KeyDownEvent, window, cx| {
                            if can_rename
                                && e.keystroke.key == "f2"
                                && !e.keystroke.modifiers.modified()
                            {
                                cx.stop_propagation();
                                start(&f2, &f2_id, window, cx);
                            }
                        })
                        // A right press puts focus on the row first, so the menu hands it back here.
                        .on_mouse_down(MouseButton::Right, move |_, window, cx| {
                            focus_right.focus(window, cx)
                        })
                    }),
                Family::Display,
                Token::TextBase,
                weight,
                cx,
            )
            .children(self.icon.map(|i| icon_slot(i, cx)))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .child(self.label.clone()),
            );
            row = row.child(main);
        }

        let actions = usize::from(self.menu.is_some()) + usize::from(self.on_add.is_some());
        // Keyboard focus in the row shows the actions too, so they are never hover-only.
        let reveal = window.last_input_was_keyboard()
            && state
                .read(cx)
                .main
                .as_ref()
                .is_some_and(|m| m.is_focused(window));
        let mut slot = count_slot(&self.id, self.count, &group, actions, reveal, cx);
        if !self.disabled {
            if let Some(add) = self.on_add.clone() {
                let label = self
                    .add_label
                    .clone()
                    .unwrap_or_else(|| format!("Add to {}", self.label).into());
                let right = if self.menu.is_some() { sp(5.) } else { sp(0.) };
                slot = slot.child(slot_action(
                    format!("{}-add", self.id).into(),
                    IconName::Plus,
                    label,
                    group.clone(),
                    right,
                    Some(add),
                    reveal,
                    window,
                    cx,
                ));
            }
            if let Some(build) = self.menu.clone() {
                let trigger = slot_button(
                    format!("{}-more", self.id).into(),
                    IconName::Ellipsis,
                    format!("{} options", self.label).into(),
                    group.clone(),
                    reveal,
                    window,
                    cx,
                );
                let r = rename.clone();
                slot = slot.child(div().absolute().top_0().right_0().size(sp(5.)).child(
                    DropdownMenu::new(format!("{}-more", self.id), trigger, move |_, _| {
                        build(r.clone())
                    }),
                ));
            }
        }
        let row = row
            .children(
                self.indicator
                    .map(|i| div().flex_none().flex().items_center().child(i)),
            )
            .child(slot);
        match self.menu.filter(|_| !self.disabled) {
            Some(build) => ContextMenu::new(format!("{}-ctx", self.id), row, move |_, _| {
                build(rename.clone())
            })
            .grow(false)
            .into_any_element(),
            None => row.into_any_element(),
        }
    }
}
