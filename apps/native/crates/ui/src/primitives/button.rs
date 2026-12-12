//! The button (`button.tsx`): six variants, four sizes, pressed, loading and invalid states.
//! Heights are the control rungs (`--ctrl-h-sm` / `--ctrl-h` / `--ctrl-h-lg`); the text stays
//! 14px on every rung (`docs/DESIGN_RULES.md` R1).

use moduo_tokens::Token;
use rune::{Color, El, Shadow, Tx};

use super::kbd::{Kbd, KbdTone};
use super::pressable::{pressable, Press};
use crate::focus;
use crate::icon::{self, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ButtonVariant {
    /// The one primary action of a surface (accent).
    #[default]
    Default,
    Secondary,
    Outline,
    Ghost,
    Destructive,
    Link,
}

impl ButtonVariant {
    pub const ALL: [ButtonVariant; 6] = [
        Self::Default,
        Self::Secondary,
        Self::Outline,
        Self::Ghost,
        Self::Destructive,
        Self::Link,
    ];
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ButtonSize {
    Sm,
    #[default]
    Md,
    Lg,
    /// Square, an icon alone.
    Icon,
    /// Square at the small rung.
    IconSm,
}

impl ButtonSize {
    pub const ALL: [ButtonSize; 4] = [Self::Sm, Self::Md, Self::Lg, Self::Icon];

    pub fn is_icon(self) -> bool {
        matches!(self, Self::Icon | Self::IconSm)
    }

    /// The rung's height in the current appearance.
    pub fn height(self) -> f32 {
        theme::px(match self {
            ButtonSize::Sm | ButtonSize::IconSm => Token::CtrlHSm,
            ButtonSize::Md | ButtonSize::Icon => Token::CtrlH,
            ButtonSize::Lg => Token::CtrlHLg,
        })
    }
}

/// A button (`<Button>`). Build it with [`Button::build`]; the press handler runs on the caller's
/// window state (`.on_press(|s: &mut S| ..)`).
#[derive(Clone, Debug)]
pub struct Button {
    key: Option<String>,
    label: Option<String>,
    icon: Option<IconName>,
    variant: ButtonVariant,
    size: ButtonSize,
    pressed: Option<bool>,
    loading: bool,
    disabled: bool,
    invalid: bool,
    tooltip: Option<String>,
    hint: Option<String>,
    kbd: Option<String>,
    count: Option<String>,
    compact: bool,
    quiet: bool,
    press: Option<Press>,
    trailing: Option<IconName>,
    trailing_size: IconSize,
    name: Option<String>,
    key_hint: Option<(String, String)>,
}

impl Button {
    pub fn new(label: impl Into<String>) -> Self {
        Self {
            key: None,
            label: Some(label.into()),
            icon: None,
            variant: ButtonVariant::default(),
            size: ButtonSize::default(),
            pressed: None,
            loading: false,
            disabled: false,
            invalid: false,
            tooltip: None,
            hint: None,
            kbd: None,
            count: None,
            compact: false,
            quiet: false,
            press: None,
            trailing: None,
            trailing_size: IconSize::Xs,
            name: None,
            key_hint: None,
        }
    }

    /// A square ghost icon button; `label` is its accessible name.
    pub fn icon_only(icon: IconName, label: impl Into<String>) -> Self {
        let mut b = Self::new(label);
        b.icon = Some(icon);
        b.size = ButtonSize::Icon;
        b.variant = ButtonVariant::Ghost;
        b
    }

    /// The element key: keeps focus and hover across view passes; tests find the button by it.
    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    /// An icon before the label.
    pub fn icon(mut self, icon: IconName) -> Self {
        self.icon = Some(icon);
        self
    }

    /// An icon before the label (the old name of [`Button::icon`]).
    pub fn leading(self, icon: IconName) -> Self {
        self.icon(icon)
    }

    /// A key hint inside the button, bare (on the primary fill, in its text colour), findable by
    /// `key` (`<Button>Done <Kbd className="bg-transparent …">⏎</Kbd></Button>`).
    pub fn key_hint(mut self, key: impl Into<String>, keys: impl Into<String>) -> Self {
        self.key_hint = Some((key.into(), keys.into()));
        self
    }

    /// A small icon after the label (a menu trigger's chevron, `size-icon-xs`).
    pub fn trailing(mut self, icon: IconName) -> Self {
        self.trailing = Some(icon);
        self
    }

    /// The trailing icon's size, when the web leaves it at the button's default
    /// (`[&_svg]:size-icon-sm`, quick add's type and destination chevrons).
    pub fn trailing_size(mut self, size: IconSize) -> Self {
        self.trailing_size = size;
        self
    }

    /// The accessible name, when it says more than the label ("Move all 4 earlier tasks").
    pub fn name(mut self, name: impl Into<String>) -> Self {
        self.name = Some(name.into());
        self
    }

    /// A quiet count after the label (`· 3`, `tabular-nums text-subtle-foreground`); the name reads it too.
    pub fn count(mut self, count: impl Into<String>) -> Self {
        self.count = Some(count.into());
        self
    }

    /// The tighter side padding (`px-2`) a toolbar button with an icon and a count takes.
    pub fn compact(mut self, compact: bool) -> Self {
        self.compact = compact;
        self
    }

    pub fn variant(mut self, variant: ButtonVariant) -> Self {
        self.variant = variant;
        self
    }

    pub fn size(mut self, size: ButtonSize) -> Self {
        self.size = size;
        self
    }

    /// A toggle, on or off (`aria-pressed`): on shows the toggle fill.
    pub fn pressed(mut self, pressed: bool) -> Self {
        self.pressed = Some(pressed);
        self
    }

    /// Busy: a spinner takes the icon's place and presses are ignored; the width stays.
    pub fn loading(mut self, loading: bool) -> Self {
        self.loading = loading;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    pub fn invalid(mut self, invalid: bool) -> Self {
        self.invalid = invalid;
        self
    }

    /// A tooltip after the hover delay.
    pub fn tooltip(mut self, text: impl Into<String>) -> Self {
        self.tooltip = Some(text.into());
        self
    }

    /// A key after the tooltip's text, also read in the name ("Search (⌘K)").
    pub fn hint(mut self, keys: impl Into<String>) -> Self {
        self.hint = Some(keys.into());
        self
    }

    /// A key hint after the label (`<Kbd>` inside the button).
    pub fn kbd(mut self, keys: impl Into<String>) -> Self {
        self.kbd = Some(keys.into());
        self
    }

    /// Muted text that lifts to the foreground on hover (`text-muted-foreground hover:text-foreground`).
    pub fn quiet(mut self, quiet: bool) -> Self {
        self.quiet = quiet;
        self
    }

    /// What a press does, on the caller's window state.
    pub fn on_press<S: 'static>(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.press = Some(Press::new(f));
        self
    }

    /// What a press does, with the transaction (focus moves, windows).
    pub fn on_press_tx<S: 'static>(mut self, f: impl Fn(&mut S, &mut Tx) + 'static) -> Self {
        self.press = Some(Press::tx(f));
        self
    }

    /// A handler built elsewhere.
    pub fn press(mut self, press: Press) -> Self {
        self.press = Some(press);
        self
    }

    /// The fill at rest (None is transparent).
    pub fn fill(variant: ButtonVariant, pressed: bool) -> Option<Color> {
        let c = theme::c;
        match variant {
            ButtonVariant::Default => Some(c(Token::Primary)),
            ButtonVariant::Secondary => Some(c(Token::StateActive)),
            ButtonVariant::Destructive => Some(c(Token::Destructive)),
            ButtonVariant::Outline | ButtonVariant::Ghost if pressed => Some(c(Token::StateActive)),
            ButtonVariant::Outline | ButtonVariant::Ghost | ButtonVariant::Link => None,
        }
    }

    /// Hover and press fills: one step up the ladder for a filled button (DESIGN_RULES).
    pub fn hover_active(variant: ButtonVariant, pressed: bool) -> (Option<Color>, Option<Color>) {
        let c = theme::c;
        match variant {
            ButtonVariant::Default => (
                Some(theme::c_alpha(Token::Primary, 90.0)),
                Some(theme::c_alpha(Token::Primary, 80.0)),
            ),
            ButtonVariant::Secondary => (
                Some(c(Token::StateActiveHover)),
                Some(c(Token::StateActiveHover)),
            ),
            ButtonVariant::Destructive => (Some(theme::c_alpha(Token::Destructive, 90.0)), None),
            ButtonVariant::Outline | ButtonVariant::Ghost if pressed => (
                Some(c(Token::StateActiveHover)),
                Some(c(Token::StateActiveHover)),
            ),
            ButtonVariant::Outline | ButtonVariant::Ghost => {
                (Some(c(Token::StateHover)), Some(c(Token::StateActive)))
            }
            ButtonVariant::Link => (None, None),
        }
    }

    /// The text and icon colour.
    pub fn foreground(variant: ButtonVariant) -> Token {
        match variant {
            ButtonVariant::Default => Token::PrimaryForeground,
            ButtonVariant::Destructive => Token::DestructiveForeground,
            ButtonVariant::Link => Token::Primary,
            _ => Token::Foreground,
        }
    }

    /// The accessible name: the name, else the label (and its count), with the hint after it.
    fn a11y_name(&self) -> Option<String> {
        let name = match (&self.name, &self.label, &self.count) {
            (Some(n), _, _) => Some(n.clone()),
            (None, Some(l), Some(c)) => Some(format!("{l} {c}")),
            (None, l, _) => l.clone(),
        }?;
        Some(match &self.hint {
            Some(h) => format!("{name} ({h})"),
            None => name,
        })
    }

    pub fn build(self) -> El {
        let busy = self.loading || self.disabled;
        let press = if busy { None } else { self.press.as_ref() };
        let pressed = self.pressed.unwrap_or(false);
        let height = self.size.height();
        let icon_size = if self.size == ButtonSize::Lg {
            IconSize::Md
        } else {
            IconSize::Sm
        };
        let fg = theme::c(Self::foreground(self.variant));
        // A quiet button rests muted and lifts to its foreground on hover.
        let ink = if self.quiet {
            theme::c(Token::MutedForeground)
        } else {
            fg
        };
        let lift = |el: El| if self.quiet { el.group_color(fg) } else { el };

        let mut el = pressable(self.key.as_deref(), self.disabled, press)
            .h(height)
            .center()
            .gap(sp(1.5))
            .radius(theme::px(Token::RadiusMd))
            .fill(Self::fill(self.variant, pressed).unwrap_or(Color::TRANSPARENT));
        el = match self.size {
            ButtonSize::Icon | ButtonSize::IconSm => el.w(height),
            ButtonSize::Sm if self.compact => el.px(sp(2.)),
            ButtonSize::Sm => el.px(sp(2.5)),
            ButtonSize::Md => el.px(sp(4.)),
            ButtonSize::Lg => el.px(sp(6.)),
        };
        // A pressed outline toggle drops its edge (`border-transparent`, as the Display menu's
        // row toggles); the border keeps its width so nothing shifts.
        if self.variant == ButtonVariant::Outline {
            let edge = if pressed {
                Color::TRANSPARENT
            } else {
                theme::c(Token::Hairline)
            };
            el = el.border(1.0, edge);
        }
        if self.disabled {
            el = el.opacity(0.5);
        }
        // The filled variants add an inner gap in the panel colour, or the full-strength ring
        // would vanish into a fill of its own colour (TH-2).
        if let (false, Some(key)) = (busy, self.key.as_deref()) {
            if matches!(
                self.variant,
                ButtonVariant::Default | ButtonVariant::Destructive
            ) {
                el = el.child(focus::inner_gap(key, theme::px(Token::RadiusMd)));
            }
        }
        if self.invalid {
            el = el.invalid(true).box_shadow(invalid_ring());
        }
        if self.loading {
            el = el.busy(true);
        }
        if let Some(p) = self.pressed {
            el = el.checked(p);
        }
        if let Some(name) = self.a11y_name() {
            el = el.label(name);
        }
        if let Some(t) = &self.tooltip {
            el = el.help(t.clone());
            if let Some(h) = &self.hint {
                el = el.help_keys([h.clone()]);
            }
        }
        if !busy {
            let (hover, active) = Self::hover_active(self.variant, pressed);
            if let Some(h) = hover {
                el = el.hover_fill(h);
            }
            if let Some(a) = active {
                el = el.press_fill(a);
            }
            if self.quiet || self.variant == ButtonVariant::Link {
                el = el.hover_group_pointer();
            }
        }

        let style = text::font(Family::Display, Token::TextBase, Token::FontWeightMedium);
        let label = (!self.size.is_icon())
            .then_some(self.label.clone())
            .flatten()
            .map(|l| {
                let word = lift(rune::text(l).font(style).color(ink));
                if self.variant == ButtonVariant::Link {
                    link_label(word, fg)
                } else {
                    word
                }
            });

        // Loading keeps the width: a spinner takes the icon's place, or, with no icon, sits over the
        // label, which stays laid out but unseen.
        if !self.loading {
            if let Some(i) = self.icon {
                el = el.child(lift(icon::icon(i, icon_size, ink)));
            }
            if let Some(l) = label {
                el = el.child(l);
            }
            if let Some(c) = self.count.clone() {
                let tabular = text::font(Family::Display, Token::TextBase, Token::FontWeightMedium)
                    .features("'tnum' 1");
                el = el.child(
                    rune::text(c)
                        .font(tabular)
                        .color(theme::c(Token::SubtleForeground)),
                );
            }
            if let Some(k) = self.kbd.clone() {
                el = el.child(Kbd::new(k).build());
            }
            if let Some(t) = self.trailing {
                el = el.child(lift(icon::icon(t, self.trailing_size, ink)));
            }
            if let Some((key, keys)) = self.key_hint.clone() {
                let tone = if self.variant == ButtonVariant::Default {
                    KbdTone::OnPrimary
                } else {
                    KbdTone::Bare
                };
                el = el.child(Kbd::new(keys).tone(tone).key(key).build());
            }
            el
        } else if self.icon.is_some() || label.is_none() {
            el.child(spinner(icon_size, ink)).children(label)
        } else {
            let hidden = label.map(|l| l.opacity(0.0));
            el.children(hidden).child(
                rune::el()
                    .pin(Some(0.0), Some(0.0), Some(0.0), Some(0.0))
                    .center()
                    .child(spinner(icon_size, ink)),
            )
        }
    }
}

/// A link's word with the underline it shows on hover (`hover:underline`): a rule under the text
/// that the button's hover group fades in, so the line box never changes.
fn link_label(word: El, color: Color) -> El {
    rune::el().child(word).child(
        rune::el()
            .pin(Some(0.0), None, Some(0.0), Some(0.0))
            .h(sp(0.25))
            .fill(color)
            .group_opacity(0.0, 1.0),
    )
}

/// `aria-invalid:ring-2 ring-destructive/40`.
fn invalid_ring() -> Shadow {
    Shadow {
        x: 0.0,
        y: 0.0,
        blur: 0.0,
        spread: sp(0.5),
        color: theme::c_alpha(Token::Destructive, 40.0),
        inset: false,
    }
}

/// A turning loader (still under reduced motion, where it simply shows).
pub fn spinner(size: IconSize, color: Color) -> El {
    let el = icon::icon(IconName::Loader2, size, color);
    if theme::reduced_motion() {
        return el;
    }
    el.looping(rune::LoopSpec::rotation(1.0)) // design-literal: Tailwind's animate-spin period, 1s
}
