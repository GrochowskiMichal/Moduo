//! NT-44 contract (AC12 its part): the current place's Filter and Display save as a view, which
//! opens from the rail, changes, renames and deletes; a changed view offers Save and Reset. React:
//! `use-saved-views.tsx`, `saved-view-parts.tsx`.
//!
//! The trap: `view:<id>` is a selection, not a place.

use std::cell::RefCell;
use std::rc::Rc;

use moduo_tasks_core::display::{RowPreset, TasksViewPrefs};
use moduo_tasks_core::views::{task_view_from_row, view_prefs_of, TaskView};
use moduo_tasks_ui::saved_views::{rail_rows, SavedViews, ViewIntent};
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};
use serde_json::json;

fn view(id: &str, name: &str) -> TaskView {
    task_view_from_row(&json!({
        "id": id, "workspace_id": "w", "owner_id": "u1", "name": name, "scope": "all",
        "project_id": null, "filters": [], "display": {}, "shared": false, "position": 1,
        "seed": null, "created_at": "2026-10-01T00:00:00Z", "updated_at": "2026-10-01T00:00:00Z",
        "deleted_at": null,
    }))
    .unwrap()
}

fn due_week(mut p: TasksViewPrefs) -> TasksViewPrefs {
    p.filters
        .push(json!({ "dimension": "due", "operator": "is", "values": ["week"] }));
    p
}

struct Host {
    views: Entity<SavedViews>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // NV-8: the rail draws the view rows; the entity draws what waits under them.
        div()
            .w(px(400.))
            .h(px(700.))
            .children(rail_rows(&self.views, cx))
            .child(self.views.clone())
    }
}

type Seen = Rc<RefCell<Vec<ViewIntent>>>;

fn mount(
    cx: &mut TestAppContext,
    views: Vec<TaskView>,
) -> (AnyWindowHandle, Entity<SavedViews>, Seen) {
    cx.update(moduo_ui::init);
    let window = cx.add_window(|_, cx| Host {
        views: cx.new(|_| SavedViews::new(views, Some("u1".into()))),
    });
    let host = window.root(cx).unwrap();
    let e = cx.update(|cx| host.read(cx).views.clone());
    let seen: Seen = Rc::default();
    let k = seen.clone();
    e.update(cx, |v, _| {
        v.on_intent(move |i, _, _| k.borrow_mut().push(i))
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), e, seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn shown(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> bool {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some()
    })
    .unwrap()
}

#[gpui::test]
fn save_open_change_and_delete_a_view(cx: &mut TestAppContext) {
    let (h, e, seen) = mount(cx, vec![view("v1", "Waiting")]);
    let all = view_prefs_of(&view("x", "x"), RowPreset::Standard);
    e.update(cx, |v, cx| {
        v.set_place("all".into(), due_week(all.clone()), cx)
    });
    cx.run_until_parked();

    // Save: the name field, then Enter; a taken name gets a number.
    // NV-8: "New view" lives in the rail's ⋯; it opens this field.
    act(cx, h, |w, cx| e.update(cx, |v, cx| v.start_naming(w, cx)));
    act(cx, h, |w, cx| w.click("views-name", cx));
    act(cx, h, |w, cx| w.input("Waiting", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    match seen.borrow().last().cloned() {
        Some(ViewIntent::Create {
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

    // Open from the rail: the selection is view:<id>.
    act(cx, h, |w, cx| w.click("view-v1", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(ViewIntent::Open {
            selection: "view:v1".into()
        })
    );

    // Rename.
    // NV-8: Rename waits in the row's menu and edits the name in place.
    act(cx, h, |w, cx| w.right_click("view-v1", cx));
    act(cx, h, |w, cx| w.click("view-v1-rename", cx));
    act(cx, h, |w, cx| w.click("view-v1-name", cx));
    act(cx, h, |w, cx| w.press("cmd-a", cx));
    act(cx, h, |w, cx| w.input("Blocked on others", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(ViewIntent::Rename {
            id: "v1".into(),
            name: "Blocked on others".into()
        })
    );

    // Delete.
    act(cx, h, |w, cx| w.right_click("view-v1", cx));
    act(cx, h, |w, cx| w.click("view-v1-delete", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(ViewIntent::Delete { id: "v1".into() })
    );
}

#[gpui::test]
fn a_changed_view_offers_save_and_reset(cx: &mut TestAppContext) {
    let v1 = view("v1", "Waiting");
    let saved = view_prefs_of(&v1, RowPreset::Standard);
    let (h, e, seen) = mount(cx, vec![v1]);
    e.update(cx, |v, cx| v.set_place("view:v1".into(), saved.clone(), cx));
    cx.run_until_parked();
    assert!(!shown(cx, h, "views-save-changes") && !shown(cx, h, "views-reset"));

    e.update(cx, |v, cx| {
        v.set_place("view:v1".into(), due_week(saved.clone()), cx)
    });
    cx.run_until_parked();
    assert!(shown(cx, h, "views-save-changes") && shown(cx, h, "views-reset"));

    act(cx, h, |w, cx| w.click("views-save-changes", cx));
    match seen.borrow().last().cloned() {
        Some(ViewIntent::Update { id, filters, .. }) => {
            assert_eq!(id, "v1");
            assert_eq!(filters.as_array().map(Vec::len), Some(1));
        }
        other => panic!("expected Update, got {other:?}"),
    }
    act(cx, h, |w, cx| w.click("views-reset", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(ViewIntent::Reset { prefs: saved })
    );
}
