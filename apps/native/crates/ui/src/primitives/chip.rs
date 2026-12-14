//! The chip (`chip.tsx`): picker pills, references and filter chips are all this. At rest a
//! hairline ring and no fill; set or active, the neutral active fill. `sm` sits on the small control
//! rung, `xs` on the inline rung. A remove × has its own label and a 24 px target that does not
//! grow the chip. `PickerPill` opens a menu or a popover and names both field and value.

use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{div, prelude::*, AnyElement, App, ElementId, Role, SharedString, Window};
use moduo_tokens::Token;

use super::menu::{DropdownMenu, MenuModel};
use super::popover::{Align, Popover};
use super::pressable::pressable;
use crate::icon::{Icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{style, theme};

type OnPress = Rc<dyn Fn(&mut Window, &mut App)>;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ChipSize {
    /// The small control rung, 14 px text.
    #[default]
    Sm,
    /// The inline rung, 13 px text, inside a line of text or a row.
    Xs,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ChipShape {
    #[default]
    Md,
    /// A pill.
    Full,
}

/// A chip's surface on any element (a reaction chip lays out its own emoji and count).
pub fn chip_surface<E: Styled>(
    el: E,
    size: ChipSize,
    shape: ChipShape,
    active: bool,
    cx: &App,
) -> E {
    shell(el, size, shape, active, cx)
}

fn shell<E: Styled>(el: E, size: ChipSize, shape: ChipShape, active: bool, cx: &App) -> E {
    let (h, gap, pad, text_size) = match size {
        ChipSize::Sm => (Token::CtrlHSm, sp(1.5), sp(2.), Token::TextBase),
        ChipSize::Xs => (Token::CtrlHXs, sp(1.), sp(1.5), Token::TextSm),
    };
    let el = el
        .flex_none()
        .max_w_full()
        .min_w_0()
        .flex()
        .items_center()
        .whitespace_nowrap()
        .h(theme::px(cx, h))
        .gap(gap)
        .px(pad)
        .text_color(theme::color(cx, Token::Foreground))
        .shadow(vec![style::inset_ring(theme::color(cx, Token::Hairline))]);
    let el = match shape {
        ChipShape::Md => el.rounded(theme::px(cx, Token::RadiusMd)),
        ChipShape::Full => el.rounded_full(),
    };
    let el = if active {
        el.bg(theme::color(cx, Token::StateActive))
    } else {
        el
    };
    text::font(el, Family::Display, text_size, Token::FontWeightRegular, cx)
}

/// A chip: static, or a button with `on_click`, with an optional ×.
#[derive(IntoElement)]
pub struct Chip {
    id: SharedString,
    label: SharedString,
    size: ChipSize,
    shape: ChipShape,
    active: bool,
    icon: Option<IconName>,
    on_click: Option<OnPress>,
    on_remove: Option<OnPress>,
    remove_label: SharedString,
    remove_on_hover: bool,
}

impl Chip {
    pub fn new(id: impl Into<SharedString>, label: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            size: ChipSize::Sm,
            shape: ChipShape::Md,
            active: false,
            icon: None,
            on_click: None,
            on_remove: None,
            remove_label: "Remove".into(),
            remove_on_hover: false,
        }
    }

    pub fn size(mut self, size: ChipSize) -> Self {
        self.size = size;
        self
    }

    pub fn shape(mut self, shape: ChipShape) -> Self {
        self.shape = shape;
        self
    }

    /// Set, on or filtering: the neutral active fill.
    pub fn active(mut self, active: bool) -> Self {
        self.active = active;
        self
    }

    pub fn icon(mut self, icon: IconName) -> Self {
        self.icon = Some(icon);
        self
    }

    /// Makes the chip one button (a filter toggle).
    pub fn on_click(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_click = Some(Rc::new(f));
        self
    }

    /// Adds a trailing ×: the chip becomes two controls side by side.
    pub fn on_remove(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_remove = Some(Rc::new(f));
        self
    }

    pub fn remove_label(mut self, label: impl Into<SharedString>) -> Self {
        self.remove_label = label.into();
        self
    }

    /// The × shows only while the chip is hovered.
    pub fn remove_on_hover(mut self, on: bool) -> Self {
        self.remove_on_hover = on;
        self
    }
}

impl RenderOnce for Chip {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let group = SharedString::from(format!("chip-{}", self.id));
        let id = ElementId::Name(self.id.clone());
        let base: super::pressable::Pressable = match self.on_click.clone() {
            Some(f) => {
                let (el, _) = pressable(id, false, Some(f), window, cx);
                let hover = theme::color(
                    cx,
                    if self.active {
                        Token::StateActiveHover
                    } else {
                        Token::StateHover
                    },
                );
                el.hover(move |s| s.bg(hover))
            }
            None => div().id(id).test_support(),
        };
        let el = shell(base, self.size, self.shape, self.active, cx)
            .group(group.clone())
            .aria_label(self.label.clone())
            .children(
                self.icon
                    .map(|i| Icon::new(i).size(IconSize::Sm).color(muted)),
            )
            .child(text::line(self.label));
        match self.on_remove {
            Some(f) => {
                let (remove, _) = pressable(
                    ElementId::Name(format!("{}-remove", self.id).into()),
                    false,
                    Some(f),
                    window,
                    cx,
                );
                let fg = theme::color(cx, Token::Foreground);
                // The target reaches --hit-min around the icon without growing the chip.
                let icon = gpui_kit::px(IconSize::Sm.px(theme::tokens(cx)));
                let pad = ((theme::px(cx, Token::HitMin) - icon) / 2.).max(sp(0.));
                let remove = remove
                    .p(pad)
                    .m(-pad)
                    .aria_label(self.remove_label.clone())
                    .mr(-sp(0.5))
                    .flex_none()
                    .flex()
                    .items_center()
                    .rounded(theme::px(cx, Token::RadiusSm))
                    .text_color(muted)
                    .hover(move |s| s.text_color(fg))
                    .when(self.remove_on_hover, |el| {
                        el.opacity(0.).group_hover(group, |s| s.opacity(1.))
                    })
                    .child(Icon::new(IconName::X).size(IconSize::Sm));
                el.child(remove)
            }
            None => el,
        }
    }
}

type BuildMenu = Rc<dyn Fn(&mut Window, &mut App) -> MenuModel>;
type BuildContent = Rc<dyn Fn(&mut Window, &mut App) -> AnyElement>;

enum Picker {
    Menu(BuildMenu),
    Popover(BuildContent),
}

/// A chip that opens a picker. Unset: the field's name, muted, on the hairline. Set: the value on
/// the active fill. Its name always carries both ("Due: Oct 16").
#[derive(IntoElement)]
pub struct PickerPill {
    id: SharedString,
    label: SharedString,
    value: Option<SharedString>,
    picker: Picker,
    align: Align,
    size: ChipSize,
    icon: Option<IconName>,
    lead: Option<AnyElement>,
}

impl PickerPill {
    pub fn menu(
        id: impl Into<SharedString>,
        label: impl Into<SharedString>,
        value: Option<SharedString>,
        model: impl Fn(&mut Window, &mut App) -> MenuModel + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            value,
            picker: Picker::Menu(Rc::new(model)),
            align: Align::Start,
            size: ChipSize::Sm,
            icon: None,
            lead: None,
        }
    }

    pub fn popover(
        id: impl Into<SharedString>,
        label: impl Into<SharedString>,
        value: Option<SharedString>,
        content: impl Fn(&mut Window, &mut App) -> AnyElement + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            value,
            picker: Picker::Popover(Rc::new(content)),
            align: Align::Start,
            size: ChipSize::Sm,
            icon: None,
            lead: None,
        }
    }

    pub fn align(mut self, align: Align) -> Self {
        self.align = align;
        self
    }

    pub fn size(mut self, size: ChipSize) -> Self {
        self.size = size;
        self
    }

    /// The field's icon, muted, before the words (`ChipIcon`).
    pub fn icon(mut self, icon: IconName) -> Self {
        self.icon = Some(icon);
        self
    }

    /// Something drawn before the words (an avatar, a priority glyph).
    pub fn lead(mut self, lead: impl IntoElement) -> Self {
        self.lead = Some(lead.into_any_element());
        self
    }
}

impl RenderOnce for PickerPill {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let set = self.value.as_ref().is_some_and(|v| !v.is_empty());
        let name: SharedString = match &self.value {
            Some(v) if set => format!("{}: {v}", self.label).into(),
            _ => self.label.clone(),
        };
        let (el, _) = pressable(ElementId::Name(self.id.clone()), false, None, window, cx);
        let hover = theme::color(
            cx,
            if set {
                Token::StateActiveHover
            } else {
                Token::StateHover
            },
        );
        let trigger = shell(el, self.size, ChipShape::Md, set, cx)
            .role(Role::Button)
            .aria_label(name)
            .hover(move |s| s.bg(hover))
            .when(!set, |el| {
                el.text_color(theme::color(cx, Token::MutedForeground))
            })
            .children(self.icon.map(|i| {
                Icon::new(i)
                    .size(IconSize::Sm)
                    .color(theme::color(cx, Token::MutedForeground))
            }))
            .children(self.lead)
            .child(div().min_w_0().truncate().child(if set {
                self.value.clone().unwrap_or_default()
            } else {
                self.label.clone()
            }));
        match self.picker {
            Picker::Menu(model) => {
                DropdownMenu::new(self.id.clone(), trigger, move |w, cx| model(w, cx))
                    .into_any_element()
            }
            Picker::Popover(content) => Popover::new(
                ElementId::Name(format!("{}-popover", self.id).into()),
                trigger,
            )
            .align(self.align)
            .content(move |w, cx| content(w, cx))
            .into_any_element(),
        }
    }
}
