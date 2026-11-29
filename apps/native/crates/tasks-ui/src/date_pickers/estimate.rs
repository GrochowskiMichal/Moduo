//! The estimate's presets (`EstimateEditor`): 15m · 30m · 1h · 2h · 4h, or none.

use moduo_contracts::model::Task;
use moduo_tasks_core::change::TaskChange;
use moduo_ui::primitives::{MenuItem, MenuModel};

use super::item;
use crate::edit::OnEdit;
use crate::words::Clock;

const PRESETS: [(i64, &str); 5] = [
    (15, "15m"),
    (30, "30m"),
    (60, "1h"),
    (120, "2h"),
    (240, "4h"),
];

pub fn estimate_menu(t: &Task, _clock: &Clock, on: &OnEdit) -> MenuModel {
    let mut items: Vec<MenuItem> = PRESETS
        .iter()
        .map(|(m, label)| {
            item(
                format!("estimate-{m}"),
                label,
                on,
                &t.id,
                TaskChange {
                    estimate_minutes: Some(Some(*m)),
                    ..TaskChange::default()
                },
            )
        })
        .collect();
    if moduo_tasks_core::estimate_of(t).is_some() {
        items.push(MenuItem::separator());
        items.push(item(
            "estimate-none".into(),
            "No estimate",
            on,
            &t.id,
            TaskChange {
                estimate_minutes: Some(None),
                ..TaskChange::default()
            },
        ));
    }
    MenuModel::new(items)
}
