//! NT-15 contract: the List's loading, empty and truncated states. The React sources are
//! `apps/app/src/features/tasks/ui/task-view-states.tsx` (`TaskListSkeleton` :55-81,
//! `TasksEmptyScope` :134), `view-empty-states.tsx` and
//! `apps/app/src/components/app/truncation-notice.tsx` (with `describeTruncation` in
//! `lib/paged-select.ts`). The brief's case: "skeleton, empty place, truncated strip".
//!
//! The trap: "not loaded" is not "empty". Before the first answer the list shows still rows and
//! says it is loading; only a loaded place with no rows says it has none; a read cut at its
//! ceiling is never silent.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_sync_kernel::collection::Truncation;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::{TestQueryExt as _, TestWindowExt as _};
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, Context, Entity, TestAppContext, Window,
};

fn bucket(id: &str, name: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: name.into(),
        is_system: false,
        group: None,
        position: "a".into(),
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

fn task(i: usize) -> Task {
    Task {
        id: format!("t{i}"),
        workspace_id: "w".into(),
        bucket_id: "b1".into(),
        title: format!("Task number {i}"),
        position: format!("{i:010}"),
        ..Task::default()
    }
}

fn snapshot(tasks: Vec<Task>) -> Snapshot {
    Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![bucket("b1", "Acme rebrand")]),
        ..Snapshot::default()
    }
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

struct Host {
    list: Entity<TaskList>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1000.)).h(px(700.)).child(self.list.clone())
    }
}

fn mount(cx: &mut TestAppContext, snap: Snapshot) -> (AnyWindowHandle, Entity<TaskList>) {
    cx.update(moduo_ui::init);
    let list = cx.new(|_| TaskList::new(Arc::new(snap), clock()));
    let l = list.clone();
    let window = cx.add_window(move |_, _| Host { list: l });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), list)
}

fn frame(cx: &mut TestAppContext, h: AnyWindowHandle) {
    cx.update_window(h, |_, w, cx| w.render_frame(cx)).unwrap();
}

#[gpui::test]
fn skeleton_empty_place_truncated_strip(cx: &mut TestAppContext) {
    // Before the first answer: still rows, announced as loading; never "No tasks".
    let (h, list) = mount(
        cx,
        Snapshot {
            loaded: false,
            ..snapshot(Vec::new())
        },
    );
    frame(cx, h);
    cx.update_window(h, |_, w, _| {
        assert!(w.try_find("task-list-skeleton").is_some(), "the skeleton");
        assert!(w.try_find_by_label("Loading tasks").is_some());
        assert!(w.try_find("task-list-empty").is_none());
    })
    .unwrap();

    // Loaded, and the project has no tasks: name the place.
    list.update(cx, |l, cx| {
        l.set_snapshot(Arc::new(snapshot(Vec::new())), cx);
        l.set_place("b1", cx);
    });
    frame(cx, h);
    cx.update_window(h, |_, w, _| {
        assert!(w.try_find("task-list-skeleton").is_none());
        assert!(w.try_find("task-list-empty").is_some(), "the empty place");
        assert!(w.try_find_by_label("No tasks in Acme rebrand").is_some());
        assert!(
            w.try_find("tasks-truncated").is_none(),
            "nothing cut: no strip"
        );
    })
    .unwrap();

    // A read cut at its ceiling: say what's shown, above the rows.
    let cut = Snapshot {
        truncated: vec![Truncation {
            scope: "tasks".into(),
            shown: 5000,
            total: Some(6200),
        }],
        ..snapshot((0..3).map(task).collect())
    };
    list.update(cx, |l, cx| l.set_snapshot(Arc::new(cut), cx));
    frame(cx, h);
    cx.update_window(h, |_, w, _| {
        assert!(w.try_find("tasks-truncated").is_some(), "the strip");
        assert!(w
            .try_find_by_label(
                "Showing 5,000 of 6,200 tasks. This workspace is bigger than one load \u{2014} the rest isn\u{2019}t on screen yet."
            )
            .is_some());
        assert!(w.try_find("task-t0").is_some(), "the rows still show");
        assert!(w.try_find("task-list-empty").is_none());
    })
    .unwrap();
}
