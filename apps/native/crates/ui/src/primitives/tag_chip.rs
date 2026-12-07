//! Tag chips (`components/tag-chip.tsx`, MOD-97 option C): a quiet neutral pill, a 6 px dot in
//! the tag's hue, then the name. Two drawn sizes that do not follow density: `sm` 18 px in rows
//! and cards, `md` 22 px in the details panel (with a muted ×). An active filter chip adds a 1 px
//! inset ring in the hue. `TagAddButton` is the quiet round "+" that ends a row of chips;
//! `TagChipList` caps a row of chips and folds the rest into a quiet "+n".

use std::rc::Rc;

use moduo_tokens::Token;
use rune::El;

use super::avatar::AvatarHue;
use super::pressable::Press;
use crate::icon::{icon, icon_px, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{focus, style, theme};

/// The hue's dot (`.tag-dot`, `size-1.5`): tags, and projects, accounts and teams beside a name.
pub struct TagDot {
    hue: AvatarHue,
    key: Option<String>,
}

impl TagDot {
    pub fn new(hue: AvatarHue) -> Self {
        Self { hue, key: None }
    }

    /// Names it for tests and measures.
    pub fn key(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }

    pub fn build(self) -> El {
        let size = sp(1.5);
        let dot = rune::el()
            .size(size, size)
            .radius(size / 2.0)
            .fill(self.hue.color());
        match self.key {
            Some(k) => dot.key(k),
            None => dot,
        }
    }
}

/// A tag chip's drawn size.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum TagChipSize {
    /// 18 px, 12 px text: Detailed rows and Board cards.
    #[default]
    Sm,
    /// 22 px, 13 px text: the details panel.
    Md,
}

struct Metrics {
    height: f32,
    text: Token,
    pad_left: f32,
    pad_right: f32,
    pad_right_removable: f32,
    gap: f32,
    remove_icon: f32,
    add_icon: IconSize,
}

impl TagChipSize {
    /// The chip's height in points.
    pub fn height(self) -> f32 {
        self.metrics().height
    }

    // `SIZE` and `ADD_SIZE` in tag-chip.tsx.
    fn metrics(self) -> Metrics {
        match self {
            Self::Sm => Metrics {
                height: sp(4.5),
                text: Token::TextXs,
                pad_left: sp(1.5),
                pad_right: sp(1.75),
                pad_right_removable: sp(0.5),
                gap: sp(1.25),
                remove_icon: sp(2.5),
                add_icon: IconSize::Xs,
            },
            Self::Md => Metrics {
                height: sp(5.5),
                text: Token::TextSm,
                pad_left: sp(2.0),
                pad_right: sp(2.25),
                pad_right_removable: sp(1.0),
                gap: sp(1.5),
                remove_icon: sp(3.0),
                add_icon: IconSize::Sm,
            },
        }
    }
}

/// Name → ×: the ×'s 24 px reach starts clear of the name (`REMOVE_GAP`).
const REMOVE_GAP: f32 = 1.25;

/// A pressable: a button with the ring, Space and Return.
fn pressable(el: El) -> El {
    focus::ring(el.role("button").focusable(true).press_on_return())
}

/// One tag: dot and name, optionally a button (`on_click`) and removable (`on_remove`).
pub struct TagChip {
    key: String,
    name: String,
    hue: AvatarHue,
    size: TagChipSize,
    active: bool,
    max_w: Option<f32>,
    on_click: Option<Press>,
    on_remove: Option<Press>,
}

impl TagChip {
    /// `hue` is the tag's colour (`normalizeLabelColor`; gray when it has none). Its parts are
    /// keyed `<key>-label` and `<key>-remove`.
    pub fn new(key: impl Into<String>, name: impl Into<String>, hue: AvatarHue) -> Self {
        Self {
            key: key.into(),
            name: name.into(),
            hue,
            size: TagChipSize::Sm,
            active: false,
            max_w: None,
            on_click: None,
            on_remove: None,
        }
    }

    pub fn size(mut self, size: TagChipSize) -> Self {
        self.size = size;
        self
    }

    /// An active filter chip: an inset ring in the hue, the name in full foreground.
    pub fn active(mut self, active: bool) -> Self {
        self.active = active;
        self
    }

    /// The widest it gets; a longer name ends in an ellipsis.
    pub fn max_w(mut self, max: f32) -> Self {
        self.max_w = Some(max);
        self
    }

    /// Makes the dot and name a button (filter by this tag).
    pub fn on_click<S: 'static>(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_click = Some(Press::new(f));
        self
    }

    /// The same, from an erased press (a list hands each chip its own).
    pub fn press(mut self, press: Press) -> Self {
        self.on_click = Some(press);
        self
    }

    /// Adds the trailing × that removes the tag.
    pub fn on_remove<S: 'static>(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_remove = Some(Press::new(f));
        self
    }

    pub fn build(self) -> El {
        let m = self.size.metrics();
        let fg = theme::c(Token::Foreground);
        let name_color = if self.active {
            fg
        } else {
            theme::c_alpha(Token::Foreground, 90.0)
        };
        let removable = self.on_remove.is_some();
        let hover_text = format!("Tag: {}", self.name);

        let mut words = rune::text(self.name.clone())
            .font(text::font(Family::Sans, m.text, Token::FontWeightRegular))
            .color(name_color)
            .truncate();
        if self.on_click.is_some() {
            words = words.group_color(fg);
        }
        let mut label = rune::row()
            .key(format!("{}-label", self.key))
            .items_center()
            .min_w(0.0)
            .shrink()
            .gap(m.gap)
            .radius(m.height / 2.0)
            .help(hover_text.clone())
            .child(TagDot::new(self.hue).build())
            .child(words);
        if let Some(press) = &self.on_click {
            label = press.apply(pressable(label.label(hover_text.clone()).hover_group()));
        }

        let mut chip = rune::row()
            .key(self.key.clone())
            .label(hover_text)
            .items_center()
            .min_w(0.0)
            .h(m.height)
            .pl(m.pad_left)
            .pr(if removable {
                m.pad_right_removable
            } else {
                m.pad_right
            })
            .radius(m.height / 2.0)
            .fill(theme::c(Token::TagChipSurface))
            .child(label);
        if removable {
            chip = chip.gap(sp(REMOVE_GAP));
        }
        if self.active {
            chip = chip.box_shadow(style::inset_ring(self.hue.color()));
        }
        if let Some(max) = self.max_w {
            chip = chip.max_w(max);
        }
        let Some(remove) = self.on_remove else {
            return chip;
        };
        // `hit-min`: the target reaches --hit-min around the 14 px button without growing the
        // chip.
        let button = sp(3.5);
        let reach = ((theme::px(Token::HitMin) - button) / 2.0).max(0.0);
        let face = rune::row()
            .center()
            .size(button, button)
            .radius(button / 2.0)
            .group_fill(theme::c(Token::StateActive))
            .child(
                icon_px(IconName::X, m.remove_icon, theme::c(Token::MutedForeground))
                    .group_color(fg),
            );
        let target = rune::row()
            .key(format!("{}-remove", self.key))
            .label(format!("Remove tag {}", self.name))
            .help("Remove tag")
            .padding(reach)
            .mx(-reach)
            .my(-reach)
            .hover_group()
            .child(face);
        chip.child(remove.apply(pressable(target)))
    }
}

/// The "+" that ends a row of chips (MOD-158): round, at the chips' height, a muted plus that
/// lights on hover. Its label is its name and its tooltip.
pub struct TagAddButton {
    key: String,
    size: TagChipSize,
    label: String,
    on_click: Option<Press>,
}

impl TagAddButton {
    pub fn new(key: impl Into<String>) -> Self {
        Self {
            key: key.into(),
            size: TagChipSize::Md,
            label: "Add tag".into(),
            on_click: None,
        }
    }

    /// The chips it follows.
    pub fn size(mut self, size: TagChipSize) -> Self {
        self.size = size;
        self
    }

    pub fn label(mut self, label: impl Into<String>) -> Self {
        self.label = label.into();
        self
    }

    pub fn on_click<S: 'static>(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_click = Some(Press::new(f));
        self
    }

    pub fn build(self) -> El {
        let m = self.size.metrics();
        let el = pressable(
            rune::row()
                .key(self.key)
                .label(self.label.clone())
                .help(self.label)
                .center()
                .size(m.height, m.height)
                .radius(m.height / 2.0)
                .hover_fill(theme::c(Token::StateHover))
                .hover_group()
                .child(
                    icon(IconName::Plus, m.add_icon, theme::c(Token::MutedForeground))
                        .group_color(theme::c(Token::Foreground)),
                ),
        );
        match self.on_click {
            Some(press) => press.apply(el),
            None => el,
        }
    }
}

/// One tag for a `TagChipList`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TagFace {
    pub id: String,
    pub name: String,
    pub hue: AvatarHue,
}

type OnTag = Rc<dyn Fn(String) -> Press>;

/// A capped row of `sm` chips for dense surfaces: the first `max`, each at most 96 px wide, then
/// a quiet "+n" whose tooltip names the rest. It never wraps.
pub struct TagChipList {
    key: String,
    tags: Vec<TagFace>,
    max: usize,
    on_tag: Option<OnTag>,
}

impl TagChipList {
    /// A chip's key is `<key>-<tag id>`; the count's is `<key>-more`.
    pub fn new(key: impl Into<String>, tags: Vec<TagFace>) -> Self {
        Self {
            key: key.into(),
            tags,
            max: 3,
            on_tag: None,
        }
    }

    pub fn max(mut self, max: usize) -> Self {
        self.max = max;
        self
    }

    /// Makes each chip a button (filter by that tag), called with the tag's id.
    pub fn on_tag<S: 'static>(mut self, f: impl Fn(&mut S, &str) + 'static) -> Self {
        let f = Rc::new(f);
        self.on_tag = Some(Rc::new(move |id: String| {
            let f = f.clone();
            Press::new(move |s: &mut S| f(s, &id))
        }));
        self
    }

    pub fn build(self) -> El {
        if self.tags.is_empty() {
            return rune::el();
        }
        let rest: Vec<String> = self
            .tags
            .iter()
            .skip(self.max)
            .map(|t| t.name.clone())
            .collect();
        let mut row = rune::row()
            .key(self.key.clone())
            .label("Tags")
            .items_center()
            .min_w(0.0)
            .gap(sp(1.0));
        for tag in self.tags.into_iter().take(self.max) {
            // LIST_CHIP_MAX, max-w-24.
            let mut chip =
                TagChip::new(format!("{}-{}", self.key, tag.id), tag.name, tag.hue).max_w(sp(24.0));
            if let Some(f) = &self.on_tag {
                chip = chip.press(f(tag.id));
            }
            row = row.child(chip.build());
        }
        if !rest.is_empty() {
            let names = rest.join(", ");
            let noun = if rest.len() == 1 { "tag" } else { "tags" };
            row = row.child(
                rune::row()
                    .key(format!("{}-more", self.key))
                    .role("button")
                    .label(format!("{} more {noun}: {names}", rest.len()))
                    .help(names)
                    .radius(theme::px(Token::RadiusSm))
                    .child(
                        // text-xs's own line height, 1rem.
                        rune::text(format!("+{}", rest.len()))
                            .font(
                                text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular)
                                    .lh(sp(4.0)),
                            )
                            .color(theme::c(Token::SubtleForeground)),
                    ),
            );
        }
        row
    }
}
