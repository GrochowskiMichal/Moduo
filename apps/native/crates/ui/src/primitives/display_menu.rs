//! The display menu (`display-menu.tsx`): "Display" opens a panel of view controls (rows of a label
//! and a control: a segmented control, a select, toggles). In a narrow toolbar the trigger drops its
//! word and stays an icon, named and with its tooltip. GPUI has no container queries: the trigger
//! measures its container and picks the compact form from the width it had last frame.

use std::rc::Rc;

use gpui_kit::{
    canvas, div, prelude::*, AnyElement, App, ElementId, IntoElement, Pixels, SharedString, Window,
};
use moduo_tokens::Token;

use super::popover::{Align, Popover};
use super::{Button, ButtonSize, ButtonVariant};
use crate::icon::IconName;
use crate::space::sp;
use crate::text::{self, Family};
use crate::theme;

type Content = Rc<dyn Fn(&mut Window, &mut App) -> AnyElement>;

/// Below this container width the trigger is an icon (`@max-xl`, 36rem).
pub fn display_compact_below() -> Pixels {
    sp(144.)
}

#[derive(IntoElement)]
pub struct DisplayMenu {
    id: SharedString,
    content: Option<Content>,
}

impl DisplayMenu {
    pub fn new(id: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            content: None,
        }
    }

    /// The panel: `DisplayRow`s and separators.
    pub fn content(mut self, f: impl Fn(&mut Window, &mut App) -> AnyElement + 'static) -> Self {
        self.content = Some(Rc::new(f));
        self
    }
}

impl RenderOnce for DisplayMenu {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let width = window.use_keyed_state(
            ElementId::Name(format!("{}-width", self.id).into()),
            cx,
            |_, _| None::<Pixels>,
        );
        let compact = width.read(cx).is_some_and(|w| w < display_compact_below());
        let trigger = if compact {
            Button::icon(
                ElementId::Name(self.id.clone()),
                IconName::SlidersHorizontal,
                "Display",
            )
            .size(ButtonSize::IconSm)
        } else {
            Button::new(ElementId::Name(self.id.clone()), "Display")
                .leading(IconName::SlidersHorizontal)
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
        };
        let content = self.content.clone();
        let popover = Popover::new(
            ElementId::Name(format!("{}-popover", self.id).into()),
            trigger,
        )
        .align(Align::End)
        .content(move |w, cx| {
            div()
                .w(sp(80.))
                .flex()
                .flex_col()
                .p(sp(0.5))
                .children(content.as_ref().map(|c| c(w, cx)))
                .into_any_element()
        });
        let measure = width.clone();
        div().w_full().relative().flex().child(popover).child(
            canvas(
                move |bounds, window, cx| {
                    let w = Some(bounds.size.width);
                    if *measure.read(cx) != w {
                        measure.update(cx, |m, _| *m = w);
                        window.refresh();
                    }
                },
                |_, _, _, _| {},
            )
            .absolute()
            .inset_0()
            .size_full(),
        )
    }
}

/// One row of the panel: the label left, the control right.
#[derive(IntoElement)]
pub struct DisplayRow {
    label: SharedString,
    control: AnyElement,
}

impl DisplayRow {
    pub fn new(label: impl Into<SharedString>, control: impl IntoElement) -> Self {
        Self {
            label: label.into(),
            control: control.into_any_element(),
        }
    }
}

impl RenderOnce for DisplayRow {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        text::font(
            div()
                .min_h(theme::px(cx, Token::CtrlH))
                .flex()
                .items_center()
                .justify_between()
                .gap(sp(3.))
                .px(sp(2.))
                .text_color(theme::color(cx, Token::MutedForeground)),
            Family::Display,
            Token::TextSm,
            Token::FontWeightRegular,
            cx,
        )
        .child(text::Label::new(self.label))
        .child(self.control)
    }
}
