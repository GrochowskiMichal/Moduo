//! NT-31 contract (AC9, AC17 its part): several tasks can be selected (⇧-click range, ⌘-click
//! toggle, ⇧J and ⇧K, ⌘A), the right pane becomes the bulk panel, and the bulk keys act on the whole
//! selection, once. React: `selection.ts`, `use-task-selection.ts`, `list-keys.ts` :99-107,
//! `use-bulk-actions.tsx` (keys :213), `bulk-panel.tsx`. The drawn parts (a row drawn selected,
//! the bulk panel's "3 tasks" title) wait for the drawing.
//!
//! The traps: the view hands its visible order with each gesture (the selection keeps none of its
//! own), and while several are selected the single-row keys that make no sense (s, e) are
//! swallowed.

use crate::list_support;

use list_support::*;
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::bulk::BulkChange;
use moduo_tasks_core::selection::{SelectMods, PLAIN_SELECT};
use moduo_tasks_core::statuses::StatusTarget;
use moduo_tasks_ui::intent::BulkIntent;
use moduo_tasks_ui::keys::TaskKey;
use moduo_tasks_ui::{TasksIntent, TasksUi};

const RANGE: SelectMods = SelectMods {
    range: true,
    toggle: false,
};
const TOGGLE: SelectMods = SelectMods {
    range: false,
    toggle: true,
};

fn mount() -> TasksUi {
    ui((0..6).map(task).collect(), "b1")
}

fn click(t: &mut TasksUi, id: &str, mods: SelectMods) {
    let id = id.to_string();
    list(t, |l, ctx, out| l.click(&id, mods, ctx, out));
}

fn sorted(t: &TasksUi) -> Vec<String> {
    let mut v = t.list.selected();
    v.sort();
    v
}

fn ids(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
}

fn bulk(t: &mut TasksUi) -> Vec<BulkIntent> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Bulk(b) => Some(b),
            _ => None,
        })
        .collect()
}

#[test]
fn range_toggle_extend_and_select_all() {
    let mut t = mount();
    click(&mut t, "t1", PLAIN_SELECT);
    assert_eq!(t.cursor(), Some("t1"));
    assert!(
        t.list.selected().is_empty(),
        "a click selects one: the cursor, no set"
    );
    // ⇧-click: the range from the cursor, in the view's order; the right pane gets the set.
    click(&mut t, "t3", RANGE);
    assert_eq!(sorted(&t), ids(&["t1", "t2", "t3"]));
    assert!(
        t.list.is_selected("t2", &t.ctx),
        "a row in the range is selected"
    );
    assert_eq!(
        t.detail.selection,
        ids(&["t1", "t2", "t3"]),
        "the bulk panel's three"
    );
    // ⌘-click takes one out, and adds one.
    click(&mut t, "t2", TOGGLE);
    assert_eq!(sorted(&t), ids(&["t1", "t3"]));
    click(&mut t, "t5", TOGGLE);
    assert_eq!(sorted(&t), ids(&["t1", "t3", "t5"]));
    // Esc goes back to the cursor alone.
    assert!(t.key(TaskKey::ClearCursor));
    assert!(t.list.selected().is_empty());
    assert!(
        t.detail.selection.is_empty(),
        "the panel is one task's again"
    );
    // ⇧J grows the range from the cursor, ⇧K shrinks it.
    click(&mut t, "t2", PLAIN_SELECT);
    t.key(TaskKey::ExtendNext);
    t.key(TaskKey::ExtendNext);
    assert_eq!(sorted(&t), ids(&["t2", "t3", "t4"]));
    t.key(TaskKey::ExtendPrev);
    assert_eq!(sorted(&t), ids(&["t2", "t3"]));
    // ⌘A: every task the view shows.
    t.key(TaskKey::SelectAll);
    assert_eq!(sorted(&t), ids(&["t0", "t1", "t2", "t3", "t4", "t5"]));
    assert_eq!(t.detail.selection.len(), 6);
}

#[test]
fn each_bulk_key_acts_once_on_all() {
    let mut t = mount();
    click(&mut t, "t0", PLAIN_SELECT);
    click(&mut t, "t2", RANGE);
    assert_eq!(sorted(&t), ids(&["t0", "t1", "t2"]));
    t.take_intents();
    let all = ids(&["t0", "t1", "t2"]);
    t.key(TaskKey::ToggleDone);
    t.key(TaskKey::AssignToMe);
    t.key(TaskKey::BulkDelete);
    // One task's own keys are swallowed while several are selected.
    assert!(t.key(TaskKey::EditTitle));
    assert!(t.key(TaskKey::OpenSchedule));
    assert_eq!(
        bulk(&mut t),
        vec![
            BulkIntent::Change {
                ids: all.clone(),
                change: BulkChange::Complete
            },
            BulkIntent::Change {
                ids: all.clone(),
                change: BulkChange::Assign(Some("u1".into()))
            },
            BulkIntent::Delete(all.clone()),
        ],
        "each key once, on every selected task, in the view's order"
    );
    assert!(t.list.editing.is_none(), "e opens no title editor");
    assert!(t.list.picker().is_none(), "s opens no picker");
    // ⇧S opens the status menu for the selection; a pick is one change on all.
    assert!(t.key(TaskKey::OpenStatus));
    assert!(t.list.bulk_status_open);
    let menu = t.list.bulk_status_choices();
    let pick = menu.find("bulk-status-done").and_then(|c| c.pick.clone());
    t.act(|t| pick.unwrap().run(t));
    assert_eq!(
        bulk(&mut t),
        vec![BulkIntent::Change {
            ids: all,
            change: BulkChange::Status(StatusTarget::Category(TaskStatusCategory::Done))
        }]
    );
}

#[test]
fn without_a_set_the_bulk_only_keys_pass_on() {
    let mut t = mount();
    click(&mut t, "t1", PLAIN_SELECT);
    assert!(
        !t.key(TaskKey::BulkDelete),
        "⌫ without a set belongs to a wider scope"
    );
    assert!(!t.key(TaskKey::AssignToMe));
    assert!(bulk(&mut t).is_empty());
}

#[test]
fn a_viewer_selects_but_writes_nothing() {
    let mut t = mount();
    t.set_can_edit(false);
    click(&mut t, "t0", PLAIN_SELECT);
    click(&mut t, "t2", RANGE);
    t.take_intents();
    assert!(t.key(TaskKey::ToggleDone), "swallowed");
    assert!(t.key(TaskKey::BulkDelete));
    assert!(bulk(&mut t).is_empty());
}
