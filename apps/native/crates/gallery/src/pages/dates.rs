//! Calendar and DateField (NF-20): the grid, every field variant, empty and set.

use moduo_ui::civil::{date, Date};
use moduo_ui::primitives::{
    device_today, Calendar, CalendarState, DateField, DateFieldState, DateFieldVariant, Eyebrow,
    Overlays, Toast,
};
use moduo_ui::rune::{col, El};

use crate::parts::{block, line, rail, stack};
use crate::Gallery;

pub struct State {
    /// Variant × (empty, today, a day next year), row by row.
    pub fields: Vec<DateFieldState>,
    pub cal: CalendarState,
    pub picked: Option<Date>,
}

impl Default for State {
    fn default() -> Self {
        let today = device_today();
        let values = [None, Some(today), Some(date(today.year() + 1, 3, 14))];
        Self {
            fields: DateFieldVariant::ALL
                .iter()
                .flat_map(|_| values.iter().map(|v| DateFieldState::new(*v)))
                .collect(),
            cal: CalendarState::default(),
            picked: Some(today),
        }
    }
}

pub fn view(s: &Gallery, overlays: &mut Overlays) -> El {
    let mut grid = stack();
    for (i, (variant, name)) in DateFieldVariant::ALL
        .iter()
        .zip(["Ghost", "Outline", "Property"])
        .enumerate()
    {
        let mut r = line().child(col().w(rail() / 2.0).child(Eyebrow::new(name).build()));
        for j in 0..3 {
            let at = i * 3 + j;
            r = r.child(
                DateField::new(
                    format!("g-df-{i}-{j}"),
                    &s.dates.fields[at],
                    move |s: &mut Gallery| &mut s.dates.fields[at],
                )
                .variant(*variant)
                .on_change(|s: &mut Gallery, d| {
                    let said = d.map_or("No date".to_string(), |d| d.to_string());
                    s.toasts.show(Toast::new(format!("Saved: {said}")));
                })
                .build(overlays),
            );
        }
        grid = grid.child(r);
    }
    let cal = Calendar::new("g-cal", s.dates.picked, &s.dates.cal, |s: &mut Gallery| {
        &mut s.dates.cal
    })
    .on_select(|s: &mut Gallery, d, _| {
        s.dates.picked = Some(d);
        s.toasts.show(Toast::new(format!("Picked {d}")));
    })
    .build();
    col()
        .child(block(
            "DateField (type \"tomorrow\", \"Dec 3\", \"2026-12-03\"; ↑ ↓ move a day; Esc puts it back)",
            grid,
        ))
        .child(block(
            "Calendar (week start from Time & region; arrows, PageUp/PageDown, Enter)",
            line().child(cal),
        ))
}
