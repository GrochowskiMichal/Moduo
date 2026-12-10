//! VirtualStack (NF-23): 10,000 rows in 40 groups, sticky headers, scroll-to, a build-time
//! readout.

use std::borrow::Cow;
use std::cell::Cell;
use std::time::Instant;

use moduo_ui::primitives::{
    row_detail, Button, ButtonVariant, GroupHeader, Overlays, Row, VirtualStack,
};
use moduo_ui::rune::{col, El};
use moduo_ui::{sp, theme, Token};

use crate::parts::{line, muted, rail, stack};
use crate::Gallery;

pub const COUNT: usize = 10_000;
const GROUP: usize = 250;

#[derive(Default)]
pub struct State {
    /// The row the stack scrolls to when it changes.
    pub reveal: Option<String>,
}

thread_local! {
    /// How long the last view pass took to build the page, for the readout.
    static LAST_BUILD: Cell<f32> = const { Cell::new(0.0) };
}

pub fn key(i: usize) -> String {
    if i.is_multiple_of(GROUP) {
        format!("g-vh-{}", i / GROUP)
    } else {
        format!("g-vr-{i}")
    }
}

fn item(i: usize) -> El {
    if i.is_multiple_of(GROUP) {
        GroupHeader::<Gallery>::new(key(i), format!("Group {}", i / GROUP + 1))
            .count(format!("{}", GROUP - 1))
            .build()
    } else {
        Row::<Gallery>::new(key(i))
            .title(format!("Task {i}"))
            .column(row_detail(format!("#{i}")))
            .build()
    }
}

pub fn view(s: &Gallery, _: &mut Overlays) -> El {
    let started = Instant::now();
    let headers: Vec<usize> = (0..COUNT).step_by(GROUP).collect();
    let list = VirtualStack::new(
        "g-vs",
        COUNT,
        sp(8.5),
        |_: &Gallery, i| Cow::Owned(key(i)),
        |_: &Gallery, i| item(i),
    )
    .sticky(headers)
    .reveal(s.virt.reveal.clone())
    .build();
    let took = LAST_BUILD.with(|c| c.replace(started.elapsed().as_secs_f32() * 1000.0));
    stack()
        .child(muted(
            "10,000 rows in 40 groups: only the visible ones are built; the group header sticks",
        ))
        .child(
            line()
                .child(
                    Button::new("Jump to task 7,777")
                        .key("g-vs-jump")
                        .variant(ButtonVariant::Outline)
                        .on_press(|s: &mut Gallery| s.virt.reveal = Some(key(7777)))
                        .build(),
                )
                .child(
                    Button::new("Back to the top")
                        .key("g-vs-top")
                        .variant(ButtonVariant::Ghost)
                        .on_press(|s: &mut Gallery| s.virt.reveal = Some(key(1)))
                        .build(),
                )
                .child(muted(format!("last build {took:.2} ms"))),
        )
        .child(
            col()
                .w(rail() * 2.0)
                .h(rail() * 2.0)
                .min_h(0.0)
                .radius(theme::px(Token::RadiusMd))
                .border(1.0, theme::c(Token::Hairline))
                .child(list),
        )
}
