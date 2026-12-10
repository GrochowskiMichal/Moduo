//! An icon-only button (`icon-button.tsx`): a ghost button whose label is required, shown as its
//! tooltip and read as its name.

use rune::{El, Tx};

use super::button::{Button, ButtonSize, ButtonVariant};
use super::pressable::Press;
use crate::icon::IconName;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum IconButtonSize {
    /// `--ctrl-h-sm`, the web's default (`icon-button.tsx` `size = "sm"`).
    #[default]
    Sm,
    /// `--ctrl-h`.
    Md,
}

/// An icon-only button (`<IconButton>`).
#[derive(Clone, Debug)]
pub struct IconButton {
    key: Option<String>,
    icon: IconName,
    label: String,
    size: IconButtonSize,
    variant: ButtonVariant,
    pressed: Option<bool>,
    disabled: bool,
    hint: Option<String>,
    quiet: bool,
    press: Option<Press>,
}

impl IconButton {
    /// `label` is required: it is the tooltip and the accessible name.
    pub fn new(icon: IconName, label: impl Into<String>) -> Self {
        Self {
            key: None,
            icon,
            label: label.into(),
            size: IconButtonSize::default(),
            variant: ButtonVariant::Ghost,
            pressed: None,
            disabled: false,
            hint: None,
            quiet: false,
            press: None,
        }
    }

    /// The element key: keeps focus and hover across view passes; tests find the button by it.
    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    pub fn size(mut self, size: IconButtonSize) -> Self {
        self.size = size;
        self
    }

    pub fn variant(mut self, variant: ButtonVariant) -> Self {
        self.variant = variant;
        self
    }

    /// A toggle, on or off (`aria-pressed`).
    pub fn pressed(mut self, pressed: bool) -> Self {
        self.pressed = Some(pressed);
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// Its key, after the tooltip's text and in its name ("Search (⌘K)").
    pub fn hint(mut self, keys: impl Into<String>) -> Self {
        self.hint = Some(keys.into());
        self
    }

    /// A muted glyph that lifts to the foreground on hover (the bottom bar's buttons).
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

    /// The equivalent [`Button`], for a caller that wants to add more to it.
    pub fn button(self) -> Button {
        let mut b = Button::icon_only(self.icon, self.label.clone())
            .size(match self.size {
                IconButtonSize::Sm => ButtonSize::IconSm,
                IconButtonSize::Md => ButtonSize::Icon,
            })
            .variant(self.variant)
            .disabled(self.disabled)
            .tooltip(self.label)
            .quiet(self.quiet);
        if let Some(k) = self.key {
            b = b.key(k);
        }
        if let Some(p) = self.pressed {
            b = b.pressed(p);
        }
        if let Some(h) = self.hint {
            b = b.hint(h);
        }
        if let Some(p) = self.press {
            b = b.press(p);
        }
        b
    }

    pub fn build(self) -> El {
        self.button().build()
    }
}
