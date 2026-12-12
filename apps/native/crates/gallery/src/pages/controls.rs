//! Buttons and toggles (NF-9): every variant and size, and live toggles.

use moduo_ui::primitives::{
    Button, ButtonSize, ButtonVariant, Checkbox, CompleteToggle, Overlays, RadioGroup, Switch,
    SwitchSize,
};
use moduo_ui::rune::{col, El};
use moduo_ui::IconName;

use crate::parts::{block, line};
use crate::Gallery;

/// The toggles' values.
pub struct State {
    pub checked: bool,
    pub on: bool,
    pub small_on: bool,
    pub done: bool,
    pub view: String,
    pub pressed: bool,
}

impl Default for State {
    fn default() -> Self {
        Self {
            checked: false,
            on: false,
            small_on: true,
            done: false,
            view: "list".into(),
            pressed: false,
        }
    }
}

pub fn view(s: &Gallery, _: &mut Overlays) -> El {
    let v = &s.controls;
    let mut variants = line();
    for variant in ButtonVariant::ALL {
        variants = variants.child(
            Button::new(format!("{variant:?}"))
                .key(format!("v-{variant:?}"))
                .variant(variant)
                .build(),
        );
    }
    let mut sizes = line();
    for size in [ButtonSize::Sm, ButtonSize::Md, ButtonSize::Lg] {
        sizes = sizes.child(
            Button::new(format!("{size:?}"))
                .key(format!("s-{size:?}"))
                .size(size)
                .variant(ButtonVariant::Secondary)
                .build(),
        );
    }
    sizes = sizes
        .child(
            Button::icon_only(IconName::Plus, "Add")
                .key("s-icon")
                .build(),
        )
        .child(
            Button::icon_only(IconName::Plus, "Add")
                .key("s-icon-sm")
                .size(ButtonSize::IconSm)
                .build(),
        );

    let states = line()
        .child(
            Button::new("With icon")
                .key("st-leading")
                .leading(IconName::Plus)
                .variant(ButtonVariant::Outline)
                .build(),
        )
        .child(
            Button::new("Trailing")
                .key("st-trailing")
                .trailing(IconName::ChevronDown)
                .variant(ButtonVariant::Outline)
                .build(),
        )
        .child(
            Button::new(if v.pressed { "Pressed" } else { "Not pressed" })
                .key("st-pressed")
                .variant(ButtonVariant::Ghost)
                .pressed(v.pressed)
                .on_press(|s: &mut Gallery| s.controls.pressed = !s.controls.pressed)
                .build(),
        )
        .child(
            Button::new("Saving")
                .key("st-loading")
                .loading(true)
                .build(),
        )
        .child(
            Button::new("Uploading")
                .key("st-loading-icon")
                .leading(IconName::Upload)
                .loading(true)
                .variant(ButtonVariant::Secondary)
                .build(),
        )
        .child(
            Button::new("Disabled")
                .key("st-disabled")
                .disabled(true)
                .build(),
        )
        .child(
            Button::new("Invalid")
                .key("st-invalid")
                .variant(ButtonVariant::Outline)
                .invalid(true)
                .build(),
        )
        .child(
            Button::new("Search")
                .key("st-kbd")
                .variant(ButtonVariant::Outline)
                .variant(ButtonVariant::Default)
                .key_hint("st-kbd-hint", "⏎")
                .build(),
        );

    let toggles = line()
        .child(
            Checkbox::new("cb", v.checked)
                .label("Checkbox")
                .on_change(|s: &mut Gallery, x| s.controls.checked = x)
                .build(),
        )
        .child(
            Checkbox::new("cb-disabled", true)
                .label("Disabled checkbox")
                .disabled(true)
                .build(),
        )
        .child(
            Checkbox::new("cb-invalid", false)
                .label("Invalid checkbox")
                .invalid(true)
                .build(),
        )
        .child(
            Switch::new("sw", v.on)
                .label("Switch")
                .on_change(|s: &mut Gallery, x| s.controls.on = x)
                .build(),
        )
        .child(
            Switch::new("sw-sm", v.small_on)
                .label("Small switch")
                .size(SwitchSize::Sm)
                .on_change(|s: &mut Gallery, x| s.controls.small_on = x)
                .build(),
        )
        .child(
            Switch::new("sw-disabled", true)
                .label("Disabled switch")
                .disabled(true)
                .build(),
        )
        .child(
            CompleteToggle::new("done", v.done)
                .on_toggle(|s: &mut Gallery| s.controls.done = !s.controls.done)
                .build(),
        )
        .child(CompleteToggle::new("done-on", true).build())
        .child(
            CompleteToggle::new("done-disabled", false)
                .disabled(true)
                .build(),
        );
    let radio = RadioGroup::new("view", v.view.clone())
        .option("list", "List")
        .option("board", "Board")
        .option("timeline", "Timeline")
        .on_change(|s: &mut Gallery, value| s.controls.view = value.to_string())
        .build();
    let radio_off = RadioGroup::new("view-off", "board")
        .option("list", "List")
        .option("board", "Board")
        .disabled(true)
        .build();

    col()
        .child(block("Variant", variants))
        .child(block("Size", sizes))
        .child(block("State", states))
        .child(block("Checkbox · Switch · Complete", toggles))
        .child(block(
            "Radio (and disabled)",
            line().child(radio).child(radio_off),
        ))
}
