//! NT-25 contract (AC10 its part): the description shows with a fold after about eight lines that
//! counts the references it hides ("Show more · 1 task · 1 note"), and is edited as its Markdown
//! source: an untouched description saves nothing, a changed one saves exactly what was typed on
//! blur, Esc restores. React: `task-description.tsx` (`hiddenCounts` :21, the fold rule :1-6).

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::detail::TaskDetail;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::keys::{CursorNext, OpenDue, OpenSchedule, KEY_CONTEXT};
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, Context, Entity, KeyBinding, TestAppContext, Window,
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
    detail: Entity<TaskDetail>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .w(px(1400.))
            .h(px(800.))
            .child(div().w(px(900.)).h_full().child(self.list.clone()))
            .child(div().w(px(500.)).h_full().child(self.detail.clone()))
    }
}

fn mount(cx: &mut TestAppContext, snap: Arc<Snapshot>) -> (AnyWindowHandle, Entity<Host>) {
    cx.update(moduo_ui::init);
    cx.update(|cx| {
        let p = format!("{KEY_CONTEXT} && !Input");
        cx.bind_keys([
            KeyBinding::new("j", CursorNext, Some(&p)),
            KeyBinding::new("s", OpenSchedule, Some(&p)),
            KeyBinding::new("d", OpenDue, Some(&p)),
        ]);
    });
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|_| TaskList::new(snap.clone(), clock()));
        let detail = cx.new(|_| TaskDetail::new(snap, clock()));
        Host { list, detail }
    });
    let host = window.root(cx).unwrap();
    let h = host.clone();
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, _| {
            l.on_cursor(move |id, _, cx| {
                h.update(cx, |h, cx| {
                    h.list.update(cx, |l, cx| l.set_cursor(id.clone(), cx));
                    h.detail.update(cx, |d, cx| d.set_task(id, cx));
                });
            })
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), host)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> Option<String> {
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

use std::cell::RefCell;
use std::rc::Rc;

type Log = Rc<RefCell<Vec<TaskEdit>>>;

fn edits(cx: &mut TestAppContext, host: &Entity<Host>) -> Log {
    let log: Log = Rc::default();
    let (l1, l2) = (log.clone(), log.clone());
    cx.update(|cx| {
        let (list, detail) = {
            let h = host.read(cx);
            (h.list.clone(), h.detail.clone())
        };
        detail.update(cx, |d, _| d.on_edit(move |e, _, _| l1.borrow_mut().push(e)));
        list.update(cx, |l, _| l.on_edit(move |e, _, _| l2.borrow_mut().push(e)));
    });
    log
}

const TASK: &str = "11111111-1111-4111-8111-111111111111";
const NOTE: &str = "22222222-2222-4222-8222-222222222222";

fn described(text: &str) -> Arc<Snapshot> {
    let mut v: Vec<Task> = (0..3).map(task).collect();
    v[1].description = text.into();
    snapshot(v)
}

fn open_pane(cx: &mut TestAppContext, host: &Entity<Host>) {
    let detail = host.read_with(cx, |h, _| h.detail.clone());
    detail.update(cx, |d, cx| d.set_task(Some("t1".into()), cx));
}

#[gpui::test]
fn markdown_round_trips_byte_for_byte_when_unchanged(cx: &mut TestAppContext) {
    let md = "**Bold** and \\*escaped\\*\n- [ ] item\n\n`code`  ";
    let (h, host) = mount(cx, described(md));
    let log = edits(cx, &host);
    open_pane(cx, &host);
    act(cx, h, |w, cx| w.click("detail-description", cx));
    // Leaving without a change writes nothing.
    act(cx, h, |w, cx| w.click("detail-title", cx));
    assert!(
        log.borrow().is_empty(),
        "an untouched description saves nothing: {:?}",
        log.borrow()
    );
    act(cx, h, |w, cx| w.click("detail-description", cx));
    act(cx, h, |w, cx| w.input("!", cx));
    act(cx, h, |w, cx| w.click("detail-title", cx));
    let last = log.borrow().last().cloned();
    match last.as_ref() {
        Some(TaskEdit::Patch { id, change }) => {
            assert_eq!(id, "t1");
            let saved = change.description.clone().expect("the description");
            assert!(
                saved.starts_with(md) || saved.ends_with(md),
                "what was typed, around the stored text: {saved:?}"
            );
            assert_eq!(saved.len(), md.len() + 1, "nothing re-serialised");
        }
        other => panic!("expected a save, got {other:?}"),
    }
}

#[gpui::test]
fn the_fold_counts_the_references_it_hides(cx: &mut TestAppContext) {
    let mut lines: Vec<String> = (1..=9).map(|i| format!("Line {i}")).collect();
    lines.push(format!("See [task](moduo://task/{TASK})"));
    lines.push(format!("And [note](moduo://note/{NOTE})"));
    lines.push(format!("Again [task](moduo://task/{TASK})"));
    let (h, host) = mount(cx, described(&lines.join("\n")));
    open_pane(cx, &host);
    assert_eq!(
        label(cx, h, "detail-description-more").as_deref(),
        Some("Show more · 2 tasks · 1 note")
    );
    act(cx, h, |w, cx| w.click("detail-description-more", cx));
    assert_eq!(
        label(cx, h, "detail-description-less").as_deref(),
        Some("Show less")
    );
    // A short one never offers either.
    let (h2, host2) = mount(cx, described("One line"));
    open_pane(cx, &host2);
    assert_eq!(label(cx, h2, "detail-description-more"), None);
}

#[gpui::test]
fn blur_saves_esc_restores(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, described("Plan"));
    let log = edits(cx, &host);
    open_pane(cx, &host);
    act(cx, h, |w, cx| w.click("detail-description", cx));
    act(cx, h, |w, cx| w.input(" more", cx));
    act(cx, h, |w, cx| w.press("escape", cx));
    assert!(log.borrow().is_empty(), "Esc writes nothing");
    assert_eq!(
        label(cx, h, "detail-description").as_deref(),
        Some("Plan"),
        "and shows the stored text"
    );
    act(cx, h, |w, cx| w.click("detail-description", cx));
    act(cx, h, |w, cx| w.input(" more", cx));
    act(cx, h, |w, cx| w.click("detail-title", cx));
    assert!(
        matches!(log.borrow().last(), Some(TaskEdit::Patch { change, .. }) if change.description.as_deref().is_some_and(|d| d.contains("more")))
    );
}

#[gpui::test]
fn a_markdown_description_renders_headings_lists_links_and_code_as_react_does(
    cx: &mut TestAppContext,
) {
    // NV-12: read as React's editor shows it at rest (task-description.tsx): the Markdown marks
    // are gone, each block is its own kind, and the source is still what an edit opens on.
    let md = "## Goal\nMake it **one** thing.\n\n- New cards\n1. First\n\nSee [the brief](https://example.com) and `npm run`\n\n```\nlet x = 1;\n```";
    let (h, host) = mount(cx, described(md));
    open_pane(cx, &host);
    let got = |cx: &mut TestAppContext, id: &'static str| label(cx, h, id);
    // React's description reader has no heading rule (DESCRIPTION_TRANSFORMERS,
    // description-markdown.ts): "## Goal" stays a literal line of text.
    assert_eq!(got(cx, "detail-description-heading-0"), None);
    assert_eq!(
        got(cx, "detail-description-para-0").as_deref(),
        Some("## Goal")
    );
    assert_eq!(
        got(cx, "detail-description-para-1").as_deref(),
        Some("Make it one thing."),
        "no asterisks: bold reads as bold"
    );
    assert_eq!(
        got(cx, "detail-description-item-0").as_deref(),
        Some("New cards")
    );
    assert_eq!(
        got(cx, "detail-description-item-1").as_deref(),
        Some("First")
    );
    assert_eq!(
        got(cx, "detail-description-link-0").as_deref(),
        Some("the brief")
    );
    assert_eq!(
        got(cx, "detail-description-code-0").as_deref(),
        Some("npm run")
    );
    assert_eq!(
        got(cx, "detail-description-codeblock-0").as_deref(),
        Some("let x = 1;")
    );
    // The whole still names its source, as before.
    assert_eq!(got(cx, "detail-description").as_deref(), Some(md));
}
