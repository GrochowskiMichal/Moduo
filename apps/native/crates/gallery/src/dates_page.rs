//! Calendar and DateField (NF-20): the grid, every field variant, empty and set.

use std::cell::RefCell;

use moduo_tokens::Token;
use moduo_ui::civil::date;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Entity, SharedString, Window};
use moduo_ui::primitives::{
    device_today, toast, Calendar, DateField, DateFieldVariant, Eyebrow, Toast,
};
use moduo_ui::theme;

use crate::Page;

#[derive(Default)]
pub struct DatesPage {
    fields: RefCell<Vec<Entity<DateField>>>,
}

impl Page for DatesPage {
    fn name(&self) -> &'static str {
        "Dates"
    }

    fn render(&self, window: &mut Window, cx: &mut App) -> AnyElement {
        let gap = theme::px(cx, Token::PanelGap);
        if self.fields.borrow().is_empty() {
            let today = device_today();
            let mut fields = Vec::new();
            for (i, variant) in DateFieldVariant::ALL.iter().enumerate() {
                for (j, value) in [None, Some(today), Some(date(today.year() + 1, 3, 14))]
                    .iter()
                    .enumerate()
                {
                    let id: SharedString = format!("g-df-{i}-{j}").into();
                    fields.push(cx.new(|cx| {
                        DateField::new(id, window, cx)
                            .variant(*variant)
                            .value(*value)
                    }));
                }
            }
            *self.fields.borrow_mut() = fields;
        }
        let fields = self.fields.borrow().clone();
        let mut grid = div().flex().flex_col().gap(gap);
        for (i, name) in ["Ghost", "Outline", "Property"].iter().enumerate() {
            let mut row = div().flex().items_center().gap(gap).child(
                div()
                    .w(theme::px(cx, Token::WidthRail) / 2.)
                    .child(Eyebrow::new(*name)),
            );
            for f in &fields[i * 3..i * 3 + 3] {
                row = row.child(f.clone());
            }
            grid = grid.child(row);
        }
        div()
            .flex()
            .flex_col()
            .gap(gap)
            .child(Eyebrow::new("DateField (type \"tomorrow\", \"Dec 3\", \"2026-12-03\"; ↑ ↓ move a day; Esc puts it back)"))
            .child(grid)
            .child(Eyebrow::new("Calendar (week start from Time & region; arrows, PageUp/PageDown, Enter)"))
            .child(div().child(Calendar::new("g-cal", Some(device_today())).on_select(|d, _, cx| {
                toast(cx, Toast::new(format!("Picked {d}")));
            })))
            .into_any_element()
    }
}
