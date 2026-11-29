//! The row's menu and the row while its title is edited (NT-17), apart from the List host.

use moduo_contracts::model::Task;
use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, App, Entity, SharedString, WeakEntity};
use moduo_ui::primitives::{MenuItem, MenuModel, TextField};
use moduo_ui::theme;

use crate::facts::RowFacts;
use crate::list::{ListIntent, TaskList};

/// The row while its title is edited: the glyph and the field in the title's place.
pub(crate) fn task_row_editing(
    f: &RowFacts,
    field: Entity<TextField>,
    selected: bool,
    cx: &mut App,
) -> moduo_ui::gpui::AnyElement {
    let _ = selected;
    let row_h = theme::px(cx, Token::RowH);
    div()
        .id(SharedString::from(format!("task-{}-editing", f.id)))
        .flex()
        .items_center()
        .min_h(row_h)
        .child(div().flex_1().min_w_0().child(field))
        .into_any_element()
}

/// The row's menu (`task-context-menu.tsx` :128-220, its NT-17 part): Rename, Mark done or Mark not
/// done, Delete, on the pressed row. Without edit rights the write items are disabled.
/// The menu's status item: "Mark not done" on a done task, "Reopen" on another closed one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ToggleLabel {
    MarkDone,
    MarkNotDone,
    Reopen,
}

pub(crate) fn toggle_label(t: &Task) -> ToggleLabel {
    use moduo_contracts::vocab::TaskStatusCategory as C;
    match t.category() {
        C::Done => ToggleLabel::MarkNotDone,
        C::WontDo => ToggleLabel::Reopen,
        _ => ToggleLabel::MarkDone,
    }
}

pub(crate) fn row_menu(
    id: &str,
    done: ToggleLabel,
    can_edit: bool,
    list: &WeakEntity<TaskList>,
) -> MenuModel {
    let rename = {
        let (id, list) = (id.to_string(), list.clone());
        MenuItem::action("row-rename", "Rename")
            .disabled(!can_edit)
            .after_close()
            .on_select(move |w, cx| {
                let id = id.clone();
                list.update(cx, |l, cx| l.start_edit(id, w, cx)).ok();
            })
    };
    let toggle = {
        let (id, list) = (id.to_string(), list.clone());
        MenuItem::action(
            "row-done",
            match done {
                ToggleLabel::MarkDone => "Mark done",
                ToggleLabel::MarkNotDone => "Mark not done",
                ToggleLabel::Reopen => "Reopen",
            },
        )
        .disabled(!can_edit)
        .on_select(move |w, cx| {
            let id = id.clone();
            list.update(cx, |l, cx| l.intent(ListIntent::ToggleDone(id), w, cx))
                .ok();
        })
    };
    let delete = {
        let (id, list) = (id.to_string(), list.clone());
        MenuItem::action("row-delete", "Delete")
            .destructive()
            .disabled(!can_edit)
            .on_select(move |w, cx| {
                let id = id.clone();
                list.update(cx, |l, cx| l.intent(ListIntent::Delete(id), w, cx))
                    .ok();
            })
    };
    MenuModel::new(vec![rename, toggle, MenuItem::separator(), delete])
}
