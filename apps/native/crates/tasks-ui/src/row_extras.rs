//! What a row carries beyond its facts while it is the cursor's: a picker a key opened (⇧S, b, s,
//! d) and a late row's Move (`LateFixes`). Apart from the List host to keep it under 32 KB.

use std::cell::Cell;
use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_tasks_store::store::Snapshot;
use moduo_ui::gpui::{div, prelude::*, SharedString};
use moduo_ui::primitives::{DropdownMenu, MenuModel, Row};

use crate::edit::OnEdit;
use crate::list::Picker;
use crate::words::Clock;

/// The row with the picker a key opened on it.
#[allow(clippy::too_many_arguments)]
pub(crate) fn with_picker(
    row: Row,
    id: &str,
    kind: Picker,
    task: Option<Task>,
    snap: Arc<Snapshot>,
    clock: Clock,
    on: Option<OnEdit>,
    request: Rc<Cell<bool>>,
) -> Row {
    let menu = DropdownMenu::new(format!("task-{id}-picker"), div(), move |_, _| {
        match (&task, on.clone()) {
            (Some(t), Some(on)) => match kind {
                Picker::Status => crate::pickers::status_menu(t, &snap, &on),
                Picker::Project => crate::pickers::project_menu(t, &snap, &on),
                Picker::Schedule => crate::date_pickers::schedule_menu(t, &clock, &on),
                Picker::Due => crate::date_pickers::due_menu(t, &clock, &on),
            },
            _ => MenuModel::new(Vec::new()),
        }
    })
    .toggle_on(request);
    row.column(menu)
}

/// The row with its Move fix (Today · Tomorrow).
pub(crate) fn with_move(row: Row, id: &str, task: Task, clock: Clock, on: Option<OnEdit>) -> Row {
    row.column(DropdownMenu::new(
        format!("task-{id}-move-menu"),
        moduo_ui::findable(
            div()
                .id(SharedString::from(format!("task-{id}-move")))
                .aria_label(SharedString::from("Move")),
        )
        .child("Move"),
        move |_, _| match on.clone() {
            Some(on) => crate::date_pickers::move_menu(&task, &clock, &on),
            None => MenuModel::new(Vec::new()),
        },
    ))
}
