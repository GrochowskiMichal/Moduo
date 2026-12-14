//! The segmented control (`segmented-control.tsx`): a single choice, always one chosen. One Tab
//! stop; the arrows move the choice (wrapping on its own, handing over at its edge inside a
//! toolbar). The chosen segment is a neutral raised plate on the muted track, no accent. Size xs
//! is only for a switch inside a section header.
//!
//! The control itself takes focus and answers its arrows (`on_key`); its segments are presses,
//! not Tab stops. Inside a toolbar it joins the toolbar's [`Roving`] row and lets an arrow past
//! its edge go on to the row.

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{El, KeyEvent};

use super::roving::{Roving, Step};
use crate::icon::{icon_in, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{focus, style, theme};

type PressAttach = Rc<dyn Fn(El, String) -> El>;
type KeysAttach = Box<dyn FnOnce(El, Vec<String>, Option<usize>, bool) -> El>;
type Attach = Box<dyn FnOnce(El) -> El>;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum SegmentedSize {
    /// The quiet switch inside a section header: the chip rung and the header's type.
    Xs,
    Sm,
    #[default]
    Default,
}

impl SegmentedSize {
    pub const ALL: [SegmentedSize; 3] = [Self::Xs, Self::Sm, Self::Default];

    /// The control's height token.
    pub fn height(self) -> Token {
        match self {
            SegmentedSize::Xs => Token::CtrlHXs,
            SegmentedSize::Sm => Token::CtrlHSm,
            SegmentedSize::Default => Token::CtrlH,
        }
    }
}

struct Segment {
    value: String,
    label: String,
    icon: Option<IconName>,
    disabled: bool,
}

/// A segmented control (`SegmentedControl`). Controlled: the caller owns the value.
pub struct SegmentedControl {
    key: String,
    value: String,
    items: Vec<Segment>,
    size: SegmentedSize,
    icon_only: bool,
    full_width: bool,
    disabled: bool,
    roving: Option<Attach>,
    on_press: Option<PressAttach>,
    on_keys: Option<KeysAttach>,
}

impl SegmentedControl {
    /// Segments are keyed `<key>-<value>`.
    pub fn new(key: impl Into<String>, value: impl Into<String>) -> Self {
        Self {
            key: key.into(),
            value: value.into(),
            items: Vec::new(),
            size: SegmentedSize::default(),
            icon_only: false,
            full_width: false,
            disabled: false,
            roving: None,
            on_press: None,
            on_keys: None,
        }
    }

    /// A text segment.
    pub fn item(mut self, value: impl Into<String>, label: impl Into<String>) -> Self {
        self.items.push(Segment {
            value: value.into(),
            label: label.into(),
            icon: None,
            disabled: false,
        });
        self
    }

    /// A segment with an icon; `label` is its name, shown unless the control is icon-only (then
    /// it is the tooltip).
    pub fn icon_item(
        mut self,
        value: impl Into<String>,
        icon: IconName,
        label: impl Into<String>,
    ) -> Self {
        self.items.push(Segment {
            value: value.into(),
            label: label.into(),
            icon: Some(icon),
            disabled: false,
        });
        self
    }

    /// Locks the segment added last.
    pub fn item_disabled(mut self, disabled: bool) -> Self {
        if let Some(last) = self.items.last_mut() {
            last.disabled = disabled;
        }
        self
    }

    pub fn size(mut self, size: SegmentedSize) -> Self {
        self.size = size;
        self
    }

    /// Icons only; each segment's label becomes its tooltip and accessible name.
    pub fn icon_only(mut self, icon_only: bool) -> Self {
        self.icon_only = icon_only;
        self
    }

    /// Equal segments across the container (rail toggles).
    pub fn full_width(mut self, full_width: bool) -> Self {
        self.full_width = full_width;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// A control in a toolbar's roving row: one stop, and its edge hands the arrows on.
    pub fn roving<S: 'static>(mut self, roving: &Roving<S>) -> Self {
        let roving = roving.clone();
        let key = self.key.clone();
        self.roving = Some(Box::new(move |el: El| roving.item(&key, el)));
        self
    }

    /// Called with the chosen value.
    pub fn on_change<S: 'static>(mut self, f: impl Fn(&mut S, &str) + 'static) -> Self {
        let f = Rc::new(f);
        let press = f.clone();
        self.on_press = Some(Rc::new(move |el: El, value: String| {
            let f = press.clone();
            el.on_press(move |s: &mut S| f(s, &value))
        }));
        self.on_keys = Some(Box::new(move |el: El, open, current, wrap| {
            el.on_key(move |s: &mut S, ev: &KeyEvent, _| {
                if ev.mods != Default::default() {
                    return false;
                }
                let Some(step) = Step::from_key(&ev.key) else {
                    return false;
                };
                let from = current.unwrap_or(0);
                // Past the edge inside a toolbar: let the toolbar move on.
                let Some(to) = step.apply(from, open.len(), wrap) else {
                    return false;
                };
                f(s, &open[to]);
                true
            })
        }));
        self
    }

    pub fn build(self) -> El {
        let height = theme::px(self.size.height());
        let inset = sp(0.5);
        let radius = theme::px(Token::RadiusMd);
        let open: Vec<String> = self
            .items
            .iter()
            .filter(|s| !s.disabled)
            .map(|s| s.value.clone())
            .collect();
        let current = open.iter().position(|v| *v == self.value);
        let wrap = self.roving.is_none();

        let mut root = rune::row()
            .key(self.key.clone())
            .role("radiogroup")
            .label(self.key.clone())
            .h(height)
            .padding(inset)
            .gap(inset)
            .items_center()
            .radius(radius)
            .fill(theme::c(Token::Muted));
        root = if self.full_width { root.w_full() } else { root };

        let item_radius = radius - inset;
        let pad = if self.size == SegmentedSize::Xs {
            sp(2.0)
        } else {
            sp(2.5)
        };
        let type_size = if self.size == SegmentedSize::Xs {
            Token::TextSm
        } else {
            Token::TextBase
        };
        let face = text::font(Family::Sans, type_size, Token::FontWeightMedium);
        let fg = theme::c(Token::Foreground);
        for seg in self.items {
            let chosen = seg.value == self.value;
            let ink = if chosen {
                Token::Foreground
            } else {
                Token::MutedForeground
            };
            let live = !(seg.disabled || self.disabled);
            let mut item = rune::row()
                .key(format!("{}-{}", self.key, seg.value))
                .role("radio")
                .label(seg.label.clone())
                .checked(chosen)
                .h_full()
                .items_center()
                .justify_center()
                .gap(sp(1.5))
                .radius(item_radius);
            if chosen {
                item = style::with_shadow(
                    item.fill(theme::c(Token::ControlRaised)),
                    Token::ShadowControlRaised,
                );
            }
            item = if self.full_width {
                item.grow(1.0)
            } else {
                item
            };
            item = if self.icon_only {
                item.w(height - inset * 2.0).help(seg.label.clone())
            } else {
                item.px(pad)
            };
            if let Some(i) = seg.icon {
                let mut glyph = icon_in(i, IconSize::Sm, ink);
                if live {
                    glyph = glyph.group_color(fg);
                }
                item = item.child(glyph);
            }
            if !self.icon_only {
                let mut words = rune::text(seg.label.clone())
                    .font(face)
                    .color(theme::c(ink));
                if live {
                    words = words.group_color(fg);
                }
                item = item.child(words);
            }
            if seg.disabled {
                item = item.opacity(0.5);
            }
            if live {
                item = item.hover_group();
                if let Some(attach) = &self.on_press {
                    item = attach(item, seg.value.clone());
                }
            }
            root = root.child(item);
        }

        if self.disabled {
            return root.opacity(0.5).disabled(true);
        }
        root = focus::ring(root.focusable(true));
        if let Some(attach) = self.on_keys {
            root = attach(root, open, current, wrap);
        }
        match self.roving {
            Some(attach) => attach(root),
            None => root,
        }
    }
}
