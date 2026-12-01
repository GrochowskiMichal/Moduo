//! The toolbar (`toolbar.tsx`): one aligned row of controls that is one Tab stop, with roving
//! focus inside (`Roving`). Groups sit on the left, a spacer, then the one primary action. The
//! grammar: title and count, then Search · Filter · Display, the view switch, one primary.

use gpui_kit::{
    div, prelude::*, AnyElement, App, Div, ElementId, KeyDownEvent, Pixels, Role, Window,
};

use gpui_kit::TestSupportExt as _;
use moduo_tokens::Token;

use super::roving::{Roving, RovingState, Step};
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

    fn px(self) -> Pixels {
        match self {
            Self::Tight => sp(0.5),
            Self::Snug => sp(1.),
            Self::Default => sp(1.5),
            Self::Row => sp(2.),
        }
    }
}

/// A row of controls, one Tab stop. Make it first, hand `roving()` to each control, then add them.
#[derive(IntoElement)]
pub struct Toolbar {
    id: ElementId,
    roving: Roving,
    gap: ToolbarGap,
    children: Vec<AnyElement>,
}

impl Toolbar {
    pub fn new(id: impl Into<ElementId>, window: &mut Window, cx: &mut App) -> Self {
        let id = id.into();
        let state = window.use_keyed_state(
            ElementId::Name(format!("{id}-roving").into()),
            cx,
            |_, _| RovingState::default(),
        );
        Self {
            id,
            roving: Roving::new(state),
            gap: ToolbarGap::Row,
            children: Vec::new(),
        }
    }

    /// The row's roving focus, for the controls inside it.
    pub fn roving(&self) -> Roving {
        self.roving.clone()
    }

    pub fn gap(mut self, gap: ToolbarGap) -> Self {
        self.gap = gap;
        self
    }
}

impl ParentElement for Toolbar {
    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {
        self.children.extend(elements);
    }
}

impl RenderOnce for Toolbar {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        self.roving.begin(window, cx);
        let roving = self.roving.clone();
        div()
            .id(self.id)
            .role(Role::Toolbar)
            .flex()
            .items_center()
            .gap(self.gap.px())
            .on_key_down(move |e: &KeyDownEvent, window, cx| {
                if e.keystroke.modifiers.modified() {
                    return;
                }
                let Some(step) = Step::from_key(&e.keystroke.key) else {
                    return;
                };
                if roving.step(step, window, cx) {
                    cx.stop_propagation();
                }
            })
            .children(self.children)
    }
}

fn group(gap: ToolbarGap) -> Div {
    div().flex().items_center().gap(gap.px())
}

/// View-shaping controls, on the left.
#[derive(IntoElement)]
pub struct ToolbarGroup {
    gap: ToolbarGap,
    children: Vec<AnyElement>,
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
}

impl Default for ToolbarGroup {
    fn default() -> Self {
        Self::new()
    }
}

impl ParentElement for ToolbarGroup {
    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {
        self.children.extend(elements);
    }
}

impl RenderOnce for ToolbarGroup {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        group(self.gap).children(self.children)
    }
}

/// Pushes what follows to the right.
#[derive(IntoElement, Default)]
pub struct ToolbarSpacer;

impl ToolbarSpacer {
    pub fn new() -> Self {
        Self
    }
}

impl RenderOnce for ToolbarSpacer {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        div().flex_1()
    }
}

/// The rule between a toolbar's groups (`plan-view-header.tsx` `ToolbarSeparator`): a vertical
/// 1 px line, 16 px tall, in the hairline colour, 4 px clear on each side.
#[derive(IntoElement)]
pub struct ToolbarSeparator {
    id: ElementId,
}

impl ToolbarSeparator {
    pub fn new(id: impl Into<ElementId>) -> Self {
        Self { id: id.into() }
    }
}

impl RenderOnce for ToolbarSeparator {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        div()
            .id(self.id)
            .test_support()
            .flex_none()
            .w(sp(0.25))
            .h(sp(4.))
            .mx(sp(1.))
            .bg(theme::color(cx, Token::Hairline))
    }
}

/// The one primary action, on the right.
#[derive(IntoElement)]
pub struct ToolbarPrimary {
    gap: ToolbarGap,
    children: Vec<AnyElement>,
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
}

impl Default for ToolbarPrimary {
    fn default() -> Self {
        Self::new()
    }
}

impl ParentElement for ToolbarPrimary {
    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {
        self.children.extend(elements);
    }
}

impl RenderOnce for ToolbarPrimary {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        group(self.gap).children(self.children)
    }
}
