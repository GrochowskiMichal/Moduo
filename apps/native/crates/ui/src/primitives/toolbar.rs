//! The toolbar (`toolbar.tsx`): one aligned row of controls that is one Tab stop, with roving
//! focus inside ([`Roving`](super::Roving)). Groups sit on the left, a spacer, then the one
//! primary action. The grammar: title and count, then Search · Filter · Display, the view switch,
//! one primary.
//!
//! The row is Rune's `focus_group` (role `toolbar`): Left and Right move between its controls
//! and wrap, Home and End jump, Tab visits one. To make Tab come back to the control used last,
//! keep a [`RovingState`](super::RovingState) and join each control with
//! `Roving::item(key, el)`; a [`SegmentedControl`](super::SegmentedControl) joins with
//! `.roving(&roving)`.

use moduo_tokens::Token;
use rune::El;

use crate::space::sp;
use crate::theme;

/// The gap between controls (`toolbarGapVariants`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ToolbarGap {
    /// Adjacent icon buttons that read as one control (prev/next).
    Tight,
    /// Narrow rails where the default would overflow.
    Snug,
    /// Between controls within a group.
    #[default]
    Default,
    /// The row itself: groups sit further apart than controls within a group.
    Row,
}

impl ToolbarGap {
    pub const ALL: [ToolbarGap; 4] = [Self::Tight, Self::Snug, Self::Default, Self::Row];

    /// In points.
    pub fn px(self) -> f32 {
        match self {
            Self::Tight => sp(0.5),
            Self::Snug => sp(1.0),
            Self::Default => sp(1.5),
            Self::Row => sp(2.0),
        }
    }
}

fn group(gap: ToolbarGap, children: Vec<El>) -> El {
    children
        .into_iter()
        .fold(rune::row().items_center().gap(gap.px()), |row, c| {
            row.child(c)
        })
}

/// A row of controls, one Tab stop.
pub struct Toolbar {
    key: String,
    gap: ToolbarGap,
    children: Vec<El>,
}

impl Toolbar {
    pub fn new(key: impl Into<String>) -> Self {
        Self {
            key: key.into(),
            gap: ToolbarGap::Row,
            children: Vec::new(),
        }
    }

    pub fn gap(mut self, gap: ToolbarGap) -> Self {
        self.gap = gap;
        self
    }

    pub fn child(mut self, child: El) -> Self {
        self.children.push(child);
        self
    }

    pub fn build(self) -> El {
        group(self.gap, self.children)
            .key(self.key)
            .role("toolbar")
            .focus_group()
    }
}

/// View-shaping controls, on the left.
pub struct ToolbarGroup {
    gap: ToolbarGap,
    children: Vec<El>,
}

impl ToolbarGroup {
    pub fn new() -> Self {
        Self {
            gap: ToolbarGap::Default,
            children: Vec::new(),
        }
    }

    pub fn gap(mut self, gap: ToolbarGap) -> Self {
        self.gap = gap;
        self
    }

    pub fn child(mut self, child: El) -> Self {
        self.children.push(child);
        self
    }

    pub fn build(self) -> El {
        group(self.gap, self.children)
    }
}

impl Default for ToolbarGroup {
    fn default() -> Self {
        Self::new()
    }
}

/// Pushes what follows to the right.
pub struct ToolbarSpacer;

impl ToolbarSpacer {
    pub fn new() -> Self {
        Self
    }

    pub fn build(self) -> El {
        rune::el().grow(1.0)
    }
}

impl Default for ToolbarSpacer {
    fn default() -> Self {
        Self::new()
    }
}

/// The rule between a toolbar's groups (`plan-view-header.tsx` `ToolbarSeparator`): a vertical
/// 1 px line, 16 px tall, in the hairline colour, 4 px clear on each side.
pub struct ToolbarSeparator {
    key: String,
}

impl ToolbarSeparator {
    pub fn new(key: impl Into<String>) -> Self {
        Self { key: key.into() }
    }

    pub fn build(self) -> El {
        rune::el()
            .key(self.key)
            .size(sp(0.25), sp(4.0))
            .mx(sp(1.0))
            .fill(theme::c(Token::Hairline))
    }
}

/// The one primary action, on the right.
pub struct ToolbarPrimary {
    gap: ToolbarGap,
    children: Vec<El>,
}

impl ToolbarPrimary {
    pub fn new() -> Self {
        Self {
            gap: ToolbarGap::Default,
            children: Vec::new(),
        }
    }

    pub fn gap(mut self, gap: ToolbarGap) -> Self {
        self.gap = gap;
        self
    }

    pub fn child(mut self, child: El) -> Self {
        self.children.push(child);
        self
    }

    pub fn build(self) -> El {
        group(self.gap, self.children)
    }
}

impl Default for ToolbarPrimary {
    fn default() -> Self {
        Self::new()
    }
}
