//! The avatar family (`avatar.tsx`): people round, teams square. A person without a picture (or
//! whose picture fails) shows two initials on a hue keyed on their id, the same on every device
//! (`avatarHue`, FNV-1a, ported bit for bit). Groups fold the rest into "+n". Presence is told by
//! shape, and only green means reachable.

use std::path::PathBuf;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    div, img, prelude::*, AnyElement, App, ElementId, Hsla, ImageSource, ObjectFit, Pixels, Role,
    SharedString, Window,
};
use moduo_tokens::{Rgba, Token};

use crate::icon::{Icon, IconName, IconSize};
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
    pub fn color(self, cx: &App) -> Hsla {
        theme::color(cx, self.base())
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
pub fn label_fill(hue: AvatarHue, cx: &App) -> Hsla {
    let t = theme::tokens(cx);
    let base = t.color(hue.base()).unwrap_or(Rgba::TRANSPARENT);
    let card = t.color(Token::Card).unwrap_or(Rgba::TRANSPARENT);
    theme::to_hsla(moduo_tokens::mix("oklab", base, Some(48.0), card, None).unwrap_or(base))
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

    pub fn px(self, cx: &App) -> Pixels {
        match self {
            Self::Icon => theme::px(cx, Token::Icon),
            Self::Sm => sp(6.),
            Self::Default => sp(8.),
            Self::Lg => sp(10.),
            Self::Feed => theme::px(cx, Token::AvatarFeed),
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

fn source(src: &SharedString) -> ImageSource {
    if src.starts_with("http://") || src.starts_with("https://") {
        ImageSource::from(src.clone())
    } else {
        ImageSource::from(PathBuf::from(src.as_ref()))
    }
}

/// A person: their photo when they have one, else two initials on their hue. `None` is "unassigned".
#[derive(IntoElement)]
pub struct PersonAvatar {
    id: SharedString,
    name: Option<SharedString>,
    key: Option<SharedString>,
    src: Option<SharedString>,
    size: AvatarSize,
}

impl PersonAvatar {
    pub fn new(id: impl Into<SharedString>, name: Option<SharedString>) -> Self {
        Self {
            id: id.into(),
            name,
            key: None,
            src: None,
            size: AvatarSize::Icon,
        }
    }

    /// The person's id: keys the hue, so a rename keeps it.
    pub fn id_key(mut self, key: impl Into<SharedString>) -> Self {
        self.key = Some(key.into());
        self
    }

    /// Their photo (never logged: it can be a signed URL).
    pub fn src(mut self, src: impl Into<SharedString>) -> Self {
        self.src = Some(src.into());
        self
    }

    pub fn size(mut self, size: AvatarSize) -> Self {
        self.size = size;
        self
    }
}

impl RenderOnce for PersonAvatar {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let px = self.size.px(cx);
        // `--radius-full` is 9999px; GPUI draws a radius past half the box square, and clips no
        // child to a rounded parent, so the fill takes the clamped radius too.
        let radius = theme::px(cx, Token::AvatarRadius).min(px / 2.);
        let base = div()
            .id(ElementId::Name(self.id.clone()))
            .test_support()
            .relative()
            .flex_none()
            .size(px)
            .overflow_hidden()
            .rounded(radius);
        let Some(name) = self.name else {
            return base
                .border_1()
                .border_dashed()
                .border_color(theme::color(cx, Token::SubtleForeground));
        };
        let initials = initials_of(&name);
        let hue = if initials == "?" {
            AvatarHue::Gray
        } else {
            avatar_hue(self.key.as_deref().unwrap_or(&name))
        };
        let letters = text::font(
            div()
                .id(ElementId::Name(format!("{}-initials", self.id).into()))
                .test_support()
                .aria_label(SharedString::from(initials.clone()))
                .size_full()
                .flex()
                .items_center()
                .justify_center()
                .rounded(radius)
                .bg(label_fill(hue, cx))
                .text_color(theme::color(cx, Token::Foreground)),
            Family::Sans,
            self.size.text(),
            Token::FontWeightSemibold,
            cx,
        )
        .line_height(px)
        .child(initials);
        base.child(letters).children(self.src.map(|src| {
            // The initials stay underneath: they show while it loads and when it fails.
            img(source(&src))
                .absolute()
                .inset_0()
                .size_full()
                .object_fit(ObjectFit::Cover)
                .with_fallback(|| div().into_any_element())
        }))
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
#[derive(IntoElement)]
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
}

impl RenderOnce for AppAvatar {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let glyph = match self.size {
            AvatarSize::Icon => IconSize::Xs,
            AvatarSize::Sm | AvatarSize::Feed => IconSize::Sm,
            AvatarSize::Default => IconSize::Md,
            AvatarSize::Lg => IconSize::Lg,
        };
        let fg = theme::color(cx, Token::Foreground);
        div()
            .flex_none()
            .size(self.size.px(cx))
            .flex()
            .items_center()
            .justify_center()
            .rounded(theme::px(cx, Token::AvatarRadius))
            .bg(label_fill(AvatarHue::Gray, cx))
            .text_color(fg)
            .child(match self.kind {
                AppKind::App => Icon::new(IconName::Plug)
                    .size(glyph)
                    .color(fg)
                    .into_any_element(),
                AppKind::Moduo => ModuoMark::new(glyph).into_any_element(),
            })
    }
}

/// A team: two letters on its hue in a rounded square, so people and teams never read alike.
#[derive(IntoElement)]
pub struct TeamMark {
    name: SharedString,
    key: Option<SharedString>,
    letters: Option<SharedString>,
    color: Option<AvatarHue>,
    size: AvatarSize,
}

impl TeamMark {
    pub fn new(name: impl Into<SharedString>) -> Self {
        Self {
            name: name.into(),
            key: None,
            letters: None,
            color: None,
            size: AvatarSize::Icon,
        }
    }

    pub fn id_key(mut self, key: impl Into<SharedString>) -> Self {
        self.key = Some(key.into());
        self
    }

    /// The team's own letters, when someone edited them.
    pub fn letters(mut self, letters: impl Into<SharedString>) -> Self {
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
}

impl RenderOnce for TeamMark {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let hue = self
            .color
            .unwrap_or_else(|| avatar_hue(self.key.as_deref().unwrap_or(&self.name)));
        let letters: String = self
            .letters
            .as_ref()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .unwrap_or_else(|| team_letters_of(&self.name))
            .chars()
            .take(2)
            .collect::<String>()
            .to_uppercase();
        let px = self.size.px(cx);
        text::font(
            div()
                .flex_none()
                .size(px)
                .flex()
                .items_center()
                .justify_center()
                .rounded(theme::px(cx, Token::RadiusSm))
                .bg(label_fill(hue, cx))
                .text_color(theme::color(cx, Token::Foreground)),
            Family::Sans,
            self.size.text(),
            Token::FontWeightSemibold,
            cx,
        )
        .line_height(px)
        .child(letters)
    }
}

/// Avatars overlapping, the rest folded into "+n".
#[derive(IntoElement)]
pub struct AvatarGroup {
    id: SharedString,
    max: usize,
    size: AvatarSize,
    children: Vec<AnyElement>,
}

impl AvatarGroup {
    pub fn new(id: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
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
}

impl ParentElement for AvatarGroup {
    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {
        self.children.extend(elements);
    }
}

impl RenderOnce for AvatarGroup {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let total = self.children.len();
        let more = total.saturating_sub(self.max);
        let ring = theme::color(cx, Token::Background);
        let mut el = div().flex().items_center();
        for (i, child) in self.children.into_iter().take(self.max).enumerate() {
            el = el.child(
                div()
                    .flex_none()
                    .rounded_full()
                    .border_2()
                    .border_color(ring)
                    .when(i > 0, |el| el.ml(-sp(2.)))
                    .child(child),
            );
        }
        if more > 0 {
            let label = SharedString::from(format!("+{more}"));
            el = el.child(
                text::font(
                    div()
                        .id(ElementId::Name(format!("{}-count", self.id).into()))
                        .test_support()
                        .aria_label(label.clone())
                        .ml(-sp(2.))
                        .flex_none()
                        .size(self.size.px(cx))
                        .flex()
                        .items_center()
                        .justify_center()
                        .rounded_full()
                        .border_2()
                        .border_color(ring)
                        .bg(theme::color(cx, Token::Muted))
                        .text_color(theme::color(cx, Token::MutedForeground)),
                    Family::Sans,
                    Token::TextSm,
                    Token::FontWeightRegular,
                    cx,
                )
                .child(label),
            );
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

/// The presence badge, on an avatar's corner (inside a `relative` wrapper) or inline in text.
#[derive(IntoElement)]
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
}

impl RenderOnce for PresenceBadge {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        if self.state == Presence::Offline {
            return div().into_any_element();
        }
        let card = theme::color(cx, Token::Card);
        let grey = theme::color(cx, Token::MutedForeground);
        let size = if self.large { sp(3.) } else { sp(2.5) };
        let el = div()
            .id(ElementId::Name(self.state.words().into()))
            .role(Role::Image)
            .aria_label(self.state.words())
            .flex_none()
            .size(size)
            .flex()
            .items_center()
            .justify_center()
            .rounded_full()
            .shadow(vec![gpui_kit::BoxShadow {
                color: card,
                offset: gpui_kit::point(sp(0.), sp(0.)),
                blur_radius: sp(0.),
                spread_radius: sp(0.5),
                inset: false,
            }])
            .when(!self.inline, |el| {
                el.absolute().right(-sp(0.5)).bottom(-sp(0.5))
            });
        match self.state {
            Presence::Reachable => el.bg(theme::color(cx, Token::PresenceReachable)),
            Presence::DoNotDisturb => el
                .bg(grey)
                .child(div().h(sp(0.5)).w(size * 0.6).rounded_full().bg(card)),
            Presence::InCall => el
                .bg(grey)
                .child(div().size(sp(1.)).rounded_full().bg(card)),
            Presence::Away => el.border_2().border_color(grey).bg(card),
            Presence::Focusing => el
                .border_2()
                .border_color(grey)
                .bg(card)
                .child(div().size(sp(1.)).rounded_full().bg(grey)),
            Presence::Offline => el,
        }
        .into_any_element()
    }
}
