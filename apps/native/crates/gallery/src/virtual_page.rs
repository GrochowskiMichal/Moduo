//! VirtualStack (NF-23): 10,000 rows in 40 groups, sticky headers, scroll-to, a frame-time readout.

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::time::Instant;

use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString, Window};
use moduo_ui::primitives::{Button, ButtonVariant, Eyebrow, GroupHeader, Row, VirtualStack};
use moduo_ui::theme;

use crate::Page;

const COUNT: usize = 10_000;
const GROUP: usize = 250;

#[derive(Default)]
pub struct VirtualPage {
    seq: Rc<Cell<u64>>,
    target: Rc<RefCell<Option<(SharedString, u64)>>>,
    last_frame: Rc<Cell<f32>>,
}

fn key(i: usize) -> SharedString {
    if i.is_multiple_of(GROUP) {
        format!("g-vh-{}", i / GROUP).into()
    } else {
        format!("g-vr-{i}").into()
    }
}

impl Page for VirtualPage {
    fn name(&self) -> &'static str {
        "Virtual"
    }

    fn render(&self, _: &mut Window, cx: &mut App) -> AnyElement {
        let started = Instant::now();
        let (seq, target) = (self.seq.clone(), self.target.clone());
        let headers: Vec<usize> = (0..COUNT).step_by(GROUP).collect();
        let list = VirtualStack::new("g-vs", COUNT, |i, place, _, _| {
            if i.is_multiple_of(GROUP) {
                let id = if place.sticky {
                    format!("{}-sticky", key(i))
                } else {
                    key(i).to_string()
                };
                GroupHeader::new(id, format!("Group {}", i / GROUP + 1))
                    .count(format!("{}", GROUP - 1))
                    .into_any_element()
            } else {
                Row::new(key(i))
                    .title(format!("Task {i}"))
                    .column(div().child(format!("#{i}")))
                    .into_any_element()
            }
        })
        .key(key)
        .estimate(|i| {
            if i.is_multiple_of(GROUP) {
                moduo_ui::space::sp(7.)
            } else {
                moduo_ui::space::sp(8.5)
            }
        })
        .sticky(headers)
        .scroll_to(self.target.borrow().clone());
        let took = self.last_frame.get();
        self.last_frame.set(started.elapsed().as_secs_f32() * 1000.);
        div()
            .flex()
            .flex_col()
            .gap(theme::px(cx, Token::PanelGap))
            .child(Eyebrow::new("10,000 rows in 40 groups: only the visible ones are built; the group header sticks"))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(theme::px(cx, Token::PanelGap))
                    .child(Button::new("g-vs-jump", "Jump to task 7,777").variant(ButtonVariant::Outline).on_click(move |window, _| {
                        seq.set(seq.get() + 1);
                        *target.borrow_mut() = Some((key(7777), seq.get()));
                        window.refresh();
                    }))
                    .child(div().text_color(theme::color(cx, Token::MutedForeground)).child(format!("last build {took:.2} ms"))),
            )
            .child(div().w(theme::px(cx, Token::WidthRail) * 2.).h(theme::px(cx, Token::WidthRail) * 2.).child(list))
            .into_any_element()
    }
}
