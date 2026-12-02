//! NV-20 contract tests (specs/native-visual-parity.md): All leaves the Inbox out, as the web's
//! `allView` does (`my-tasks.ts`), and the full page counts like the web's `pageOrder`
//! (`use-plan-panel-state.tsx`): every top-level task of the place, a folded group's too.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::facts::Glyph;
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

fn snapshot(tasks: Vec<Task>) -> Arc<Snapshot> {
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![bucket("b1", "Acme rebrand")]),
        ..Snapshot::default()
    })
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

fn mount(cx: &mut TestAppContext, snap: Arc<Snapshot>) -> (AnyWindowHandle, Entity<TaskList>) {
    cx.update(moduo_ui::init);
    let list = cx.new(|_| TaskList::new(snap, clock()));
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
fn all_leaves_the_inbox_out(_cx: &mut TestAppContext) {
    let mut inbox = bucket("inbox-b", "Inbox");
    inbox.is_system = true;
    let in_inbox = Task {
        bucket_id: "inbox-b".into(),
        ..task(1)
    };
    let mut snap = (*snapshot(vec![in_inbox, task(2), task(3)])).clone();
    snap.buckets = Arc::new(vec![inbox, bucket("b1", "Acme rebrand")]);
    let snap = Arc::new(snap);
    let ids: Vec<String> = moduo_tasks_ui::list::place_tasks(&snap, "all")
        .into_iter()
        .map(|t| t.id)
        .collect();
    assert_eq!(ids, ["t2", "t3"]);
}

#[gpui::test]
fn the_full_page_counts_a_folded_groups_tasks(cx: &mut TestAppContext) {
    let other = Task {
        bucket_id: "b2".into(),
        ..task(3)
    };
    let mut snap = (*snapshot(vec![task(1), task(2), other])).clone();
    snap.buckets = Arc::new(vec![bucket("b1", "Acme rebrand"), bucket("b2", "Ops")]);
    let (h, list) = mount(cx, Arc::new(snap));
    list.update(cx, |l, cx| l.set_place("all", cx));
    frame(cx, h);
    cx.update_window(h, |_, w, cx| {
        list.update(cx, |l, cx| assert!(l.fold_group("Ops", w, cx)));
    })
    .unwrap();
    frame(cx, h);
    let (shown, page) = list.read_with(cx, |l, _| (l.order(), l.page_order()));
    assert_eq!(shown, ["t1", "t2"], "the folded group's row is not drawn");
    assert_eq!(page, ["t1", "t2", "t3"], "but the page counts it");
}
