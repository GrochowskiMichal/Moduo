//! NT-46 contract: the Timeline builds only the rows on screen, and opens with Today in view.
//! React: `task-timeline-view.tsx`, `use-timeline-viewport.ts`.

#![allow(dead_code, unused_imports)]

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Section, Task};
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::timeline_keys::timeline_bindings;
use moduo_tasks_ui::timeline_view::{TimelineIntent, TimelineView};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};

fn bucket(id: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: "Website".into(),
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

/// A task due on `due` ("2026-10-12"), or undated.
fn task(id: &str, position: &str, due: Option<&str>) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: format!("Task {id}"),
        position: position.into(),
        status: TaskStatus::Todo,
        due_on: due.map(str::to_string),
        ..Task::default()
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
    view: Entity<TimelineView>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1400.)).h(px(800.)).child(self.view.clone())
    }
}

#[derive(Default)]
struct Seen {
    intents: Vec<TimelineIntent>,
}

fn mount(
    cx: &mut TestAppContext,
    tasks: Vec<Task>,
    place: &str,
) -> (AnyWindowHandle, Entity<TimelineView>, Rc<RefCell<Seen>>) {
    cx.update(moduo_ui::init);
    cx.update(|cx: &mut App| cx.bind_keys(timeline_bindings()));
    let snap = Arc::new(Snapshot {
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![bucket("p1")]),
        sections: Arc::new(vec![Section {
            id: "s1".into(),
            workspace_id: "w".into(),
            project_id: "p1".into(),
            name: "Launch".into(),
            position: 1.0,
            starts_on: None,
            ends_on: None,
            created_at: String::new(),
            updated_at: String::new(),
        }]),
        ..Snapshot::default()
    });
    let place = place.to_string();
    let window = cx.add_window(move |_, cx| {
        let view = cx.new(|cx| {
            let mut v = TimelineView::new(snap, clock());
            v.set_place(&place, cx);
            v
        });
        Host { view }
    });
    let host = window.root(cx).unwrap();
    let view = cx.update(|cx| host.read(cx).view.clone());
    let seen: Rc<RefCell<Seen>> = Rc::default();
    let s = seen.clone();
    view.update(cx, |v, _| {
        v.on_intent(move |i, _, _| s.borrow_mut().intents.push(i))
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    let v = view.clone();
    act(cx, h, move |w, cx| v.update(cx, |v, cx| v.focus(w, cx)));
    (h, view, seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn press(cx: &mut TestAppContext, h: AnyWindowHandle, key: &str) {
    act(cx, h, |w, cx| w.press(key, cx));
}

fn find(
    cx: &mut TestAppContext,
    h: AnyWindowHandle,
    id: &str,
) -> Option<gpui::test::ElementSnapshot> {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
    })
    .unwrap()
}

#[gpui::test]
fn two_thousand_rows_build_only_what_is_visible(cx: &mut TestAppContext) {
    let tasks: Vec<Task> = (0..2000)
        .map(|i| {
            let day = format!("2026-{:02}-{:02}", 1 + (i % 12), 1 + (i % 28));
            task(&format!("t{i}"), &format!("a{i:05}"), Some(&day))
        })
        .collect();
    let (h, v, _) = mount(cx, tasks, "p1");
    act(cx, h, |_, _| {});
    let rows = cx.update(|cx| v.read(cx).rows().len());
    assert!(rows >= 2000, "every task has a row: {rows}");
    let built = cx.update(|cx| v.read(cx).rows_built());
    assert!(built > 0 && built < 100, "built {built} rows");
}

#[gpui::test]
fn today_is_in_view_on_open(cx: &mut TestAppContext) {
    let tasks = vec![
        task("t0", "a", Some("2025-01-10")),
        task("t1", "b", Some("2027-06-01")),
    ];
    let (h, _, _) = mount(cx, tasks, "p1");
    let track = find(cx, h, "timeline-track").expect("the track").bounds();
    let today = find(cx, h, "timeline-today")
        .expect("the today line")
        .bounds();
    assert!(
        today.left() >= track.left() && today.right() <= track.right(),
        "today {today:?} in track {track:?}"
    );
    assert!(today.top() >= track.top() && today.bottom() <= track.bottom());
}

// ── NT-47: editing on the canvas. React: `use-timeline-canvas.ts`, `timeline-drag-store.ts`,
// `use-timeline-writes.tsx`, `timeline-deps-layer.tsx`, `use-timeline-drop.tsx`.

mod editing {
    use super::*;
    use moduo_contracts::model::TaskRelation;
    use moduo_tasks_core::timeline::drag::SpanEdge;
    use moduo_tasks_core::timeline::{day_num_of_key, key_of_day, DaySpan};
    use moduo_tasks_ui::timeline_view::SpanTarget;
    use moduo_ui::gpui::test::TestEventExt as _;
    use moduo_ui::gpui::{Bounds, MouseButton, Pixels, Point};

    /// Month zoom: 24 px a day.
    const DAY: f32 = 24.;

    fn in_s1(id: &str, position: &str, due: Option<&str>) -> Task {
        Task {
            section_id: Some(Some("s1".into())),
            ..task(id, position, due)
        }
    }

    fn mount_edit(
        cx: &mut TestAppContext,
        tasks: Vec<Task>,
        relations: Vec<(&str, &str)>,
    ) -> (AnyWindowHandle, Entity<TimelineView>, Rc<RefCell<Seen>>) {
        cx.update(moduo_ui::init);
        cx.update(|cx: &mut App| cx.bind_keys(timeline_bindings()));
        let relations = relations
            .into_iter()
            .enumerate()
            .map(|(i, (a, b))| TaskRelation {
                id: format!("r{i}"),
                workspace_id: "w".into(),
                blocker_task_id: a.into(),
                blocked_task_id: b.into(),
                created_at: String::new(),
            })
            .collect();
        let snap = Arc::new(Snapshot {
            user_id: "u1".into(),
            loaded: true,
            tasks: Arc::new(tasks),
            buckets: Arc::new(vec![bucket("p1")]),
            relations: Arc::new(relations),
            sections: Arc::new(vec![Section {
                id: "s1".into(),
                workspace_id: "w".into(),
                project_id: "p1".into(),
                name: "Launch".into(),
                position: 1.0,
                starts_on: Some("2026-10-10".into()),
                ends_on: Some("2026-10-20".into()),
                created_at: String::new(),
                updated_at: String::new(),
            }]),
            ..Snapshot::default()
        });
        let window = cx.add_window(move |_, cx| {
            let view = cx.new(|cx| {
                let mut v = TimelineView::new(snap, clock());
                v.set_place("p1", cx);
                v
            });
            Host { view }
        });
        let host = window.root(cx).unwrap();
        let view = cx.update(|cx| host.read(cx).view.clone());
        let seen: Rc<RefCell<Seen>> = Rc::default();
        let s = seen.clone();
        view.update(cx, |v, _| {
            v.on_intent(move |i, _, _| s.borrow_mut().intents.push(i))
        });
        window.update(cx, |_, w, _| w.activate_window()).unwrap();
        cx.run_until_parked();
        let h: AnyWindowHandle = window.into();
        let v = view.clone();
        act(cx, h, move |w, cx| v.update(cx, |v, cx| v.focus(w, cx)));
        (h, view, seen)
    }

    fn bounds_of(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> Bounds<Pixels> {
        find(cx, h, id)
            .unwrap_or_else(|| panic!("{id} drawn"))
            .bounds()
    }

    fn down(cx: &mut TestAppContext, h: AnyWindowHandle, at: Point<Pixels>) {
        act(cx, h, |w, cx| w.pointer_down(at, MouseButton::Left, cx));
    }

    fn move_to(cx: &mut TestAppContext, h: AnyWindowHandle, at: Point<Pixels>) {
        act(cx, h, |w, cx| {
            w.pointer_move(at, Some(MouseButton::Left), cx)
        });
    }

    fn up(cx: &mut TestAppContext, h: AnyWindowHandle, at: Point<Pixels>) {
        act(cx, h, |w, cx| w.pointer_up(at, MouseButton::Left, cx));
    }

    /// Press at `from`, move in steps by `dx`, leave the button down.
    fn drag_by(
        cx: &mut TestAppContext,
        h: AnyWindowHandle,
        from: Point<Pixels>,
        dx: f32,
    ) -> Point<Pixels> {
        down(cx, h, from);
        let mut at = from;
        for i in 1..=4 {
            at = gpui::point(from.x + px(dx * i as f32 / 4.), from.y);
            move_to(cx, h, at);
        }
        at
    }

    fn day(key: &str) -> i64 {
        day_num_of_key(Some(key)).unwrap()
    }

    fn intents(seen: &Rc<RefCell<Seen>>) -> Vec<TimelineIntent> {
        seen.borrow().intents.clone()
    }

    #[gpui::test]
    fn drag_moves_an_edge_resizes(cx: &mut TestAppContext) {
        let (h, _, seen) = mount_edit(cx, vec![in_s1("t0", "a", Some("2026-10-12"))], vec![]);
        let mark = bounds_of(cx, h, "timeline-mark-t0");
        let at = drag_by(cx, h, mark.center(), 3. * DAY);
        let moving = bounds_of(cx, h, "timeline-mark-t0");
        assert!(
            (f32::from(moving.center().x - mark.center().x) - 3. * DAY).abs() < 1.,
            "the mark follows"
        );
        up(cx, h, at);
        assert_eq!(
            intents(&seen),
            vec![TimelineIntent::Move {
                task_id: "t0".into(),
                from: "2026-10-12".into(),
                to: "2026-10-15".into(),
            }]
        );
        let back = bounds_of(cx, h, "timeline-mark-t0");
        assert!(
            (back.center().x - mark.center().x).abs() < px(1.),
            "the store moves it, not the view"
        );

        seen.borrow_mut().intents.clear();
        let end = bounds_of(cx, h, "timeline-band-section-s1-end");
        let at = drag_by(cx, h, end.center(), 2. * DAY);
        up(cx, h, at);
        let start = bounds_of(cx, h, "timeline-band-section-s1-start");
        let at = drag_by(cx, h, start.center(), -DAY);
        up(cx, h, at);
        let span = |a: &str, b: &str| DaySpan {
            start: day(a),
            end: day(b),
        };
        assert_eq!(
            intents(&seen),
            vec![
                TimelineIntent::Resize {
                    target: SpanTarget::Section("s1".into()),
                    edge: SpanEdge::End,
                    from: span("2026-10-10", "2026-10-20"),
                    to: span("2026-10-10", "2026-10-22"),
                },
                TimelineIntent::Resize {
                    target: SpanTarget::Section("s1".into()),
                    edge: SpanEdge::Start,
                    from: span("2026-10-10", "2026-10-20"),
                    to: span("2026-10-09", "2026-10-20"),
                },
            ]
        );
    }

    #[gpui::test]
    fn a_click_after_a_drag_is_swallowed(cx: &mut TestAppContext) {
        let (h, _, seen) = mount_edit(cx, vec![in_s1("t0", "a", Some("2026-10-12"))], vec![]);
        let mark = bounds_of(cx, h, "timeline-mark-t0").center();
        let at = drag_by(cx, h, mark, 2. * DAY);
        up(cx, h, at);
        let got = intents(&seen);
        assert_eq!(got.len(), 1, "one edit, no Open: {got:?}");
        assert!(matches!(got[0], TimelineIntent::Move { .. }));
        // Escape mid-drag: nothing.
        let at = drag_by(cx, h, mark, 2. * DAY);
        press(cx, h, "escape");
        up(cx, h, at);
        assert_eq!(intents(&seen).len(), 1, "a cancelled drag writes nothing");
        // A plain click still opens.
        down(cx, h, mark);
        up(cx, h, mark);
        assert_eq!(
            intents(&seen).last(),
            Some(&TimelineIntent::Open("t0".into()))
        );
    }

    #[gpui::test]
    fn a_no_date_task_takes_the_day_under_the_pointer(cx: &mut TestAppContext) {
        let tasks = vec![in_s1("t0", "a", Some("2026-10-12")), in_s1("t2", "b", None)];
        let (h, v, seen) = mount_edit(cx, tasks, vec![]);
        act(cx, h, |_, cx| {
            v.update(cx, |v, cx| v.set_no_date_open(true, cx))
        });
        let mark = bounds_of(cx, h, "timeline-mark-t0").center();
        let undated = bounds_of(cx, h, "timeline-undated-t2").center();
        down(cx, h, undated);
        move_to(cx, h, gpui::point(undated.x + px(20.), undated.y - px(20.)));
        move_to(cx, h, gpui::point(mark.x + px(5. * DAY), mark.y));
        // The drop is read where the pointer is let go, not where it last moved.
        up(cx, h, gpui::point(mark.x + px(2. * DAY), mark.y));
        assert_eq!(
            intents(&seen),
            vec![TimelineIntent::DropUndated {
                task_id: "t2".into(),
                day: key_of_day(day("2026-10-14")),
            }]
        );
    }

    #[gpui::test]
    fn dependency_lines_follow_their_marks(cx: &mut TestAppContext) {
        let tasks = vec![
            in_s1("t0", "a", Some("2026-10-12")),
            in_s1("t1", "b", Some("2026-10-16")),
        ];
        let (h, v, _) = mount_edit(cx, tasks, vec![("t0", "t1")]);
        act(cx, h, |_, _| {});
        let lines = cx.update(|cx| v.read(cx).dependency_lines());
        assert_eq!(lines.len(), 1);
        let (blocker, blocked, from, to) = lines[0].clone();
        assert_eq!((blocker.as_str(), blocked.as_str()), ("t0", "t1"));
        let m0 = bounds_of(cx, h, "timeline-mark-t0");
        let m1 = bounds_of(cx, h, "timeline-mark-t1");
        assert!((from.x - m0.right()).abs() < px(1.) && (from.y - m0.center().y).abs() < px(1.));
        assert!((to.x - m1.left()).abs() < px(1.) && (to.y - m1.center().y).abs() < px(1.));
        let at = drag_by(cx, h, m1.center(), 3. * DAY);
        let (_, _, from2, to2) = cx.update(|cx| v.read(cx).dependency_lines())[0].clone();
        assert_eq!(from2, from);
        assert!(
            (f32::from(to2.x - to.x) - 3. * DAY).abs() < 1.,
            "the line follows the dragged mark"
        );
        up(cx, h, at);
        act(cx, h, |_, _| {});
        let (_, _, _, to3) = cx.update(|cx| v.read(cx).dependency_lines())[0].clone();
        assert!((to3.x - to.x).abs() < px(1.));
    }
}
