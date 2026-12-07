//! A thin progress bar (`progress.tsx`): a hairline track, the done part in muted foreground.

use moduo_tokens::Token;
use rune::El;

use crate::space::sp;
use crate::theme;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ProgressSize {
    /// h-0.5
    Sm,
    /// h-1.5
    #[default]
    Md,
}

/// A progress bar (`<Progress>`), as wide as its parent.
#[derive(Clone, Debug)]
pub struct Progress {
    value: f32,
    max: f32,
    label: String,
    size: ProgressSize,
    key: Option<String>,
}

impl Progress {
    /// `label` is required: a bare bar tells a screen reader nothing.
    pub fn new(value: f32, max: f32, label: impl Into<String>) -> Self {
        Self {
            value,
            max,
            label: label.into(),
            size: ProgressSize::default(),
            key: None,
        }
    }

    pub fn size(mut self, size: ProgressSize) -> Self {
        self.size = size;
        self
    }

    /// The element key (default `progress-<label>`).
    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    /// The done fraction, clamped into 0–1; a non-positive max is an empty bar.
    pub fn fraction(value: f32, max: f32) -> f32 {
        if !max.is_finite() || max <= 0.0 {
            return 0.0;
        }
        (value.clamp(0.0, max)) / max
    }

    pub fn build(self) -> El {
        let height = match self.size {
            ProgressSize::Sm => sp(0.5),
            ProgressSize::Md => sp(1.5),
        };
        let full = theme::px(Token::RadiusFull);
        let fraction = Self::fraction(self.value, self.max);
        let key = self
            .key
            .unwrap_or_else(|| format!("progress-{}", self.label));
        rune::row()
            .key(key)
            .role("progressbar")
            .label(self.label)
            .range_value(f64::from(fraction), 0.0, 1.0)
            .w_full()
            .h(height)
            .radius(full)
            .clip_rounded(full)
            .fill(theme::c(Token::Hairline))
            .child(
                rune::el()
                    .h_full()
                    .w_frac(fraction)
                    .radius(full)
                    .fill(theme::c(Token::MutedForeground)),
            )
    }
}
