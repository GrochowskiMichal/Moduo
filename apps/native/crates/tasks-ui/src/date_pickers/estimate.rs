//! The estimate's presets (`EstimateEditor`): 15m · 30m · 1h · 2h · 4h, or none.

use crate::choices::{Choice, Choices};
use moduo_contracts::model::Task;
use moduo_tasks_core::change::TaskChange;

use super::item;
use crate::words::Clock;

const PRESETS: [(i64, &str); 5] = [
    (15, "15m"),
    (30, "30m"),
    (60, "1h"),
    (120, "2h"),
    (240, "4h"),
];

pub fn estimate_menu(t: &Task, _clock: &Clock) -> Choices {
    let mut items: Vec<Choice> = PRESETS
        .iter()
        .map(|(m, label)| {
            item(
                format!("estimate-{m}"),
                label,
                &t.id,
                TaskChange {
                    estimate_minutes: Some(Some(*m)),
                    ..TaskChange::default()
                },
            )
        })
        .collect();
    if moduo_tasks_core::estimate_of(t).is_some() {
        items.push(Choice::separator());
        items.push(item(
            "estimate-none".into(),
            "No estimate",
            &t.id,
            TaskChange {
                estimate_minutes: Some(None),
                ..TaskChange::default()
            },
        ));
    }
    Choices::new(items)
}
