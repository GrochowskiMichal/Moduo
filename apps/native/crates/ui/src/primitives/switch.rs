//! A switch (`switch.tsx`): a pill track, the accent when on, the thumb sliding across. A press,
//! Space or Return flips it. Off, the track is `--control-track` (3:1 on any ground, themes call
//! 16), not the well; on, the keyboard ring gets the filled controls' inner gap (TH-2).

use moduo_tokens::Token;
use rune::El;

use crate::space::sp;
use crate::{focus, theme};

type Attach = Box<dyn FnOnce(El) -> El>;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum SwitchSize {
    /// h-4 w-7, a 12px thumb (section headers).
    Sm,
    /// h-5 w-9, a 16px thumb.
    #[default]
    Default,
}

impl SwitchSize {
    /// Track width, track height and thumb size, in points.
    pub fn metrics(self) -> (f32, f32, f32) {
        match self {
            SwitchSize::Sm => (sp(7.0), sp(4.0), sp(3.0)),
            SwitchSize::Default => (sp(9.0), sp(5.0), sp(4.0)),
        }
    }
}

/// A switch (`Switch` in switch.tsx). Controlled: the caller owns `on`.
pub struct Switch {
    key: String,
    on: bool,
    size: SwitchSize,
    disabled: bool,
    label: Option<String>,
    on_change: Option<Attach>,
}

impl Switch {
    pub fn new(key: impl Into<String>, on: bool) -> Self {
        Self {
            key: key.into(),
            on,
            size: SwitchSize::default(),
            disabled: false,
            label: None,
            on_change: None,
        }
    }

    pub fn size(mut self, size: SwitchSize) -> Self {
        self.size = size;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// Its accessible name, when no visible label names it.
    pub fn label(mut self, label: impl Into<String>) -> Self {
        self.label = Some(label.into());
        self
    }

    /// Called with the new value.
    pub fn on_change<S: 'static>(mut self, f: impl Fn(&mut S, bool) + 'static) -> Self {
        let next = !self.on;
        self.on_change = Some(Box::new(move |el: El| {
            el.on_press(move |s: &mut S| f(s, next))
        }));
        self
    }

    pub fn build(self) -> El {
        let (w, h, thumb) = self.size.metrics();
        // translate-x-px off, translate-x-[calc(100%-2px)] on, inside a 1px transparent border.
        let edge = sp(0.25);
        let x = if self.on {
            w - thumb - edge * 2.0
        } else {
            edge * 2.0
        };
        let (track, knob) = if self.on {
            (Token::Primary, Token::PrimaryForeground)
        } else {
            (Token::ControlTrack, Token::Foreground)
        };
        let mut el = rune::row()
            .key(self.key.clone())
            .role("switch")
            .checked(self.on)
            .items_center()
            .size(w, h)
            .radius(h / 2.0)
            .fill(theme::c(track))
            .child(
                rune::el()
                    .key(format!("{}-thumb", self.key))
                    .ml(x)
                    .size(thumb, thumb)
                    .radius(thumb / 2.0)
                    .fill(theme::c(knob)),
            );
        if let Some(label) = self.label {
            el = el.label(label);
        }
        if self.disabled {
            return el.opacity(0.5).disabled(true);
        }
        if self.on {
            el = el.child(focus::inner_gap(&self.key, h / 2.0));
        }
        let el = focus::ring(el.focusable(true).press_on_return());
        match self.on_change {
            Some(attach) => attach(el),
            None => el,
        }
    }
}
