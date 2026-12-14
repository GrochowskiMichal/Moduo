//! The detail pane, the full page and the project panel drawn headless: element ids and labels,
//! focus moving into the description and back out to the title, and the feed list.

use crate::detail_support;

use detail_support::*;
use moduo_tasks_core::feed::Comment;
use moduo_tasks_ui::detail::{detail_view, FeedData};
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::full_page::full_page_view;
use moduo_tasks_ui::{Reply, TasksHost, TasksIntent, TasksUi, UiRequest};
use moduo_ui::primitives::{root, Overlays};
use moduo_ui::rune::runtime::ElementInfo;
use moduo_ui::rune::{Cx, El, Env, Key, KeyEvent, Mods, Runtime};

struct Host {
    t: TasksUi,
    ran: Vec<TasksIntent>,
    page: bool,
}

impl TasksHost for Host {
    fn tasks(&mut self) -> &mut TasksUi {
        &mut self.t
    }

    fn run(&mut self, intents: Vec<TasksIntent>) {
        self.ran.extend(intents);
    }
}

fn view(s: &Host, cx: &mut Cx<Host>) -> El {
    let mut ov = Overlays::new(cx);
    let body = if s.page {
        full_page_view::<Host>(&s.t, &mut ov)
    } else {
        detail_view::<Host>(&s.t, &mut ov)
    };
    root(body, ov)
}

fn run(t: TasksUi, page: bool) -> Runtime<Host> {
    let mut rt = Runtime::new(
        Host {
            t,
            ran: Vec::new(),
            page,
        },
        view,
        (1280.0, 900.0),
        Env::new(true, 2.0),
    );
    settle(&mut rt);
    rt
}

fn settle(rt: &mut Runtime<Host>) {
    for _ in 0..40 {
        rt.frame(1.0 / 60.0);
    }
}

fn live(rt: &Runtime<Host>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

fn shown(rt: &Runtime<Host>, key: &str) -> bool {
    live(rt, key).is_some()
}

fn label_of(rt: &Runtime<Host>, key: &str) -> Option<String> {
    live(rt, key).and_then(|e| e.label)
}

fn focused(rt: &Runtime<Host>) -> Option<String> {
    rt.elements()
        .into_iter()
        .find(|e| e.focused)
        .and_then(|e| e.key)
}

fn click(rt: &mut Runtime<Host>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no {key} to click"));
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y);
    settle(rt);
}

fn press(rt: &mut Runtime<Host>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    settle(rt);
}

fn edits_ran(rt: &mut Runtime<Host>) -> Vec<TaskEdit> {
    let mut out: Vec<TaskEdit> = std::mem::take(&mut rt.state.ran)
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Edit(e) => Some(e),
            _ => None,
        })
        .collect();
    out.extend(edits(&mut rt.state.t));
    out
}

fn described(text: &str) -> TasksUi {
    let mut one = task(1);
    one.description = text.into();
    let mut t = mount(snapshot(vec![one, task(2)]));
    open(&mut t, "t1");
    t.take_intents();
    t
}

fn comment(id: &str, body: &str) -> Comment {
    Comment {
        id: id.into(),
        body: body.into(),
        author_id: Some("u1".into()),
        author_label: None,
        created_at: utc(2026, 10, 8, 9),
        edited_at: None,
        deleted_at: None,
    }
}

#[test]
fn nothing_open_shows_the_hint() {
    let t = mount(snapshot(vec![task(1)]));
    let rt = run(t, false);
    assert!(shown(&rt, "detail-empty"));
    assert!(!shown(&rt, "detail-title"));
}

#[test]
fn the_pane_names_its_parts() {
    let rt = run(described("Plan the launch"), false);
    assert_eq!(
        label_of(&rt, "detail-title").as_deref(),
        Some("Task number 1")
    );
    for key in [
        "detail-complete",
        "detail-panel-view",
        "detail-more",
        "detail-open-page",
        "detail-description",
        "detail-add-property",
        "detail-subtasks",
        "feed-header",
        "feed-filter",
        "feed-composer",
    ] {
        assert!(shown(&rt, key), "{key} is drawn");
    }
    assert!(!shown(&rt, "detail-close-page"), "the pane opens the page");
}

#[test]
fn the_done_circle_has_a_name_a_screen_reader_can_say() {
    let rt = run(described(""), false);
    assert_eq!(
        label_of(&rt, "detail-complete").as_deref(),
        Some("Mark as done")
    );
}

#[test]
fn the_complete_toggle_saves_done() {
    let mut rt = run(described(""), false);
    click(&mut rt, "detail-complete");
    assert!(
        matches!(edits_ran(&mut rt).as_slice(), [TaskEdit::Status { id, .. }] if id == "t1"),
        "the toggle writes the status"
    );
}

#[test]
fn focus_moves_into_the_description_and_blur_saves() {
    let mut rt = run(described("Plan"), false);
    click(&mut rt, "detail-description");
    assert_eq!(focused(&rt).as_deref(), Some("detail/description"));
    rt.paste(" more");
    settle(&mut rt);
    click(&mut rt, "detail-title");
    assert_ne!(focused(&rt).as_deref(), Some("detail/description"));
    let e = edits_ran(&mut rt);
    assert!(
        matches!(e.last(), Some(TaskEdit::Patch { change, .. }) if change.description.as_deref().is_some_and(|d| d.contains("more"))),
        "blur saves what was typed: {e:?}"
    );
}

#[test]
fn esc_in_the_description_writes_nothing() {
    let mut rt = run(described("Plan"), false);
    click(&mut rt, "detail-description");
    rt.paste(" more");
    settle(&mut rt);
    press(&mut rt, Key::Escape);
    assert!(edits_ran(&mut rt).is_empty(), "Esc writes nothing");
    assert!(
        shown(&rt, "detail-description"),
        "the text shows at rest again"
    );
}

#[test]
fn the_feed_lists_comments_as_cards() {
    let mut t = described("");
    t.reply(Reply::Feed {
        task_id: "t1".into(),
        data: FeedData {
            activity: vec![],
            comments: vec![comment("c1", "Looks good"), comment("c2", "Shipping")],
        },
    });
    let rt = run(t, false);
    assert!(shown(&rt, "comment-c1-card"));
    assert!(shown(&rt, "comment-c2-card"));
    assert!(shown(&rt, "comment-c1-menu"), "my comment has its ⋯");
    assert!(!shown(&rt, "feed-empty"));
}

#[test]
fn an_empty_feed_says_so() {
    let mut t = described("");
    t.reply(Reply::Feed {
        task_id: "t1".into(),
        data: FeedData::default(),
    });
    t.act(|t| t.detail.set_feed_all(false));
    let rt = run(t, false);
    assert!(shown(&rt, "feed-empty"));
}

#[test]
fn the_full_page_names_its_header() {
    let mut t = mount(snapshot(vec![task(1), task(2), task(3)]));
    t.act(|t| t.out.request(UiRequest::OpenPage("t2".into())));
    t.page
        .set_order(vec!["t1".into(), "t2".into(), "t3".into()]);
    t.take_intents();
    let mut rt = run(t, true);
    assert!(shown(&rt, "task-full-page"));
    assert!(shown(&rt, "task-page-back"));
    assert!(shown(&rt, "detail-close-page"));
    assert_eq!(
        label_of(&rt, "detail-title").as_deref(),
        Some("Task number 2")
    );
    click(&mut rt, "task-page-next");
    assert_eq!(rt.state.t.page.task.as_deref(), Some("t3"));
}

#[test]
fn a_project_with_nothing_open_shows_its_panel() {
    let mut t = mount(snapshot(vec![task(1)]));
    t.act(|t| t.pick("b1"));
    // The pane follows the cursor; with no row under it, the project's panel shows.
    t.act(|t| t.select(None));
    t.take_intents();
    assert!(t.project.project_id.is_some(), "the project is picked");
    let rt = run(t, false);
    assert!(shown(&rt, "project-panel"));
    assert!(shown(&rt, "project-state"));
    assert!(shown(&rt, "project-progress"));
    assert!(!shown(&rt, "detail-empty"));
}
