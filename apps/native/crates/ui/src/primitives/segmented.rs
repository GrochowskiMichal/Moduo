//! The segmented control (`segmented-control.tsx`): a single choice, always one chosen. One Tab
//! stop; the arrows move the choice (wrapping on its own, handing over at its edge inside a
//! toolbar). The chosen segment is a neutral raised plate on the muted track, no accent. Size xs
//! is only for a switch inside a section header.

use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    div, prelude::*, App, ElementId, KeyDownEvent, MouseButton, Role, SharedString, Toggled, Window,
};
use moduo_tokens::Token;

use super::roving::{Roving, Step};
use crate::icon::{Icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{style, theme};

type OnChange = Rc<dyn Fn(&str, &mut Window, &mut App)>;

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
}

struct Segment {
    value: SharedString,
    label: SharedString,
    icon: Option<IconName>,
    disabled: bool,
}

#[derive(IntoElement)]
pub struct SegmentedControl {
    id: SharedString,
    value: SharedString,
    items: Vec<Segment>,
    size: SegmentedSize,
    icon_only: bool,
    full_width: bool,
    disabled: bool,
    roving: Option<Roving>,
    on_change: Option<OnChange>,
}

impl SegmentedControl {
    pub fn new(id: impl Into<SharedString>, value: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            value: value.into(),
            items: Vec::new(),
            size: SegmentedSize::default(),
            icon_only: false,
            full_width: false,
            disabled: false,
            roving: None,
            on_change: None,
        }
    }

    /// A text segment.
    pub fn item(mut self, value: impl Into<SharedString>, label: impl Into<SharedString>) -> Self {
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
        value: impl Into<SharedString>,
        icon: IconName,
        label: impl Into<SharedString>,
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
    pub fn roving(mut self, roving: &Roving) -> Self {
        self.roving = Some(roving.clone());
        self
    }

    pub fn on_change(mut self, f: impl Fn(&str, &mut Window, &mut App) + 'static) -> Self {
        self.on_change = Some(Rc::new(f));
        self
    }
}

impl RenderOnce for SegmentedControl {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let id = ElementId::Name(self.id.clone());
        let handle = window
            .use_keyed_state(id.clone(), cx, |_, cx| cx.focus_handle())
            .read(cx)
            .clone()
            .tab_index(0);
        let stop = !self.disabled && self.roving.as_ref().is_none_or(|r| r.join(&handle, cx));
        // Before `track_focus`: the element keeps a copy of the handle as it is then.
        let handle = handle.tab_stop(stop);
        let height = theme::px(
            cx,
            match self.size {
                SegmentedSize::Xs => Token::CtrlHXs,
                SegmentedSize::Sm => Token::CtrlHSm,
                SegmentedSize::Default => Token::CtrlH,
            },
        );
        let inset = sp(0.5);
        let radius = theme::px(cx, Token::RadiusMd);
        let change = self.on_change.clone().filter(|_| !self.disabled);
        let open: Vec<(usize, SharedString)> = self
            .items
            .iter()
            .enumerate()
            .filter(|(_, s)| !s.disabled)
            .map(|(i, s)| (i, s.value.clone()))
            .collect();
        let current = self.items.iter().position(|s| s.value == self.value);
        let wrap = self.roving.is_none();

        let mut root = div()
            .id(id)
            .test_support()
            .role(Role::RadioGroup)
            .aria_label(self.id.clone())
            .track_focus(&handle)
            .h(height)
            .p(inset)
            .gap(inset)
            .items_center()
            .rounded(radius)
            .bg(theme::color(cx, Token::Muted))
            .when(self.full_width, |el| el.flex().w_full())
            .when(!self.full_width, |el| el.flex().flex_none())
            .when(self.disabled, |el| el.opacity(0.5));
        if !self.disabled {
            root = crate::focus::ring(root.tab_index(0).tab_stop(stop), cx);
        }
        if let Some(change) = change.clone() {
            root = root.on_key_down(move |e: &KeyDownEvent, window, cx| {
                if e.keystroke.modifiers.modified() {
                    return;
                }
                let Some(step) = Step::from_key(&e.keystroke.key) else {
                    return;
                };
                let from = current
                    .and_then(|c| open.iter().position(|(i, _)| *i == c))
                    .unwrap_or(0);
                // Past the edge inside a toolbar: let the toolbar move on.
                let Some(to) = step.apply(from, open.len(), wrap) else {
                    return;
                };
                cx.stop_propagation();
                change(&open[to].1, window, cx);
            });
        }

        let item_radius = radius - inset;
        let pad = if self.size == SegmentedSize::Xs {
            sp(2.)
        } else {
            sp(2.5)
        };
        let type_size = if self.size == SegmentedSize::Xs {
            Token::TextSm
        } else {
            Token::TextBase
        };
        let raised = theme::color(cx, Token::ControlRaised);
        let raised_shadow = style::shadow(cx, Token::ShadowControlRaised);
        for seg in self.items {
            let chosen = seg.value == self.value;
            let item_id = ElementId::Name(format!("{}-{}", self.id, seg.value).into());
            let mut item = div()
                .id(item_id)
                .test_support()
                .role(Role::RadioButton)
                .aria_label(seg.label.clone())
                .aria_toggled(if chosen {
                    Toggled::True
                } else {
                    Toggled::False
                })
                .h_full()
                .flex()
                .items_center()
                .justify_center()
                .gap(sp(1.5))
                .rounded(item_radius)
                .text_color(theme::color(
                    cx,
                    if chosen {
                        Token::Foreground
                    } else {
                        Token::MutedForeground
                    },
                ))
                .when(chosen, |el| el.bg(raised).shadow(raised_shadow.clone()))
                .when(self.full_width, |el| el.flex_1())
                .when(self.icon_only, |el| el.w(height - inset * 2.))
                .when(!self.icon_only, |el| el.px(pad))
                .when(seg.disabled, |el| el.opacity(0.5))
                .children(seg.icon.map(|i| Icon::new(i).size(IconSize::Sm)))
                // Exact advance widths (`text::Label`), so a row of segments adds up as Chromium's does.
                .when(!self.icon_only, |el| {
                    el.child(text::Label::new(seg.label.clone()))
                });
            if self.icon_only {
                item = item
                    .tooltip(super::tooltip::tooltip(seg.label.clone()))
                    .tooltip_show_delay(super::tooltip::TOOLTIP_DELAY);
            }
            if !(seg.disabled || self.disabled) {
                let fg = theme::color(cx, Token::Foreground);
                item = item.hover(move |s| s.text_color(fg));
                if let Some(change) = change.clone() {
                    let focus = handle.clone();
                    let value = seg.value.clone();
                    item = item
                        .on_mouse_down(MouseButton::Left, move |_, window, cx| {
                            focus.focus(window, cx)
                        })
                        .on_click(move |_, window, cx| {
                            cx.stop_propagation();
                            change(&value, window, cx);
                        });
                }
            }
            root = root.child(text::font(
                item,
                Family::Sans,
                type_size,
                Token::FontWeightMedium,
                cx,
            ));
        }
        root
    }
}
