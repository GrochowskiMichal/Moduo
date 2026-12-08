//! NT-44 contract (AC12 its part): the current place's Filter and Display save as a view, which
//! opens from the rail, changes, renames and deletes; a changed view offers Save and Reset.
//! React: `use-saved-views.tsx`, `saved-view-parts.tsx`.
//!
//! The trap: `view:<id>` is a selection, not a place.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::intent::{TasksIntent, ViewIntent};
use moduo_tasks_ui::saved_views::view_menu;
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::TasksUi;
use moduo_ui::rune::TextEdit;
use serde_json::{json, Value};

fn view_row(id: &str, name: &str) -> Value {
    json!({
        "id": id, "workspace_id": "w", "owner_id": "u1", "name": name, "scope": "all",
        "project_id": null, "filters": [], "display": {}, "shared": false, "position": 1,
        "seed": null, "created_at": "2026-10-01T00:00:00Z", "updated_at": "2026-10-01T00:00:00Z",
        "deleted_at": null,
    })
}

fn due_week() -> Value {
    json!({ "dimension": "due", "operator": "is", "values": ["week"] })
}

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

fn mount(views: Vec<Value>) -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            rest_loaded: true,
            views: Arc::new(views),
            ..Snapshot::default()
        }
        .indexed(),
    ));
    t.act(|t| t.pick("all"));
    t.take_intents();
    t
}

fn filters(t: &TasksUi) -> Vec<Value> {
    t.list.filters_json()
}

fn last(t: &mut TasksUi) -> TasksIntent {
    t.take_intents().pop().expect("an intent")
}

#[test]
fn save_open_change_and_delete_a_view() {
    let mut t = mount(vec![view_row("v1", "Waiting")]);
    t.act(|t| t.list.set_filters_json(&[due_week()], &t.ctx));
    assert_eq!(filters(&t).len(), 1);

    // Save: the name field, then Enter; a taken name gets a number.
    t.act(|t| t.views.start_naming(&t.ctx, &mut t.out));
    assert_eq!(t.take_focus().as_deref(), Some("views-name"));
    assert!(
        t.views.has_extras(&filters(&t), &t.ctx),
        "the field waits under the rows"
    );
    if let Some(moduo_tasks_ui::saved_views::Naming::New(e)) = t.views.naming.as_mut() {
        *e = TextEdit::new("Waiting");
    }
    t.act(|t| {
        let f = t.list.filters_json();
        t.views.commit_naming(&f, &t.ctx, &mut t.out)
    });
    match last(&mut t) {
        TasksIntent::View(ViewIntent::Create {
            name,
            place,
            filters,
            ..
        }) => {
            assert_eq!(name, "Waiting 2");
            assert_eq!(place, "all");
            assert_eq!(filters.as_array().map(Vec::len), Some(1));
        }
        other => panic!("expected Create, got {other:?}"),
    }

    // Open from the rail: the selection is view:<id>, and the view's Filter goes on the page.
    t.act(|t| t.views.open("view:v1", &t.ctx, &mut t.out));
    assert_eq!(t.selection(), "view:v1");
    assert_eq!(t.place(), "all");
    assert!(
        filters(&t).is_empty(),
        "the view's own Filter (none) is on the page"
    );

    // Leaving the view gives All its own Filter back.
    t.act(|t| t.pick("all"));
    assert_eq!(filters(&t), vec![due_week()], "All kept its Filter");

    // Rename: in place, from the row's menu.
    let row = t.views.rows(&t.ctx).remove(0);
    let menu = view_menu(&row);
    let p = menu.find("view-v1-rename").unwrap().pick.clone().unwrap();
    t.act(|t| p.run(t));
    assert_eq!(t.take_focus().as_deref(), Some("view-v1-name"));
    if let Some(moduo_tasks_ui::saved_views::Naming::Rename(_, e)) = t.views.naming.as_mut() {
        *e = TextEdit::new("Blocked on others");
    }
    t.act(|t| t.views.commit_naming(&[], &t.ctx, &mut t.out));
    assert_eq!(
        last(&mut t),
        TasksIntent::View(ViewIntent::Rename {
            id: "v1".into(),
            name: "Blocked on others".into()
        })
    );

    // Delete.
    let p = menu.find("view-v1-delete").unwrap().pick.clone().unwrap();
    t.act(|t| p.run(t));
    assert_eq!(
        last(&mut t),
        TasksIntent::View(ViewIntent::Delete { id: "v1".into() })
    );
}

#[test]
fn a_changed_view_offers_save_and_reset() {
    let mut t = mount(vec![view_row("v1", "Waiting")]);
    t.act(|t| t.views.open("view:v1", &t.ctx, &mut t.out));
    assert!(
        !t.views.changed(&filters(&t), &t.ctx),
        "a view as it stores is unchanged"
    );

    t.act(|t| t.list.set_filters_json(&[due_week()], &t.ctx));
    assert!(
        t.views.changed(&filters(&t), &t.ctx),
        "Save changes and Reset show"
    );
    assert!(t.views.has_extras(&filters(&t), &t.ctx));

    t.act(|t| {
        let f = t.list.filters_json();
        t.views.save_changes(&f, &t.ctx, &mut t.out)
    });
    match last(&mut t) {
        TasksIntent::View(ViewIntent::Update { id, filters, .. }) => {
            assert_eq!(id, "v1");
            assert_eq!(filters.as_array().map(Vec::len), Some(1));
        }
        other => panic!("expected Update, got {other:?}"),
    }

    // Reset puts the page back to what the view stores.
    t.act(|t| t.views.reset(&t.ctx, &mut t.out));
    assert!(filters(&t).is_empty());
    assert!(!t.views.changed(&filters(&t), &t.ctx));
}
