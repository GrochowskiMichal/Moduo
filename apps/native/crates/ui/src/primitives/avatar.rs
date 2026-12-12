//! The avatar family (`avatar.tsx`): people round, teams square. A person without a picture (or
//! whose picture fails) shows two initials on a hue keyed on their id, the same on every device
//! (`avatarHue`, FNV-1a, ported bit for bit). Groups fold the rest into "+n". Presence is told by
//! shape, and only green means reachable.

use moduo_tokens::{Rgba, Token};
use rune::{Color, El, Shadow};

use crate::icon::{self, IconName, IconSize};
use crate::mark::ModuoMark;
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

/// The hues an avatar or a team mark may take; gray is for "no one" and apps.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AvatarHue {
    Blue,
    Green,
    Amber,
    Violet,
    Teal,
    Pink,
    Gray,
}

impl AvatarHue {
    /// The six a hash spreads people and teams over (`AVATAR_HUES`).
    pub const SPREAD: [AvatarHue; 6] = [
        Self::Blue,
        Self::Green,
        Self::Amber,
        Self::Violet,
        Self::Teal,
        Self::Pink,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Self::Blue => "blue",
            Self::Green => "green",
            Self::Amber => "amber",
            Self::Violet => "violet",
            Self::Teal => "teal",
            Self::Pink => "pink",
            Self::Gray => "gray",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        Self::SPREAD.into_iter().find(|h| h.name() == name)
    }

    /// The solid hue (`--label`): dots and marks.
    pub fn color(self) -> Color {
        theme::c(self.base())
    }

    fn base(self) -> Token {
        match self {
            Self::Blue => Token::BlueBase,
            Self::Green => Token::GreenBase,
            Self::Amber => Token::AmberBase,
            Self::Violet => Token::VioletBase,
            Self::Teal => Token::TealBase,
            Self::Pink => Token::PinkBase,
            Self::Gray => Token::Neutral400,
        }
    }
}

/// A stable hue for a person or a team: FNV-1a over the key's UTF-16 code units, as the web app.
pub fn avatar_hue(key: &str) -> AvatarHue {
    let mut hash: u32 = 0x811c_9dc5;
    for unit in key.encode_utf16() {
        hash ^= u32::from(unit);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    AvatarHue::SPREAD[(hash % 6) as usize]
}

/// The hue mixed about half into the card (`--label-fill`), under the initials.
pub fn label_fill(hue: AvatarHue) -> Color {
    let t = theme::tokens();
    let base = t.color(hue.base()).unwrap_or(Rgba::TRANSPARENT);
    let card = t.color(Token::Card).unwrap_or(Rgba::TRANSPARENT);
    // design-literal: avatar.tsx mixes the hue 48% into the card
    theme::to_color(moduo_tokens::mix("oklab", base, Some(48.0), card, None).unwrap_or(base))
}

fn name_words(name: &str) -> Vec<String> {
    let trimmed = name.trim();
    let is_email = !trimmed.contains(char::is_whitespace)
        && trimmed
            .split_once('@')
            .is_some_and(|(a, b)| !a.is_empty() && !b.is_empty());
    let base = if is_email {
        &trimmed[..trimmed.find('@').unwrap_or(trimmed.len())]
    } else {
        trimmed
    };
    base.split(|c: char| c.is_whitespace() || c == '.' || c == '_' || c == '-')
        .map(|w| {
            w.trim_start_matches(|c: char| !c.is_alphanumeric())
                .to_string()
        })
        .filter(|w| !w.is_empty())
        .collect()
}

/// A person's two initials (`initialsOf`): first and last word, or a single word's first two letters.
pub fn initials_of(name: &str) -> String {
    let words = name_words(name);
    let first = |w: &str| w.chars().next().map(String::from).unwrap_or_default();
    match words.as_slice() {
        [] => "?".into(),
        [one] => one.chars().take(2).collect::<String>().to_uppercase(),
        [a, .., b] => (first(a) + &first(b)).to_uppercase(),
    }
}

/// A team's two letters (`teamLettersOf`): the first two words' first letters, or a single word's
/// first letter and its next consonant.
pub fn team_letters_of(name: &str) -> String {
    let words = name_words(name);
    let first = |w: &str| w.chars().next().map(String::from).unwrap_or_default();
    match words.as_slice() {
        [] => "?".into(),
        [one] => {
            let letters: Vec<char> = one.chars().collect();
            let consonant = letters[1..]
                .iter()
                .find(|c| c.is_alphabetic() && !"aeiouyAEIOUY".contains(**c))
                .or(letters.get(1));
            let mut s = letters[0].to_string();
            if let Some(c) = consonant {
                s.push(*c);
            }
            s.to_uppercase()
        }
        [a, b, ..] => (first(a) + &first(b)).to_uppercase(),
    }
}

/// An avatar's rung.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum AvatarSize {
    /// On the icon rung, inline with 16 px icons (a row's assignee).
    #[default]
    Icon,
    Sm,
    Default,
    Lg,
    /// Beside a message (`--avatar-feed`).
    Feed,
}

impl AvatarSize {
    pub const ALL: [AvatarSize; 5] = [Self::Icon, Self::Sm, Self::Default, Self::Lg, Self::Feed];

    /// The side, in points.
    pub fn px(self) -> f32 {
        match self {
            Self::Icon => theme::px(Token::Icon),
            Self::Sm => sp(6.),
            Self::Default => sp(8.),
            Self::Lg => sp(10.),
            Self::Feed => theme::px(Token::AvatarFeed),
        }
    }

    fn text(self) -> Token {
        match self {
            Self::Icon => Token::Text3xs,
            Self::Sm => Token::Text2xs,
            Self::Default | Self::Feed => Token::TextXs,
            Self::Lg => Token::TextSm,
        }
    }
}

/// Two letters centred in a box `px` tall.
fn letters(content: String, size: AvatarSize, px: f32) -> El {
    let style = text::font(Family::Sans, size.text(), Token::FontWeightSemibold).lh(px);
    rune::text(content)
        .font(style)
        .color(theme::c(Token::Foreground))
}

/// A person: their photo when they have one, else two initials on their hue. `None` is "unassigned".
#[derive(Clone)]
pub struct PersonAvatar {
    key: String,
    name: Option<String>,
    id: Option<String>,
    photo: Option<rune::Pixels>,
    size: AvatarSize,
}

impl PersonAvatar {
    /// `key` is the element key (its initials are `<key>-initials`).
    pub fn new(key: impl Into<String>, name: Option<String>) -> Self {
        Self {
            key: key.into(),
            name,
            id: None,
            photo: None,
            size: AvatarSize::Icon,
        }
    }

    /// The person's id: keys the hue, so a rename keeps it.
    pub fn id_key(mut self, id: impl Into<String>) -> Self {
        self.id = Some(id.into());
        self
    }

    /// Their photo, loaded by the caller (`rune::ImageCache`; never logged: its URL can be
    /// signed). The initials stay underneath: they show while it loads and when it fails.
    pub fn photo(mut self, photo: rune::Pixels) -> Self {
        self.photo = Some(photo);
        self
    }

    pub fn size(mut self, size: AvatarSize) -> Self {
        self.size = size;
        self
    }

    pub fn build(self) -> El {
        let px = self.size.px();
        let radius = theme::px(Token::AvatarRadius).min(px / 2.);
        let base = rune::el()
            .key(self.key.clone())
            .size(px, px)
            .radius(radius)
            .clip_rounded(radius);
        let Some(name) = self.name else {
            return base
                .border(1.0, theme::c(Token::SubtleForeground))
                .border_dash(sp(0.75), sp(0.75));
        };
        let initials = initials_of(&name);
        let hue = if initials == "?" {
            AvatarHue::Gray
        } else {
            avatar_hue(self.id.as_deref().unwrap_or(&name))
        };
        let face = rune::el()
            .key(format!("{}-initials", self.key))
            .label(initials.clone())
            .w_full()
            .h_full()
            .center()
            .radius(radius)
            .fill(label_fill(hue))
            .child(letters(initials, self.size, px));
        let el = base.child(face);
        match self.photo {
            Some(p) => el.child(
                rune::el()
                    .pin(Some(0.0), Some(0.0), Some(0.0), Some(0.0))
                    .radius(radius)
                    .pixels_fit(&p, rune::SurfaceFit::Fill),
            ),
            None => el,
        }
    }
}

/// Who an `AppAvatar` stands for.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum AppKind {
    /// A connected app (what an API key wrote): a plug on gray.
    #[default]
    App,
    /// Moduo's own work: the mark on gray.
    Moduo,
}

/// Not a person: a connected app or Moduo itself, never a missing person.
#[derive(Clone, Copy, Debug)]
pub struct AppAvatar {
    kind: AppKind,
    size: AvatarSize,
}

impl AppAvatar {
    pub fn new(kind: AppKind) -> Self {
        Self {
            kind,
            size: AvatarSize::Icon,
        }
    }

    pub fn size(mut self, size: AvatarSize) -> Self {
        self.size = size;
        self
    }

    pub fn build(self) -> El {
        let glyph = match self.size {
            AvatarSize::Icon => IconSize::Xs,
            AvatarSize::Sm | AvatarSize::Feed => IconSize::Sm,
            AvatarSize::Default => IconSize::Md,
            AvatarSize::Lg => IconSize::Lg,
        };
        let fg = theme::c(Token::Foreground);
        let px = self.size.px();
        rune::el()
            .size(px, px)
            .center()
            .radius(theme::px(Token::AvatarRadius).min(px / 2.))
            .fill(label_fill(AvatarHue::Gray))
            .child(match self.kind {
                AppKind::App => icon::icon(IconName::Plug, glyph, fg),
                AppKind::Moduo => ModuoMark::new(glyph).color(fg).build(),
            })
    }
}

/// A team: two letters on its hue in a rounded square, so people and teams never read alike.
#[derive(Clone, Debug)]
pub struct TeamMark {
    name: String,
    id: Option<String>,
    letters: Option<String>,
    color: Option<AvatarHue>,
    size: AvatarSize,
    key: Option<String>,
}

impl TeamMark {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            id: None,
            letters: None,
            color: None,
            size: AvatarSize::Icon,
            key: None,
        }
    }

    /// The team's id: keys the hue, so a rename keeps it.
    pub fn id_key(mut self, id: impl Into<String>) -> Self {
        self.id = Some(id.into());
        self
    }

    /// The team's own letters, when someone edited them.
    pub fn letters(mut self, letters: impl Into<String>) -> Self {
        self.letters = Some(letters.into());
        self
    }

    /// The hue picked for the team, by name; anything else falls back to the stable one.
    pub fn color(mut self, name: &str) -> Self {
        self.color = AvatarHue::from_name(name);
        self
    }

    pub fn size(mut self, size: AvatarSize) -> Self {
        self.size = size;
        self
    }

    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    /// The two letters it shows.
    pub fn shown_letters(&self) -> String {
        self.letters
            .as_ref()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .unwrap_or_else(|| team_letters_of(&self.name))
            .chars()
            .take(2)
            .collect::<String>()
            .to_uppercase()
    }

    pub fn build(self) -> El {
        let hue = self
            .color
            .unwrap_or_else(|| avatar_hue(self.id.as_deref().unwrap_or(&self.name)));
        let shown = self.shown_letters();
        let px = self.size.px();
        let el = rune::el()
            .size(px, px)
            .center()
            .radius(theme::px(Token::RadiusSm))
            .fill(label_fill(hue))
            .child(letters(shown, self.size, px));
        match self.key {
            Some(k) => el.key(k),
            None => el,
        }
    }
}

/// Avatars overlapping, the rest folded into "+n".
pub struct AvatarGroup {
    key: String,
    max: usize,
    size: AvatarSize,
    children: Vec<El>,
}

impl AvatarGroup {
    /// `key` is the element key (its count is `<key>-count`).
    pub fn new(key: impl Into<String>) -> Self {
        Self {
            key: key.into(),
            max: 3,
            size: AvatarSize::Default,
            children: Vec::new(),
        }
    }

    /// How many show before the count.
    pub fn max(mut self, max: usize) -> Self {
        self.max = max;
        self
    }

    /// The rung of the count (match the avatars').
    pub fn size(mut self, size: AvatarSize) -> Self {
        self.size = size;
        self
    }

    pub fn child(mut self, child: El) -> Self {
        self.children.push(child);
        self
    }

    pub fn children(mut self, children: impl IntoIterator<Item = El>) -> Self {
        self.children.extend(children);
        self
    }

    pub fn build(self) -> El {
        let total = self.children.len();
        let more = total.saturating_sub(self.max);
        let ring = theme::c(Token::Background);
        let full = theme::px(Token::RadiusFull);
        // `border-2 border-background`, outside each avatar; `-ml-2` overlaps them.
        let ringed = |el: El, first: bool| {
            let el = el.radius(full).border(sp(0.5), ring).border_layout();
            if first {
                el
            } else {
                el.ml(-sp(2.))
            }
        };
        let mut el = rune::row().key(self.key.clone()).center_y();
        for (i, child) in self.children.into_iter().take(self.max).enumerate() {
            el = el.child(ringed(rune::el().child(child), i == 0));
        }
        if more > 0 {
            let label = format!("+{more}");
            let px = self.size.px();
            let style = text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular);
            el = el.child(ringed(
                rune::el()
                    .key(format!("{}-count", self.key))
                    .label(label.clone())
                    .size(px, px)
                    .center()
                    .fill(theme::c(Token::Muted))
                    .child(
                        rune::text(label)
                            .font(style)
                            .color(theme::c(Token::MutedForeground)),
                    ),
                false,
            ));
        }
        el
    }
}

/// Whether someone is reachable now: green only for reachable, grey shapes for the rest.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Presence {
    Reachable,
    Away,
    DoNotDisturb,
    Focusing,
    InCall,
    Offline,
}

impl Presence {
    pub const ALL: [Presence; 6] = [
        Self::Reachable,
        Self::Away,
        Self::DoNotDisturb,
        Self::Focusing,
        Self::InCall,
        Self::Offline,
    ];

    /// The words a screen reader hears.
    pub fn words(self) -> &'static str {
        match self {
            Self::Reachable => "Online",
            Self::Away => "Away",
            Self::DoNotDisturb => "Do not disturb",
            Self::Focusing => "Focusing",
            Self::InCall => "In a call",
            Self::Offline => "",
        }
    }
}

/// The presence badge, on an avatar's corner (a child of the avatar's box) or inline in text.
#[derive(Clone, Copy, Debug)]
pub struct PresenceBadge {
    state: Presence,
    large: bool,
    inline: bool,
}

impl PresenceBadge {
    pub fn new(state: Presence) -> Self {
        Self {
            state,
            large: false,
            inline: false,
        }
    }

    /// On a large avatar.
    pub fn large(mut self, large: bool) -> Self {
        self.large = large;
        self
    }

    /// In a row of text instead of on a corner.
    pub fn inline(mut self, inline: bool) -> Self {
        self.inline = inline;
        self
    }

    pub fn build(self) -> El {
        if self.state == Presence::Offline {
            return rune::el();
        }
        let card = theme::c(Token::Card);
        let grey = theme::c(Token::MutedForeground);
        let full = theme::px(Token::RadiusFull);
        let size = if self.large { sp(3.) } else { sp(2.5) };
        let mut el = rune::el()
            .role("img")
            .label(self.state.words())
            .size(size, size)
            .center()
            .radius(full)
            // A ring in the card's colour parts it from the avatar under it.
            .box_shadow(Shadow {
                x: 0.0,
                y: 0.0,
                blur: 0.0,
                spread: sp(0.5),
                color: card,
                inset: false,
            });
        if !self.inline {
            el = el.pin(None, None, Some(-sp(0.5)), Some(-sp(0.5)));
        }
        let dot = |side: f32, color: Color| rune::el().size(side, side).radius(full).fill(color);
        match self.state {
            Presence::Reachable => el.fill(theme::c(Token::PresenceReachable)),
            Presence::DoNotDisturb => el.fill(grey).child(
                rune::el()
                    .h(sp(0.5))
                    .w(size * 0.6) // design-literal: the bar is 60% of the badge
                    .radius(full)
                    .fill(card),
            ),
            Presence::InCall => el.fill(grey).child(dot(sp(1.), card)),
            Presence::Away => el.border(sp(0.5), grey).fill(card),
            Presence::Focusing => el.border(sp(0.5), grey).fill(card).child(dot(sp(1.), grey)),
            Presence::Offline => el,
        }
    }
}
