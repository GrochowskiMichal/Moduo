//! The chip (`chip.tsx`): picker pills, references and filter chips are all this. At rest a
//! hairline ring and no fill; set or active, the neutral active fill. `sm` sits on the small
//! control rung, `xs` on the inline rung. A remove × has its own label and a 24 px target that
//! does not grow the chip. `PickerPill` opens a menu or a popover and names both field and value.

use moduo_tokens::Token;
use rune::El;

use super::menu::{DropdownMenu, MenuLens, MenuModel, MenuState};
use super::popover::{Align, Overlays, Popover};
use super::pressable::Press;
use crate::icon::{icon_in, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{focus, style, theme};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ChipSize {
    /// The small control rung, 14 px text.
    #[default]
    Sm,
    /// The inline rung, 13 px text, inside a line of text or a row.
    Xs,
}

impl ChipSize {
    /// Height token, gap, horizontal padding and text size.
    fn metrics(self) -> (Token, f32, f32, Token) {
        match self {
            ChipSize::Sm => (Token::CtrlHSm, sp(1.5), sp(2.0), Token::TextBase),
            ChipSize::Xs => (Token::CtrlHXs, sp(1.0), sp(1.5), Token::TextSm),
        }
    }

    /// The chip's text style.
    pub fn font(self) -> rune::TextStyle {
        text::font(Family::Display, self.metrics().3, Token::FontWeightRegular)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ChipShape {
    #[default]
    Md,
    /// A pill.
    Full,
}

/// A chip's surface on any element (a reaction chip lays out its own emoji and count): the
/// rung's height, gap and padding, the hairline ring, the shape and the active fill.
pub fn chip_surface(el: El, size: ChipSize, shape: ChipShape, active: bool) -> El {
    let (h, gap, pad, _) = size.metrics();
    let height = theme::px(h);
    let el = el
        .items_center()
        .h(height)
        .gap(gap)
        .px(pad)
        .min_w(0.0)
        .box_shadow(style::inset_ring(theme::c(Token::Hairline)))
        .radius(match shape {
            ChipShape::Md => theme::px(Token::RadiusMd),
            ChipShape::Full => height / 2.0,
        });
    if active {
        el.fill(theme::c(Token::StateActive))
    } else {
        el
    }
}

/// A pressable chip: a button with the ring and the hover fill one step up from its rest.
fn pressable_chip(el: El, active: bool) -> El {
    let hover = if active {
        Token::StateActiveHover
    } else {
        Token::StateHover
    };
    focus::ring(
        el.role("button")
            .focusable(true)
            .press_on_return()
            .hover_fill(theme::c(hover)),
    )
}

/// A chip: static, or a button with `on_click`, with an optional ×.
pub struct Chip {
    key: String,
    label: String,
    size: ChipSize,
    shape: ChipShape,
    active: bool,
    icon: Option<IconName>,
    on_click: Option<Press>,
    on_remove: Option<Press>,
    remove_label: String,
    remove_on_hover: bool,
}

impl Chip {
    /// Keyed `key`; its × is `<key>-remove`.
    pub fn new(key: impl Into<String>, label: impl Into<String>) -> Self {
        Self {
            key: key.into(),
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
    pub fn on_click<S: 'static>(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_click = Some(Press::new(f));
        self
    }

    /// Adds a trailing ×: the chip becomes two controls side by side.
    pub fn on_remove<S: 'static>(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_remove = Some(Press::new(f));
        self
    }

    pub fn remove_label(mut self, label: impl Into<String>) -> Self {
        self.remove_label = label.into();
        self
    }

    /// The × shows only while the chip is hovered (or has keyboard focus inside).
    pub fn remove_on_hover(mut self, on: bool) -> Self {
        self.remove_on_hover = on;
        self
    }

    pub fn build(self) -> El {
        let fg = theme::c(Token::Foreground);
        let mut el = chip_surface(
            rune::row().key(self.key.clone()).label(self.label.clone()),
            self.size,
            self.shape,
            self.active,
        )
        .hover_group();
        if let Some(press) = &self.on_click {
            el = press.apply(pressable_chip(el, self.active));
        }
        if let Some(i) = self.icon {
            el = el.child(icon_in(i, IconSize::Sm, Token::MutedForeground));
        }
        el = el.child(
            rune::text(self.label)
                .font(self.size.font())
                .color(fg)
                .truncate(),
        );
        let Some(remove) = self.on_remove else {
            return el;
        };
        // The target reaches --hit-min around the icon without growing the chip.
        let glyph = IconSize::Sm.px();
        let reach = ((theme::px(Token::HitMin) - glyph) / 2.0).max(0.0);
        let mut x = icon_in(IconName::X, IconSize::Sm, Token::MutedForeground);
        let mut button = rune::row()
            .key(format!("{}-remove", self.key))
            .role("button")
            .label(self.remove_label)
            .items_center()
            .padding(reach)
            .ml(-reach)
            .mr(-reach - sp(0.5))
            .my(-reach)
            .radius(theme::px(Token::RadiusSm))
            .focusable(true)
            .press_on_return();
        if self.remove_on_hover {
            x = x.group_opacity(0.0, 1.0);
        } else {
            button = button.hover_group();
            x = x.group_color(fg);
        }
        el.child(remove.apply(focus::ring(button.child(x))))
    }
}

/// A chip that opens a picker. Unset: the field's name, muted, on the hairline. Set: the value on
/// the active fill. Its name always carries both ("Due: Oct 16").
pub struct PickerPill {
    key: String,
    label: String,
    value: Option<String>,
    align: Align,
    size: ChipSize,
    icon: Option<IconName>,
    lead: Option<El>,
}

impl PickerPill {
    /// The trigger is keyed `key`.
    pub fn new(key: impl Into<String>, label: impl Into<String>, value: Option<String>) -> Self {
        Self {
            key: key.into(),
            label: label.into(),
            value,
            align: Align::Start,
            size: ChipSize::Sm,
            icon: None,
            lead: None,
        }
    }

    /// Where a popover lines up with the pill.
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
    pub fn lead(mut self, lead: El) -> Self {
        self.lead = Some(lead);
        self
    }

    fn set(&self) -> bool {
        self.value.as_ref().is_some_and(|v| !v.is_empty())
    }

    /// Its accessible name: the field's, and the value's when set ("Due: Oct 16").
    pub fn name(&self) -> String {
        match &self.value {
            Some(v) if self.set() => format!("{}: {v}", self.label),
            _ => self.label.clone(),
        }
    }

    /// The pill alone, without a picker (the caller opens its own).
    pub fn trigger(self) -> El {
        let set = self.set();
        let name = self.name();
        let mut el = pressable_chip(
            chip_surface(
                rune::row().key(self.key).label(name),
                self.size,
                ChipShape::Md,
                set,
            ),
            set,
        );
        if let Some(i) = self.icon {
            el = el.child(icon_in(i, IconSize::Sm, Token::MutedForeground));
        }
        if let Some(lead) = self.lead {
            el = el.child(lead);
        }
        let (words, ink) = match self.value {
            Some(v) if set => (v, Token::Foreground),
            _ => (self.label, Token::MutedForeground),
        };
        el.child(
            rune::text(words)
                .font(self.size.font())
                .color(theme::c(ink))
                .truncate(),
        )
    }

    /// The pill opening a menu (keyed `<key>-menu`).
    pub fn menu<S: 'static>(
        self,
        model: MenuModel<S>,
        state: &MenuState,
        lens: MenuLens<S>,
        overlays: &mut Overlays,
    ) -> El {
        let key = self.key.clone();
        DropdownMenu::new(key, self.trigger(), model, state, lens).build(overlays)
    }

    /// The pill opening a popover (`<key>-popover`, its surface `<key>-popover-surface`).
    /// Controlled: the caller keeps `open` and flips it in `on_open_change`.
    pub fn popover<S: 'static>(
        self,
        open: bool,
        content: El,
        on_open_change: impl Fn(&mut S, bool) + 'static,
        overlays: &mut Overlays,
    ) -> El {
        let key = format!("{}-popover", self.key);
        let align = self.align;
        let mut p = Popover::new(key, self.trigger())
            .align(align)
            .open(open)
            .on_open_change(on_open_change);
        if open {
            p = p.content(content);
        }
        p.build(overlays)
    }
}
