//! The done circle (`complete-toggle.tsx`): a 16px ring that fills with the accent and pops its
//! check in when a task is done — the one sanctioned delight (`check-pop`, global.css). Under
//! reduced motion the check just appears.
//!
//! The pop is the check's entrance: it mounts when the task becomes done and grows from half
//! size on a bouncy spring over `--motion-base`, overshooting a little before it settles (the
//! CSS keyframes run 0.5 → 1.15 → 1). Nothing pops on the first frame, so a list that opens with
//! done tasks shows their checks at rest.

use moduo_tokens::Token;
use rune::{Effect, El, Spring, SpringPair, Transition};

use crate::icon::{icon_px, IconName};
use crate::space::sp;
use crate::{focus, theme};

type Attach = Box<dyn FnOnce(El) -> El>;

/// The spring's bounce: enough to overshoot about as far as `check-pop`'s 1.15.
const POP_BOUNCE: f32 = 0.35; // design-literal: check-pop's overshoot as a spring bounce

/// The scale the check grows from (`check-pop` 0%).
const POP_FROM: f32 = 0.5; // design-literal: check-pop's first keyframe

/// The done circle. Controlled: the caller owns `done`.
pub struct CompleteToggle {
    key: String,
    done: bool,
    disabled: bool,
    label: Option<String>,
    on_toggle: Option<Attach>,
}

impl CompleteToggle {
    pub fn new(key: impl Into<String>, done: bool) -> Self {
        Self {
            key: key.into(),
            done,
            disabled: false,
            label: None,
            on_toggle: None,
        }
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// Its accessible name; "Mark as done" / "Mark as not done" when none is given.
    pub fn label(mut self, label: impl Into<String>) -> Self {
        self.label = Some(label.into());
        self
    }

    pub fn on_toggle<S: 'static>(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_toggle = Some(Box::new(move |el: El| el.on_press(f)));
        self
    }

    /// Whether the check pops when it appears (not under reduced motion).
    pub fn pops() -> bool {
        !theme::duration(Token::MotionBase).is_zero()
    }

    /// How the check enters: the pop, or nothing under reduced motion.
    pub fn pop() -> Transition {
        if !Self::pops() {
            return Transition::none();
        }
        let secs = theme::duration(Token::MotionBase).as_secs_f32();
        let mut t = Transition::identity();
        t.insertion = Effect {
            scale: POP_FROM,
            small_scale: true,
            ..Effect::IDENTITY
        };
        t.removal = Effect::IDENTITY;
        t.springs = SpringPair::new(Spring::new(secs, POP_BOUNCE), Spring::NONE);
        t
    }

    pub fn build(self) -> El {
        let size = sp(4.0);
        let mut circle = rune::row()
            .key(format!("{}-circle", self.key))
            .center()
            .size(size, size)
            .radius(size / 2.0);
        if self.done {
            circle = circle
                .border(1.0, theme::c(Token::Primary))
                .fill(theme::c(Token::Primary))
                .child(
                    icon_px(IconName::Check, sp(2.5), theme::c(Token::PrimaryForeground))
                        .key(format!("{}-check", self.key))
                        .transition(Self::pop()),
                );
            // Filled when done: the inner gap keeps the full ring visible (TH-2).
            if !self.disabled {
                circle = circle.child(focus::inner_gap(&self.key, size / 2.0));
            }
        } else {
            circle = circle.border(1.0, theme::c_alpha(Token::MutedForeground, 50.0));
            if !self.disabled {
                circle = circle.group_border(theme::c(Token::Foreground));
            }
        }
        // The target reaches --hit-min around the circle without moving anything.
        let reach = ((theme::px(Token::HitMin) - size) / 2.0).max(0.0);
        let mut el = rune::row()
            .key(self.key)
            .role("checkbox")
            .checked(self.done)
            .padding(reach)
            .mx(-reach)
            .my(-reach)
            .child(circle);
        // Web's default name (complete-toggle.tsx) when the caller gives none.
        let label = self.label.unwrap_or_else(|| {
            if self.done {
                "Mark as not done"
            } else {
                "Mark as done"
            }
            .to_string()
        });
        el = el.label(label);
        if self.disabled {
            return el.opacity(0.5).disabled(true);
        }
        let el = focus::ring(el.hover_group().focusable(true).press_on_return())
            .focus_ring_radius(size / 2.0 + reach);
        match self.on_toggle {
            Some(attach) => attach(el),
            None => el,
        }
    }
}
