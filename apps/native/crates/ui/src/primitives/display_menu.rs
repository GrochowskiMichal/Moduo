//! The display menu (`display-menu.tsx`): "Display" opens a panel of view controls (rows of a label
//! and a control: a segmented control, a select, toggles). In a narrow toolbar the trigger drops its
//! word and stays an icon, named and with its tooltip. Rune has no container queries: the trigger
//! measures its container and picks the compact form from the width it had last layout.

use moduo_tokens::Token;
use rune::El;

use super::popover::{Align, Overlays, Popover};
use super::{Button, ButtonSize, ButtonVariant};
use crate::icon::IconName;
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

/// Below this container width the trigger is an icon (`@max-xl`, 36rem).
pub fn display_compact_below() -> f32 {
    sp(144.)
}

/// Whether the panel is open, and the container's width last layout; keep one in the window's
/// state.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct DisplayMenuState {
    pub open: bool,
    pub width: Option<f32>,
}

pub type DisplayMenuLens<S> = fn(&mut S) -> &mut DisplayMenuState;

pub struct DisplayMenu<S> {
    id: String,
    state: DisplayMenuState,
    lens: DisplayMenuLens<S>,
    content: Option<El>,
    nested: Option<Overlays>,
}

impl<S: 'static> DisplayMenu<S> {
    /// `id` keys the trigger (`{id}`), the popover's anchor (`{id}-popover`) and its surface
    /// (`{id}-popover-surface`).
    pub fn new(id: impl Into<String>, state: &DisplayMenuState, lens: DisplayMenuLens<S>) -> Self {
        Self {
            id: id.into(),
            state: state.clone(),
            lens,
            content: None,
            nested: None,
        }
    }

    /// The panel: `DisplayRow`s and separators.
    pub fn content(mut self, content: El) -> Self {
        self.content = Some(content);
        self
    }

    /// The overlays the panel's controls built (a select's list): they mount above it.
    pub fn nested(mut self, nested: Overlays) -> Self {
        self.nested = Some(nested);
        self
    }

    /// Pushes the open panel into `overlays` and returns the trigger in a full-width row that
    /// measures its container.
    pub fn build(self, overlays: &mut Overlays) -> El {
        let lens = self.lens;
        let compact = self
            .state
            .width
            .is_some_and(|w| w < display_compact_below());
        let trigger = if compact {
            Button::icon_only(IconName::SlidersHorizontal, "Display").size(ButtonSize::IconSm)
        } else {
            Button::new("Display")
                .leading(IconName::SlidersHorizontal)
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
        }
        .key(self.id.clone())
        .build();
        let mut popover = Popover::new(format!("{}-popover", self.id), trigger)
            .align(Align::End)
            .open(self.state.open)
            .on_open_change(move |s: &mut S, open| lens(s).open = open);
        if self.state.open {
            popover = popover.content(
                rune::col()
                    .w(sp(80.))
                    .padding(sp(0.5))
                    .children(self.content),
            );
            if let Some(n) = self.nested {
                popover = popover.nested(n);
            }
        }
        rune::row()
            .w_full()
            .on_layout(move |s: &mut S, r: [f32; 4]| {
                let st = lens(s);
                if st.width.is_none_or(|w| (w - r[2]).abs() > 0.5) {
                    st.width = Some(r[2]);
                }
            })
            .child(popover.build(overlays))
    }
}

/// One row of the panel: the label left, the control right.
pub struct DisplayRow {
    label: String,
    control: El,
}

impl DisplayRow {
    pub fn new(label: impl Into<String>, control: El) -> Self {
        Self {
            label: label.into(),
            control,
        }
    }

    pub fn build(self) -> El {
        rune::row()
            .min_h(theme::px(Token::CtrlH))
            .items_center()
            .justify_between()
            .gap(sp(3.))
            .px(sp(2.))
            .child(text::styled(
                self.label,
                text::font(Family::Display, Token::TextSm, Token::FontWeightRegular),
                Token::MutedForeground,
            ))
            .child(self.control)
    }
}
