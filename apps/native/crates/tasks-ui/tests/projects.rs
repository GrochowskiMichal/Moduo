//! NT-34 contract (AC14 its part): projects can be created, renamed in place, coloured, reordered by
//! drag, archived, deleted and restored from the rail; the Inbox can't be renamed, archived or
//! deleted. React: `bucket-rail.tsx` :246-673 (menus :933-1000, :1233-1272), `archived-projects-view.tsx`.
//!
//! The trap: the rail reports what the person asked for (`RailIntent`); the owner runs the commands
//! and hands the rail the snapshot back, so a refused write never leaves the rail showing it.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Bucket;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::rail_view::{RailIntent, RailView};
use moduo_ui::gpui::test::{TestEventExt as _, TestWindowExt as _};
use moduo_ui::gpui::{
    self, div, point, prelude::*, px, AnyWindowHandle, Context, Entity, MouseButton, Pixels,
    TestAppContext, Window,
};

fn bucket(id: &str, name: &str, system: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: name.into(),
        is_system: system,
        group: None,
        position: id.into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn snapshot() -> Arc<Snapshot> {
    let mut old = bucket("p3", "Old site", false);
    old.archived_at = Some("2026-10-03T10:00:00.000Z".into());
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        buckets: Arc::new(vec![
            bucket("inbox", "Inbox", true),
            bucket("p1", "Acme", false),
            bucket("p2", "Website", false),
        ]),
        archived_buckets: Arc::new(vec![old]),
        ..Snapshot::default()
    })
}

struct Host {
    rail: Entity<RailView>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(280.)).h(px(700.)).child(self.rail.clone())
    }
}

type Seen = Rc<RefCell<Vec<RailIntent>>>;

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Seen) {
    cx.update(moduo_ui::init);
    let snap = snapshot();
    let window = cx.add_window(move |_, cx| Host {
        rail: cx.new(|_| RailView::new(snap, "p1")),
    });
    let host = window.root(cx).unwrap();
    let seen: Seen = Rc::default();
    let s = seen.clone();
    cx.update(|cx| {
        let rail = host.read(cx).rail.clone();
        rail.update(cx, |r, _| {
            r.on_intent(move |i, _, _| s.borrow_mut().push(i))
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn exists(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> bool {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some()
    })
    .unwrap()
}

fn center(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> gpui::Point<Pixels> {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.find(id).bounds().center()
    })
    .unwrap()
}

fn last(seen: &Seen) -> RailIntent {
    seen.borrow().last().cloned().expect("an intent")
}

#[gpui::test]
fn create_rename_colour_reorder_archive_delete_restore(cx: &mut TestAppContext) {
    let (h, seen) = mount(cx);

    // Create: New project, a name, Enter.
    act(cx, h, |w, cx| w.click("rail-new-project", cx));
    act(cx, h, |w, cx| w.input("Launch", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        last(&seen),
        RailIntent::CreateProject {
            name: "Launch".into()
        }
    );

    // Rename in place.
    act(cx, h, |w, cx| w.right_click("rail-p1", cx));
    act(cx, h, |w, cx| w.click("rail-p1-rename", cx));
    assert!(
        exists(cx, h, "rail-rename-p1"),
        "the row turns into a field"
    );
    act(cx, h, |w, cx| w.press("cmd-a", cx));
    act(cx, h, |w, cx| w.input("Acme rebrand", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        last(&seen),
        RailIntent::RenameProject {
            id: "p1".into(),
            name: "Acme rebrand".into()
        }
    );

    // Colour.
    act(cx, h, |w, cx| w.right_click("rail-p1", cx));
    act(cx, h, |w, cx| w.click("rail-p1-color-teal", cx));
    assert_eq!(
        last(&seen),
        RailIntent::ColorProject {
            id: "p1".into(),
            color: Some("teal".into())
        }
    );

    // Reorder by drag: Website onto Acme lands before it.
    let (from, to) = (center(cx, h, "rail-p2"), center(cx, h, "rail-p1"));
    act(cx, h, |w, cx| w.pointer_down(from, MouseButton::Left, cx));
    for step in 1..=6 {
        let f = step as f32 / 6.;
        let at = point(from.x + (to.x - from.x) * f, from.y + (to.y - from.y) * f);
        act(cx, h, |w, cx| {
            w.pointer_move(at, Some(MouseButton::Left), cx)
        });
    }
    act(cx, h, |w, cx| w.pointer_up(to, MouseButton::Left, cx));
    match last(&seen) {
        RailIntent::ReorderProject { id, order, .. } => {
            assert_eq!(id, "p2");
            assert_eq!(order, vec!["p2".to_string(), "p1".to_string()]);
        }
        other => panic!("expected a reorder, got {other:?}"),
    }

    // Archive and delete.
    act(cx, h, |w, cx| w.right_click("rail-p1", cx));
    act(cx, h, |w, cx| w.click("rail-p1-archive", cx));
    assert_eq!(last(&seen), RailIntent::ArchiveProject { id: "p1".into() });
    act(cx, h, |w, cx| w.right_click("rail-p2", cx));
    act(cx, h, |w, cx| w.click("rail-p2-delete", cx));
    assert_eq!(last(&seen), RailIntent::DeleteProject { id: "p2".into() });

    // The Inbox can't be renamed, archived or deleted.
    act(cx, h, |w, cx| w.right_click("rail-inbox", cx));
    for item in [
        "rail-inbox-rename",
        "rail-inbox-archive",
        "rail-inbox-delete",
    ] {
        assert!(!exists(cx, h, item), "{item}");
    }
    act(cx, h, |w, cx| w.press("escape", cx));

    // Restore from Archived.
    act(cx, h, |w, cx| w.click("rail-archived", cx));
    assert!(
        exists(cx, h, "archived-p3"),
        "the archived project is listed"
    );
    act(cx, h, |w, cx| w.click("archived-p3-restore", cx));
    assert_eq!(
        last(&seen),
        RailIntent::UnarchiveProject { id: "p3".into() }
    );
}
