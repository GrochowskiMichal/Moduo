//! Resizable panels and pane scroll (NF-22).

use std::cell::Cell;
use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Window};
use moduo_ui::primitives::{
    toast, Button, ButtonVariant, Eyebrow, PaneScroll, Panel, PanelGroup, Toast,
};
use moduo_ui::theme;

use crate::Page;

#[derive(Default)]
pub struct PanelsPage {
    hide_right: Rc<Cell<bool>>,
}

fn pane(id: &'static str, rows: usize, cx: &App) -> impl IntoElement {
    div()
        .size_full()
        .rounded(theme::px(cx, Token::RadiusLg))
        .border_1()
        .border_color(theme::color(cx, Token::Hairline))
        .p(theme::px(cx, Token::PanelPad))
        .child(
            PaneScroll::new(id).child(div().flex().flex_col().children((0..rows).map(|i| {
                div()
                    .h(theme::px(cx, Token::RowH))
                    .child(format!("Row {i}"))
            }))),
        )
}

impl Page for PanelsPage {
    fn name(&self) -> &'static str {
        "Panels"
    }

    fn render(&self, _: &mut Window, cx: &mut App) -> AnyElement {
        let gap = theme::px(cx, Token::PanelGap);
        let flag = self.hide_right.clone();
        div()
            .flex()
            .flex_col()
            .gap(gap)
            .child(Eyebrow::new("Three panels: left ≥ 240, right ≥ 280; drag a gap (16 px grab); sizes toast on release"))
            .child(Button::new("g-pn-toggle", if self.hide_right.get() { "Show the right panel" } else { "Hide the right panel" }).variant(ButtonVariant::Outline).on_click(move |window, _| {
                flag.set(!flag.get());
                window.refresh();
            }))
            .child(
                div().h(theme::px(cx, Token::WidthRail) * 2.).w_full().flex().child(
                    PanelGroup::new("g-pn")
                        .panel(Panel::new("g-pn-left").size(theme::px(cx, Token::WidthRail)).min(theme::px(cx, Token::WidthRail)).child(pane("g-ps-left", 40, cx)))
                        .panel(Panel::new("g-pn-mid").min(theme::px(cx, Token::WidthRail)).child(pane("g-ps-mid", 3, cx)))
                        .panel(Panel::new("g-pn-right").size(theme::px(cx, Token::WidthRail) * 1.25).min(theme::px(cx, Token::WidthRail) * 1.1).visible(!self.hide_right.get()).child(pane("g-ps-right", 12, cx)))
                        .on_resize(|sizes, _, cx| {
                            let text: Vec<String> = sizes.iter().map(|s| format!("{}", f32::from(*s).round())).collect();
                            toast(cx, Toast::new(format!("Sizes: {}", text.join(" · "))));
                        }),
                ),
            )
            .into_any_element()
    }
}
