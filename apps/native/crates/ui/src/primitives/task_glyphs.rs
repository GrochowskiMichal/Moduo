//! Tasks' own glyphs, drawn from the web app's SVGs (`bun run native:icons`): the status icons
//! (`status-icon.tsx`: an icon belongs to the category, never to a project's own status), the
//! priority and energy bars (`level-icons.tsx`: three bars always drawn, the level read by
//! fill, the rest faint ghosts) and a task's assignee (`assignee-avatar.tsx`). All on the icon
//! rung, in the colour the caller gives (Rune has no inherited text colour; the foreground
//! otherwise).

use moduo_tokens::Token;
use rune::{Color, El};

use super::avatar::{AvatarSize, PersonAvatar};
use crate::icon::{self, IconName, IconSize};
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

    pub fn icon(self) -> IconName {
        match self {
            Self::Backlog => IconName::TaskStatusBacklog,
            Self::Todo => IconName::TaskStatusTodo,
            Self::InProgress => IconName::TaskStatusInProgress,
            Self::Done => IconName::TaskStatusDone,
            Self::WontDo => IconName::TaskStatusWontDo,
        }
    }
}

fn ink(color: Option<Color>) -> Color {
    color.unwrap_or_else(|| theme::c(Token::Foreground))
}

/// A status category's icon (`size-icon-sm`).
#[derive(Clone, Debug)]
pub struct StatusIcon {
    glyph: StatusGlyph,
    key: Option<String>,
    color: Option<Color>,
    label: Option<String>,
}

impl StatusIcon {
    pub fn new(glyph: StatusGlyph) -> Self {
        Self {
            glyph,
            key: None,
            color: None,
            label: None,
        }
    }

    /// The words a reader hears for the glyph (an image then; decorative otherwise).
    pub fn label(mut self, label: impl Into<String>) -> Self {
        self.label = Some(label.into());
        self
    }

    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    pub fn color(mut self, color: Color) -> Self {
        self.color = Some(color);
        self
    }

    pub fn build(self) -> El {
        let mut el = icon::icon(self.glyph.icon(), IconSize::Sm, ink(self.color));
        if let Some(k) = self.key {
            el = el.key(k);
        }
        match self.label {
            Some(l) => el.role("img").label(l),
            None => el,
        }
    }
}

/// Three bars: `filled` of them in the colour, the rest at a quarter.
fn bars(key: Option<String>, icons: [IconName; 3], filled: u8, color: Option<Color>) -> El {
    let size = IconSize::Sm.px();
    let color = ink(color);
    let mut frame = rune::el().size(size, size);
    if let Some(k) = key {
        frame = frame.key(k);
    }
    for (i, name) in icons.into_iter().enumerate() {
        let c = if (i as u8) < filled {
            color
        } else {
            Color {
                a: color.a * 0.25, // design-literal: opacity-25, the unfilled bars
                ..color
            }
        };
        frame = frame.child(icon::icon(name, IconSize::Sm, c).absolute(0.0, 0.0));
    }
    frame
}

/// Priority: three bars rising left to right, `filled` of them (0 = unset, 1 low … 3 high).
#[derive(Clone, Debug)]
pub struct PriorityIcon {
    filled: u8,
    key: Option<String>,
    color: Option<Color>,
}

impl PriorityIcon {
    pub fn new(filled: u8) -> Self {
        Self {
            filled: filled.min(3),
            key: None,
            color: None,
        }
    }

    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    pub fn color(mut self, color: Color) -> Self {
        self.color = Some(color);
        self
    }

    pub fn build(self) -> El {
        let icons = [
            IconName::TaskPriorityBar1,
            IconName::TaskPriorityBar2,
            IconName::TaskPriorityBar3,
        ];
        bars(self.key, icons, self.filled, self.color)
    }
}

/// Energy: three bars stacked, filled from the bottom (0 = unset, 1 low … 3 high).
#[derive(Clone, Debug)]
pub struct EnergyIcon {
    filled: u8,
    key: Option<String>,
    color: Option<Color>,
}

impl EnergyIcon {
    pub fn new(filled: u8) -> Self {
        Self {
            filled: filled.min(3),
            key: None,
            color: None,
        }
    }

    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    pub fn color(mut self, color: Color) -> Self {
        self.color = Some(color);
        self
    }

    pub fn build(self) -> El {
        let icons = [
            IconName::TaskEnergyBar1,
            IconName::TaskEnergyBar2,
            IconName::TaskEnergyBar3,
        ];
        bars(self.key, icons, self.filled, self.color)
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
#[derive(Clone, Debug)]
pub struct AssigneeAvatar {
    key: String,
    user_id: Option<String>,
    full_name: Option<String>,
    photo: Option<rune::Pixels>,
    assignee_id: bool,
    size: AssigneeSize,
}

impl AssigneeAvatar {
    /// Nobody: the "unassigned" ring. `key` is the element key.
    pub fn new(key: impl Into<String>) -> Self {
        Self {
            key: key.into(),
            user_id: None,
            full_name: None,
            photo: None,
            assignee_id: false,
            size: AssigneeSize::Sm,
        }
    }

    /// A known member: their id (keys the hue), their own name ("" when unset) and photo.
    pub fn person(
        mut self,
        user_id: impl Into<String>,
        full_name: impl Into<String>,
        photo: Option<rune::Pixels>,
    ) -> Self {
        self.user_id = Some(user_id.into());
        self.full_name = Some(full_name.into());
        self.photo = photo;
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

    pub fn build(self) -> El {
        // Initials come from the person's own name, never "You" (MOD-137).
        let name: Option<String> = match (&self.full_name, self.assignee_id) {
            (Some(n), _) if !n.is_empty() => Some(n.clone()),
            (Some(_), _) | (None, true) => Some("?".into()),
            (None, false) => None,
        };
        let mut avatar = PersonAvatar::new(self.key, name).size(match self.size {
            AssigneeSize::Icon => AvatarSize::Icon,
            AssigneeSize::Sm => AvatarSize::Sm,
        });
        if let Some(key) = self.user_id {
            avatar = avatar.id_key(key);
        }
        if let Some(p) = self.photo {
            avatar = avatar.photo(p);
        }
        avatar.build()
    }
}
