//! The row's menu and the row while its title is edited (NT-17), apart from the List host.

use moduo_tokens::Token;
use std::cell::RefCell;
use std::rc::Rc;

use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Entity, SharedString, WeakEntity};
use moduo_ui::primitives::{ContextMenu, MenuItem, MenuModel, TextField};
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

/// The row a right press landed on, and the row the open menu acts on (taken from the first when
/// the menu opens, so a later press between rows opens nothing).
pub(crate) type MenuTarget = Rc<RefCell<(Option<String>, Option<String>)>>;

/// One menu over all the List's rows (NT-58): a menu per row cost every frame a keyed state and a
/// wrapper per row built. A right press on a row records it in `target`; the menu opens over it.
pub(crate) fn list_menu(
    area: AnyElement,
    target: &MenuTarget,
    list: WeakEntity<TaskList>,
) -> AnyElement {
    let (gate, open) = (target.clone(), target.clone());
    ContextMenu::new("task-row", area, move |_, cx| {
        let Some((id, l)) = open.borrow().1.clone().zip(list.upgrade()) else {
            return MenuModel::default();
        };
        let l = l.read(cx);
        let done = l
            .facts_of(&id)
            .map_or(ToggleLabel::MarkDone, |f| toggle_label_of(f.glyph));
        row_menu(&id, done, l.can_edit(), &list)
    })
    .fill()
    .open_if(move |_, _| {
        let mut t = gate.borrow_mut();
        let pressed = t.0.take();
        let opens = pressed.is_some();
        if opens {
            t.1 = pressed;
        }
        opens
    })
    .into_any_element()
}

/// The menu's status item from a row's facts (its glyph is its category), so a frame needs no
/// lookup per task.
pub(crate) fn toggle_label_of(glyph: crate::facts::Glyph) -> ToggleLabel {
    use crate::facts::Glyph;
    match glyph {
        Glyph::Done => ToggleLabel::MarkNotDone,
        Glyph::WontDo => ToggleLabel::Reopen,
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
