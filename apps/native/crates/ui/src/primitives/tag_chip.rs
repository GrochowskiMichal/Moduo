//! Tag chips (`components/tag-chip.tsx`, MOD-97 option C): a quiet neutral pill, a 6 px dot in
//! the tag's hue, then the name. Two drawn sizes that do not follow density: `sm` 18 px in rows
//! and cards, `md` 22 px in the details panel (with a muted ×). An active filter chip adds a 1 px
//! inset ring in the hue. `TagAddButton` is the quiet round "+" that ends a row of chips;
//! `TagChipList` caps a row of chips and folds the rest into a quiet "+n".

use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{div, prelude::*, svg, AnyElement, App, ElementId, Role, SharedString, Window};
use moduo_tokens::Token;

use super::avatar::AvatarHue;
use super::pressable::{pressable, OnPress};
use super::tooltip::tooltip;
use crate::icon::{Icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{style, theme};

/// The hue's dot (`.tag-dot`, `size-1.5`): tags, and projects, accounts and teams beside a name.
#[derive(IntoElement)]
pub struct TagDot {
    hue: AvatarHue,
    id: Option<SharedString>,
}

impl TagDot {
    pub fn new(hue: AvatarHue) -> Self {
        Self { hue, id: None }
    }

    /// Names it for tests and measures.
    pub fn id(mut self, id: impl Into<SharedString>) -> Self {
        self.id = Some(id.into());
        self
    }
}

impl RenderOnce for TagDot {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let dot = div()
            .flex_none()
            .size(sp(1.5))
            .rounded_full()
            .bg(self.hue.color(cx));
        match self.id {
            Some(id) => dot
                .id(ElementId::Name(id))
                .test_support()
                .into_any_element(),
            None => dot.into_any_element(),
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
    height: gpui_kit::Pixels,
    text: Token,
    pad_left: gpui_kit::Pixels,
    pad_right: gpui_kit::Pixels,
    pad_right_removable: gpui_kit::Pixels,
    gap: gpui_kit::Pixels,
    remove_icon: gpui_kit::Pixels,
    add_icon: IconSize,
}

impl TagChipSize {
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
                pad_left: sp(2.),
                pad_right: sp(2.25),
                pad_right_removable: sp(1.),
                gap: sp(1.5),
                remove_icon: sp(3.),
                add_icon: IconSize::Sm,
            },
        }
    }
}

/// The dot and the name, in the chip's own gap.
fn label_content<E: ParentElement + Styled>(
    el: E,
    gap: gpui_kit::Pixels,
    hue: AvatarHue,
    name: SharedString,
) -> E {
    el.flex()
        .min_w_0()
        .items_center()
        .gap(gap)
        .child(TagDot::new(hue))
        .child(text::line(name))
}

/// Name → ×: the ×'s 24 px reach starts clear of the name (`REMOVE_GAP`).
const REMOVE_GAP: f32 = 1.25;

/// One tag: dot and name, optionally a button (`on_click`) and removable (`on_remove`).
#[derive(IntoElement)]
pub struct TagChip {
    id: SharedString,
    name: SharedString,
    hue: AvatarHue,
    size: TagChipSize,
    active: bool,
    max_w: Option<gpui_kit::Pixels>,
    on_click: Option<OnPress>,
    on_remove: Option<OnPress>,
}

impl TagChip {
    /// `hue` is the tag's colour (`normalizeLabelColor`; gray when it has none).
    pub fn new(id: impl Into<SharedString>, name: impl Into<SharedString>, hue: AvatarHue) -> Self {
        Self {
            id: id.into(),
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
    pub fn max_w(mut self, max: gpui_kit::Pixels) -> Self {
        self.max_w = Some(max);
        self
    }

    /// Makes the dot and name a button (filter by this tag).
    pub fn on_click(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_click = Some(Rc::new(f));
        self
    }

    /// Adds the trailing × that removes the tag.
    pub fn on_remove(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_remove = Some(Rc::new(f));
        self
    }
}

impl RenderOnce for TagChip {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let m = self.size.metrics();
        let fg = theme::color(cx, Token::Foreground);
        let muted = theme::color(cx, Token::MutedForeground);
        let name_color = if self.active {
            fg
        } else {
            fg.opacity(0.9) // design-literal: text-foreground/90
        };
        let removable = self.on_remove.is_some();
        let hover_text = SharedString::from(format!("Tag: {}", self.name));
        let label_id = ElementId::Name(format!("{}-label", self.id).into());
        let label: AnyElement = match self.on_click.clone() {
            Some(f) => {
                let (el, _) = pressable(label_id, false, Some(f), window, cx);
                el.aria_label(hover_text.clone())
                    .tooltip(tooltip(hover_text))
                    .rounded_full()
                    .hover(move |s| s.text_color(fg))
                    .map(|el| label_content(el, m.gap, self.hue, self.name.clone()))
                    .into_any_element()
            }
            None => label_content(div().id(label_id), m.gap, self.hue, self.name.clone())
                .tooltip(tooltip(hover_text))
                .into_any_element(),
        };

        let chip = div()
            .id(ElementId::Name(self.id.clone()))
            .test_support()
            .aria_label(SharedString::from(format!("Tag: {}", self.name)))
            .flex_none()
            .flex()
            .items_center()
            .min_w_0()
            .max_w_full()
            .whitespace_nowrap()
            .h(m.height)
            .pl(m.pad_left)
            .pr(if removable {
                m.pad_right_removable
            } else {
                m.pad_right
            })
            .when(removable, |el| el.gap(sp(REMOVE_GAP)))
            .rounded_full()
            .bg(theme::color(cx, Token::TagChipSurface))
            .text_color(name_color)
            .when(self.active, |el| {
                el.shadow(vec![style::inset_ring(self.hue.color(cx))])
            })
            .when_some(self.max_w, |el, max| el.max_w(max));
        // `leading-none` sits beside `text-sm`/`text-xs`, whose own line height wins in Tailwind v4
        // (the web's label measures 18.5625 tall): the size's leading, as `text::font` sets it.
        let chip =
            text::font(chip, Family::Sans, m.text, Token::FontWeightRegular, cx).child(label);
        match self.on_remove {
            Some(f) => {
                let (remove, _) = pressable(
                    ElementId::Name(format!("{}-remove", self.id).into()),
                    false,
                    Some(f),
                    window,
                    cx,
                );
                // `hit-min`: the target reaches --hit-min around the 14 px button without
                // growing the chip.
                let button = sp(3.5);
                let reach = ((theme::px(cx, Token::HitMin) - button) / 2.).max(sp(0.));
                let active = theme::color(cx, Token::StateActive);
                chip.child(
                    remove
                        .aria_label(SharedString::from(format!("Remove tag {}", self.name)))
                        .tooltip(tooltip("Remove tag".into()))
                        .flex_none()
                        .p(reach)
                        .m(-reach)
                        .child(
                            div()
                                .size(button)
                                .flex()
                                .items_center()
                                .justify_center()
                                .rounded_full()
                                .text_color(muted)
                                .hover(move |s| s.bg(active).text_color(fg))
                                .child(
                                    svg()
                                        .path(IconName::X.path())
                                        .size(m.remove_icon)
                                        .text_color(muted),
                                ),
                        ),
                )
            }
            None => chip,
        }
    }
}

/// The "+" that ends a row of chips (MOD-158): round, at the chips' height, a muted plus that
/// lights on hover. Its label is its name and its tooltip.
#[derive(IntoElement)]
pub struct TagAddButton {
    id: SharedString,
    size: TagChipSize,
    label: SharedString,
    on_click: Option<OnPress>,
}

impl TagAddButton {
    pub fn new(id: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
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

    pub fn label(mut self, label: impl Into<SharedString>) -> Self {
        self.label = label.into();
        self
    }

    pub fn on_click(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_click = Some(Rc::new(f));
        self
    }
}

impl RenderOnce for TagAddButton {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let m = self.size.metrics();
        let (el, _) = pressable(
            ElementId::Name(self.id.clone()),
            false,
            self.on_click,
            window,
            cx,
        );
        let fg = theme::color(cx, Token::Foreground);
        let hover = theme::color(cx, Token::StateHover);
        el.aria_label(self.label.clone())
            .tooltip(tooltip(self.label))
            .flex_none()
            .size(m.height)
            .flex()
            .items_center()
            .justify_center()
            .rounded_full()
            .text_color(theme::color(cx, Token::MutedForeground))
            .hover(move |s| s.bg(hover).text_color(fg))
            .child(Icon::new(IconName::Plus).size(m.add_icon))
    }
}

/// One tag for a `TagChipList`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TagFace {
    pub id: SharedString,
    pub name: SharedString,
    pub hue: AvatarHue,
}

type OnTag = Rc<dyn Fn(&SharedString, &mut Window, &mut App)>;

/// A capped row of `sm` chips for dense surfaces: the first `max`, each at most 96 px wide, then
/// a quiet "+n" whose tooltip names the rest. It never wraps.
#[derive(IntoElement)]
pub struct TagChipList {
    id: SharedString,
    tags: Vec<TagFace>,
    max: usize,
    on_tag: Option<OnTag>,
}

impl TagChipList {
    /// A chip's id is `<id>-<tag id>`; the count's is `<id>-more`.
    pub fn new(id: impl Into<SharedString>, tags: Vec<TagFace>) -> Self {
        Self {
            id: id.into(),
            tags,
            max: 3,
            on_tag: None,
        }
    }

    pub fn max(mut self, max: usize) -> Self {
        self.max = max;
        self
    }

    /// Makes each chip a button (filter by that tag).
    pub fn on_tag(mut self, f: impl Fn(&SharedString, &mut Window, &mut App) + 'static) -> Self {
        self.on_tag = Some(Rc::new(f));
        self
    }
}

impl RenderOnce for TagChipList {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        if self.tags.is_empty() {
            return div().into_any_element();
        }
        let rest: Vec<SharedString> = self
            .tags
            .iter()
            .skip(self.max)
            .map(|t| t.name.clone())
            .collect();
        let mut row = div()
            .id(ElementId::Name(self.id.clone()))
            .flex()
            .min_w_0()
            .items_center()
            .gap(sp(1.))
            .aria_label(SharedString::from("Tags"));
        for tag in self.tags.into_iter().take(self.max) {
            let mut chip =
                TagChip::new(format!("{}-{}", self.id, tag.id), tag.name, tag.hue).max_w(sp(24.)); // LIST_CHIP_MAX, max-w-24
            if let Some(f) = self.on_tag.clone() {
                let id = tag.id.clone();
                chip = chip.on_click(move |window, cx| f(&id, window, cx));
            }
            row = row.child(chip);
        }
        if !rest.is_empty() {
            let names = SharedString::from(rest.join(", "));
            let noun = if rest.len() == 1 { "tag" } else { "tags" };
            let more = div()
                .id(ElementId::Name(format!("{}-more", self.id).into()))
                .test_support()
                .role(Role::Button)
                .aria_label(SharedString::from(format!(
                    "{} more {noun}: {names}",
                    rest.len()
                )))
                .tooltip(tooltip(names))
                .flex_none()
                .rounded(theme::px(cx, Token::RadiusSm))
                .text_color(theme::color(cx, Token::SubtleForeground));
            row = row.child(
                text::font(
                    more,
                    Family::Sans,
                    Token::TextXs,
                    Token::FontWeightRegular,
                    cx,
                )
                .line_height(sp(4.)) // text-xs's own line height, 1rem
                .child(format!("+{}", rest.len())),
            );
        }
        row.into_any_element()
    }
}
