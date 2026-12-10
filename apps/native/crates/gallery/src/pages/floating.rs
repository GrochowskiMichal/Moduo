//! Floating (NF-11): tooltips after the hover delay, icon buttons, and popovers on each side,
//! each with a nested popover inside.

use moduo_ui::primitives::{
    Align, Button, ButtonSize, ButtonVariant, IconButton, IconButtonSize, Overlays, Popover, Side,
};
use moduo_ui::rune::{col, El};
use moduo_ui::{theme, IconName, Token};

use crate::parts::{block, body, line};
use crate::Gallery;

/// Which popovers are open: the outer one and the one nested in it, per demo.
#[derive(Default)]
pub struct State {
    pub open: [bool; 3],
    pub inner: [bool; 3],
}

const POPS: [(&str, &str, Side, Align); 3] = [
    ("pop-bs", "Bottom start", Side::Bottom, Align::Start),
    ("pop-bc", "Bottom center", Side::Bottom, Align::Center),
    ("pop-te", "Top end", Side::Top, Align::End),
];

/// The first popover and the one inside it, open.
pub fn scene_open(s: &mut Gallery) {
    s.show("floating");
    s.floating.open[0] = true;
}

fn popover(s: &Gallery, i: usize, overlays: &mut Overlays) -> El {
    let (id, label, side, align) = POPS[i];
    let mut nested = Overlays::default();
    let inner = Popover::new(
        format!("{id}-inner"),
        Button::new("Nested")
            .key(format!("{id}-inner-trigger"))
            .variant(ButtonVariant::Ghost)
            .build(),
    )
    .open(s.floating.inner[i])
    .on_open_change(move |s: &mut Gallery, open| s.floating.inner[i] = open)
    .padding(theme::px(Token::PanelPad))
    .content(body("Inner popover"))
    .build(&mut nested);
    let content = col().child(body(format!("{label} popover"))).child(inner);
    Popover::new(
        id,
        Button::new(label)
            .key(format!("{id}-trigger"))
            .variant(ButtonVariant::Outline)
            .build(),
    )
    .side(side)
    .align(align)
    .open(s.floating.open[i])
    .on_open_change(move |s: &mut Gallery, open| s.floating.open[i] = open)
    .padding(theme::px(Token::PanelPad))
    .content(content)
    .nested(nested)
    .build(overlays)
}

pub fn view(s: &Gallery, overlays: &mut Overlays) -> El {
    let tips = line()
        .child(
            Button::new("Save")
                .key("tip-save")
                .tooltip("Save the task")
                .build(),
        )
        .child(
            Button::new("Search")
                .key("tip-hint")
                .variant(ButtonVariant::Outline)
                .tooltip("Search")
                .hint("⌘K")
                .build(),
        );
    let icons = line()
        .child(
            IconButton::new(IconName::Plus, "Add a task")
                .key("ib-add")
                .build(),
        )
        .child(
            IconButton::new(IconName::Plus, "Add a task")
                .key("ib-add-sm")
                .size(IconButtonSize::Sm)
                .build(),
        )
        .child(
            IconButton::new(IconName::Plus, "Pressed")
                .key("ib-pressed")
                .pressed(true)
                .build(),
        )
        .child(
            IconButton::new(IconName::Plus, "Disabled")
                .key("ib-off")
                .disabled(true)
                .build(),
        )
        .child(
            IconButton::new(IconName::Search, "Search")
                .key("ib-hint")
                .hint("⌘K")
                .quiet(true)
                .build(),
        )
        .child(
            IconButton::new(IconName::Trash2, "Delete")
                .key("ib-destructive")
                .variant(ButtonVariant::Destructive)
                .build(),
        )
        .child(
            Button::new("Accept")
                .key("ib-kbd")
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .quiet(true)
                .kbd("1")
                .build(),
        );
    let mut pops = line();
    for i in 0..POPS.len() {
        pops = pops.child(popover(s, i, overlays));
    }
    col()
        .child(block("Tooltip (150ms)", tips))
        .child(block(
            "IconButton (label is the tooltip and the name)",
            icons,
        ))
        .child(block(
            "Popover (Esc or a press outside closes; a nested one closes first)",
            pops,
        ))
}
