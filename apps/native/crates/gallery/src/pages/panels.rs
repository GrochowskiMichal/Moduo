//! Resizable panels and pane scroll (NF-22).

use moduo_ui::primitives::{
    Button, ButtonVariant, Overlays, PaneScroll, Panel, PanelGroup, PanelGroupState, Toast,
};
use moduo_ui::rune::{col, El};
use moduo_ui::{theme, Token};

use crate::parts::{body, line, muted, rail, stack};
use crate::Gallery;

#[derive(Default)]
pub struct State {
    pub group: PanelGroupState,
    pub hide_right: bool,
}

fn pane(id: &str, rows: usize) -> El {
    col()
        .w_full()
        .h_full()
        .min_h(0.0)
        .radius(theme::px(Token::RadiusLg))
        .border(1.0, theme::c(Token::Hairline))
        .padding(theme::px(Token::PanelPad))
        .child(
            PaneScroll::new(id)
                .children((0..rows).map(|i| {
                    col()
                        .h(theme::px(Token::RowH))
                        .child(body(format!("Row {i}")))
                }))
                .build(),
        )
}

pub fn view(s: &Gallery, _: &mut Overlays) -> El {
    let hide = s.panels.hide_right;
    let group = PanelGroup::new("g-pn", &s.panels.group, |s: &mut Gallery| {
        &mut s.panels.group
    })
    .panel(
        Panel::new("g-pn-left")
            .size(rail())
            .min(rail())
            .child(pane("g-ps-left", 40)),
    )
    .panel(
        Panel::new("g-pn-mid")
            .min(rail() / 2.0)
            .child(pane("g-ps-mid", 3)),
    )
    .panel(
        Panel::new("g-pn-right")
            .size(rail())
            .min(rail() * 0.9)
            .visible(!hide)
            .child(pane("g-ps-right", 12)),
    )
    .on_resize(|s: &mut Gallery, sizes: &[f32]| {
        let text: Vec<String> = sizes.iter().map(|w| format!("{}", w.round())).collect();
        s.toasts
            .show(Toast::new(format!("Sizes: {}", text.join(" · "))));
    })
    .build();
    stack()
        .child(muted(
            "Three panels: left and right have minimums; drag a gap (16 px grab); sizes toast on release",
        ))
        .child(line().child(
            Button::new(if hide {
                "Show the right panel"
            } else {
                "Hide the right panel"
            })
            .key("g-pn-toggle")
            .variant(ButtonVariant::Outline)
            .on_press(|s: &mut Gallery| s.panels.hide_right = !s.panels.hide_right)
            .build(),
        ))
        .child(col().w_full().h(rail() * 2.0).min_h(0.0).child(group))
}
