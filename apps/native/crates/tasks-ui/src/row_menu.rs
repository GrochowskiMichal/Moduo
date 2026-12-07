//! The row's menu and the row while its title is edited (NT-17), apart from the List host.

use moduo_tokens::Token;
use std::cell::RefCell;
use std::rc::Rc;

use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Entity, SharedString, WeakEntity};
use moduo_ui::primitives::{ContextMenu, MenuItem, MenuModel, TextField};
use moduo_ui::theme;

use crate::facts::RowFacts;
use crate::list::{ListIntent, Picker, TaskList};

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
        let facts = l.facts_of(&id);
        let done = facts
            .as_ref()
            .map_or(ToggleLabel::MarkDone, |f| toggle_label_of(f.glyph));
        let queued = facts.as_ref().is_some_and(|f| f.queued);
        let inputs = l.menu_inputs(&id);
        let focus = l.focus_callbacks();
        row_menu(
            &id,
            RowMenuState {
                done,
                queued,
                can_edit: l.can_edit(),
            },
            inputs,
            focus,
            &list,
        )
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

/// What the row menu shows of its row.
pub(crate) struct RowMenuState {
    pub done: ToggleLabel,
    pub queued: bool,
    pub can_edit: bool,
}

type MenuInputs = Option<(
    moduo_contracts::model::Task,
    std::sync::Arc<moduo_tasks_store::store::Snapshot>,
    Option<crate::edit::OnEdit>,
    bool,
)>;

/// The row's menu (`task-context-menu.tsx` :112-220, `w-48`): Rename, Mark done, Status…, Focus
/// on this ⇧F, Add to / Remove from Focus Q, | Schedule…, Set due date…, Move to project…, |
/// Assign to ›, Priority ›, Energy ›, | Copy link, Delete.
pub(crate) fn row_menu(
    id: &str,
    state: RowMenuState,
    inputs: MenuInputs,
    focus: (
        Option<crate::list::OnCursorId>,
        Option<crate::list::OnCursorId>,
    ),
    list: &WeakEntity<TaskList>,
) -> MenuModel {
    let RowMenuState {
        done,
        queued,
        can_edit,
    } = state;
    let action = |key: &str, label: &str| MenuItem::action(format!("row-{key}"), label.to_string());
    let rename = {
        let (id, list) = (id.to_string(), list.clone());
        action("rename", "Rename")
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
    let picker = |key: &str, label: &str, kind: Picker| {
        let (id, list) = (id.to_string(), list.clone());
        action(key, label)
            .disabled(!can_edit)
            .after_close()
            .on_select(move |_, cx| {
                let id = id.clone();
                list.update(cx, |l, cx| l.open_picker_on(kind, id, cx)).ok();
            })
    };
    let call = |key: &str, label: &str, f: Option<crate::list::OnCursorId>| {
        let id = id.to_string();
        action(key, label)
            .disabled(!can_edit || f.is_none())
            .on_select(move |w, cx| {
                if let Some(f) = &f {
                    f(id.clone(), w, cx);
                }
            })
    };
    let closed = done != ToggleLabel::MarkDone;
    let mut items = vec![rename, toggle, picker("status", "Status…", Picker::Status)];
    if !closed {
        items.push(call("focus-on", "Focus on this", focus.0).shortcut("⇧F"));
        items.push(
            call(
                "queue",
                if queued {
                    "Remove from Focus"
                } else {
                    "Add to Focus"
                },
                focus.1,
            )
            .shortcut("Q"),
        );
    }
    items.extend([
        MenuItem::separator(),
        picker("schedule", "Schedule…", Picker::Schedule),
        picker("due", "Set due date…", Picker::Due),
        picker("move", "Move to project…", Picker::Project),
    ]);
    if let Some((task, snap, Some(on), people)) = inputs.as_ref() {
        if task.parent_id.is_some() {
            let (on, tid) = (on.clone(), task.id.clone());
            items.push(
                action("detach", "Detach from parent").on_select(move |w, cx| {
                    on(
                        crate::edit::TaskEdit::SetParent {
                            id: tid.clone(),
                            parent: None,
                        },
                        w,
                        cx,
                    )
                }),
            );
        }
        items.push(MenuItem::separator());
        if *people {
            items.push(MenuItem::submenu(
                "row-assign",
                "Assign to",
                crate::pickers::assignee_menu(task, snap, on).into_items(),
            ));
        }
        items.push(MenuItem::submenu(
            "row-priority",
            "Priority",
            crate::pickers::priority_menu(task, on).into_items(),
        ));
        items.push(MenuItem::submenu(
            "row-energy",
            "Energy",
            crate::pickers::energy_menu(task, on).into_items(),
        ));
    } else {
        items.push(MenuItem::separator());
        items.push(MenuItem::submenu("row-priority", "Priority", Vec::new()).disabled(true));
        items.push(MenuItem::submenu("row-energy", "Energy", Vec::new()).disabled(true));
    }
    let link = id.to_string();
    items.push(MenuItem::separator());
    items.push(action("copy-link", "Copy link").on_select(move |_, cx| {
        cx.write_to_clipboard(moduo_ui::gpui::ClipboardItem::new_string(link.clone()));
    }));
    let delete = {
        let (id, list) = (id.to_string(), list.clone());
        action("delete", "Delete")
            .destructive()
            .disabled(!can_edit)
            .on_select(move |w, cx| {
                let id = id.clone();
                list.update(cx, |l, cx| l.intent(ListIntent::Delete(id), w, cx))
                    .ok();
            })
    };
    items.push(delete);
    MenuModel::new(items).width(moduo_ui::space::sp(48.))
}
