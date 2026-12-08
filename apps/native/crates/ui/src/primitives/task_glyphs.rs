//! Tasks' own glyphs, drawn from the web app's SVGs (`bun run native:icons`): the status icons
//! (`status-icon.tsx`: an icon belongs to the category, never to a project's own status), the
//! priority and energy bars (`level-icons.tsx`: three bars always drawn, the level read by
//! fill, the rest faint ghosts) and a task's assignee (`assignee-avatar.tsx`). All in the
//! current text colour, on the icon rung.

use gpui_kit::TestSupportExt as _;
use gpui_kit::{div, prelude::*, px, svg, AnyElement, App, ElementId, Hsla, SharedString, Window};

use super::avatar::{AvatarSize, PersonAvatar};
use crate::icon::{IconName, IconSize};
use crate::theme;

/// What a status icon draws: one per status category.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StatusGlyph {
    /// A dotted circle.
    Backlog,
    /// An empty circle.
    Todo,
    /// A half-filled circle.
    InProgress,
    /// A check.
    Done,
    /// A crossed circle.
    WontDo,
}

impl StatusGlyph {
    pub const ALL: [StatusGlyph; 5] = [
        Self::Backlog,
        Self::Todo,
        Self::InProgress,
        Self::Done,
        Self::WontDo,
    ];

    fn icon(self) -> IconName {
        match self {
            Self::Backlog => IconName::TaskStatusBacklog,
            Self::Todo => IconName::TaskStatusTodo,
            Self::InProgress => IconName::TaskStatusInProgress,
            Self::Done => IconName::TaskStatusDone,
            Self::WontDo => IconName::TaskStatusWontDo,
        }
    }
}

/// The glyph's box: named only when the caller names it (two unnamed glyphs never share an id).
fn frame(
    id: Option<SharedString>,
    size: gpui_kit::Pixels,
    layers: impl IntoIterator<Item = AnyElement>,
) -> AnyElement {
    let el = div().relative().flex_none().size(size).children(layers);
    match id {
        Some(id) => el.id(ElementId::Name(id)).test_support().into_any_element(),
        None => el.into_any_element(),
    }
}

/// A status category's icon (`size-icon-sm`).
#[derive(IntoElement)]
pub struct StatusIcon {
    glyph: StatusGlyph,
    id: Option<SharedString>,
    color: Option<Hsla>,
    label: Option<SharedString>,
    style: gpui_kit::StyleRefinement,
}

impl gpui_kit::Styled for StatusIcon {
    fn style(&mut self) -> &mut gpui_kit::StyleRefinement {
        &mut self.style
    }
}

impl StatusIcon {
    pub fn new(glyph: StatusGlyph) -> Self {
        Self {
            glyph,
            id: None,
            color: None,
            label: None,
            style: Default::default(),
        }
    }

    /// The words a reader hears for the glyph; with an `id`, the svg itself carries both, so a
    /// glyph drawn on every card (the Board) is one element.
    pub fn label(mut self, label: impl Into<SharedString>) -> Self {
        self.label = Some(label.into());
        self
    }

    pub fn id(mut self, id: impl Into<SharedString>) -> Self {
        self.id = Some(id.into());
        self
    }

    pub fn color(mut self, color: impl Into<Hsla>) -> Self {
        self.color = Some(color.into());
        self
    }
}

impl RenderOnce for StatusIcon {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let size = px(IconSize::Sm.px(theme::tokens(cx)));
        let color = self.color.unwrap_or_else(|| window.text_style().color);
        let icon = svg()
            .flex_none()
            .path(self.glyph.icon().path())
            .size(size)
            .text_color(color);
        // One layer needs no frame: the bare svg is the same box, one node less per glyph.
        // Styles set on the icon (a card's lead offsets) go to the svg; a framed icon keeps its frame.
        match (self.id, self.label) {
            (Some(id), Some(label)) => {
                let mut el = icon
                    .id(ElementId::Name(id))
                    .role(gpui_kit::Role::Image)
                    .aria_label(label)
                    .test_support();
                el.style().refine(&self.style);
                el.into_any_element()
            }
            (Some(id), None) => frame(Some(id), size, [icon.into_any_element()]),
            (None, _) => {
                let mut el = icon;
                el.style().refine(&self.style);
                el.into_any_element()
            }
        }
    }
}

/// Three bars: `filled` of them in the colour, the rest at a quarter.
fn bars(
    id: Option<SharedString>,
    icons: [IconName; 3],
    filled: u8,
    color: Option<Hsla>,
    window: &mut Window,
    cx: &mut App,
) -> impl IntoElement {
    let size = px(IconSize::Sm.px(theme::tokens(cx)));
    let color = color.unwrap_or_else(|| window.text_style().color);
    let mut layers = Vec::new();
    for (i, icon) in icons.into_iter().enumerate() {
        let c = if (i as u8) < filled {
            color
        } else {
            color.opacity(0.25) // design-literal: opacity-25, the unfilled bars
        };
        layers.push(
            svg()
                .path(icon.path())
                .absolute()
                .top_0()
                .left_0()
                .size(size)
                .text_color(c)
                .into_any_element(),
        );
    }
    frame(id, size, layers)
}

/// Priority: three bars rising left to right, `filled` of them (0 = unset, 1 low … 3 high).
#[derive(IntoElement)]
pub struct PriorityIcon {
    filled: u8,
    id: Option<SharedString>,
    color: Option<Hsla>,
}

impl PriorityIcon {
    pub fn new(filled: u8) -> Self {
        Self {
            filled: filled.min(3),
            id: None,
            color: None,
        }
    }

    pub fn id(mut self, id: impl Into<SharedString>) -> Self {
        self.id = Some(id.into());
        self
    }

    pub fn color(mut self, color: impl Into<Hsla>) -> Self {
        self.color = Some(color.into());
        self
    }
}

impl RenderOnce for PriorityIcon {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let icons = [
            IconName::TaskPriorityBar1,
            IconName::TaskPriorityBar2,
            IconName::TaskPriorityBar3,
        ];
        bars(self.id, icons, self.filled, self.color, window, cx)
    }
}

/// Energy: three bars stacked, filled from the bottom (0 = unset, 1 low … 3 high).
#[derive(IntoElement)]
pub struct EnergyIcon {
    filled: u8,
    id: Option<SharedString>,
    color: Option<Hsla>,
}

impl EnergyIcon {
    pub fn new(filled: u8) -> Self {
        Self {
            filled: filled.min(3),
            id: None,
            color: None,
        }
    }

    pub fn id(mut self, id: impl Into<SharedString>) -> Self {
        self.id = Some(id.into());
        self
    }

    pub fn color(mut self, color: impl Into<Hsla>) -> Self {
        self.color = Some(color.into());
        self
    }
}

impl RenderOnce for EnergyIcon {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let icons = [
            IconName::TaskEnergyBar1,
            IconName::TaskEnergyBar2,
            IconName::TaskEnergyBar3,
        ];
        bars(self.id, icons, self.filled, self.color, window, cx)
    }
}

/// An assignee avatar's rung.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum AssigneeSize {
    /// The icon rung: rows, cards, pickers.
    Icon,
    /// 24 px: the details panel.
    #[default]
    Sm,
}

/// A task's assignee: their photo, else two initials on the hue keyed on their id ("?" on gray
/// when they have no name or have left), or the dashed "unassigned" ring for nobody.
/// Decorative: the name always sits beside it.
#[derive(IntoElement)]
pub struct AssigneeAvatar {
    id: SharedString,
    user_id: Option<SharedString>,
    full_name: Option<SharedString>,
    src: Option<SharedString>,
    assignee_id: bool,
    size: AssigneeSize,
}

impl AssigneeAvatar {
    /// Nobody: the "unassigned" ring.
    pub fn new(id: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            user_id: None,
            full_name: None,
            src: None,
            assignee_id: false,
            size: AssigneeSize::Sm,
        }
    }

    /// A known member: their id (keys the hue), their own name ("" when unset) and photo.
    pub fn person(
        mut self,
        user_id: impl Into<SharedString>,
        full_name: impl Into<SharedString>,
        src: Option<SharedString>,
    ) -> Self {
        self.user_id = Some(user_id.into());
        self.full_name = Some(full_name.into());
        self.src = src;
        self
    }

    /// The task names an assignee nobody knows (a former member): "?" on gray.
    pub fn unknown(mut self) -> Self {
        self.assignee_id = true;
        self
    }

    pub fn size(mut self, size: AssigneeSize) -> Self {
        self.size = size;
        self
    }
}

impl RenderOnce for AssigneeAvatar {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        // Initials come from the person's own name, never "You" (MOD-137).
        let name: Option<SharedString> = match (&self.full_name, self.assignee_id) {
            (Some(n), _) if !n.is_empty() => Some(n.clone()),
            (Some(_), _) | (None, true) => Some("?".into()),
            (None, false) => None,
        };
        let mut avatar = PersonAvatar::new(self.id, name).size(match self.size {
            AssigneeSize::Icon => AvatarSize::Icon,
            AssigneeSize::Sm => AvatarSize::Sm,
        });
        if let Some(key) = self.user_id {
            avatar = avatar.id_key(key);
        }
        if let Some(src) = self.src {
            avatar = avatar.src(src);
        }
        avatar
    }
}
