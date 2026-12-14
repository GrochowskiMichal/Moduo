//! NT-46, NT-47, NV-14 drawn (the old GPUI `timeline.rs` and `timeline_parity.rs`, ported
//! headless): 2,000 rows build only what shows, today is in view on open, the toolbar and the two
//! tiers sit where React puts them, the name column is 280 px, rows take their heights, a point is
//! a 12 px circle, and marks, band ends and no-date tasks drag into one write each.

use crate::canvas_support;
use crate::timeline_fixtures;

use std::sync::Arc;

use canvas_support::*;
use moduo_tasks_core::timeline::drag::SpanEdge;
use moduo_tasks_core::timeline::{key_of_day, DaySpan};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::intent::{SpanTarget, TimelineIntent};
use moduo_tasks_ui::timeline::{timeline_view, TimelineItemKind};
use moduo_tasks_ui::{TasksIntent, TasksUi};
use moduo_ui::primitives::Overlays;
use moduo_ui::rune::{self, El, Runtime};
use moduo_ui::{theme, Token};
use timeline_fixtures::*;

const WINDOW: (f32, f32) = (1400.0, 800.0);

/// The Timeline inside the centre's inset, as the app lays it out.
fn draw(t: &TasksUi, ov: &mut Overlays) -> El {
    rune::col()
        .w_full()
        .h_full()
        .px(theme::px(Token::PanelInset))
        .pt(theme::px(Token::PanelInset))
        .child(timeline_view::<Host>(t, ov))
}

fn drawn(t: TasksUi) -> Runtime<Host> {
    mount_view(t, draw, WINDOW)
}

fn timeline_intents(rt: &mut Runtime<Host>) -> Vec<TimelineIntent> {
    ran(rt)
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Timeline(x) => Some(x),
            _ => None,
        })
        .collect()
}

/// The parity fixture at `place`: a project with a section, a dated task (Pat's) and an undated
/// one. At All the project is a folded row of its own; in the project its rows show.
fn parity_at(place: &str) -> TasksUi {
    let mut t0 = in_s1("t0", "a", Some("2026-10-12"));
    t0.assignee_id = Some("u1".into());
    let tasks = vec![t0, in_s1("t1", "b", None)];
    let s = snap(tasks, vec![section(None)], vec![]);
    let s = Arc::new(
        Snapshot {
            buckets: Arc::new(vec![moduo_contracts::model::Bucket {
                name: "Mobile app".into(),
                ..bucket("p1")
            }]),
            ..(*s).clone()
        }
        .indexed(),
    );
    let mut t = mount_snap(s, place);
    t.set_people(
        [("u1".to_string(), "Pat Morgan".to_string())]
            .into_iter()
            .collect(),
    );
    t.take_intents();
    t
}

fn parity() -> TasksUi {
    parity_at("all")
}

fn key_of(t: &TasksUi, kind: TimelineItemKind) -> String {
    t.timeline
        .rows()
        .iter()
        .find(|r| r.kind == kind)
        .map(|r| r.key.clone())
        .unwrap_or_else(|| panic!("a {kind:?} row"))
}

#[test]
fn two_thousand_rows_build_only_what_is_visible() {
    let tasks: Vec<_> = (0..2000)
        .map(|i| {
            let day = format!("2026-{:02}-{:02}", 1 + (i % 12), 1 + (i % 28));
            task(&format!("t{i}"), &format!("a{i:05}"), Some(&day))
        })
        .collect();
    let rt = drawn(mount(tasks, "p1"));
    assert!(
        rt.state.t.timeline.rows().len() >= 2000,
        "every task has a row"
    );
    let built = rt
        .elements()
        .iter()
        .filter(|e| {
            !e.exiting
                && e.key
                    .as_deref()
                    .is_some_and(|k| k.starts_with("timeline-row-") && !k.contains("-face"))
        })
        .count();
    assert!(built > 0 && built < 100, "built {built} rows");
}

#[test]
fn today_is_in_view_on_open() {
    let tasks = vec![
        task("t0", "a", Some("2025-01-10")),
        task("t1", "b", Some("2027-06-01")),
    ];
    let rt = drawn(mount(tasks, "p1"));
    let track = rect(&rt, "timeline-track");
    let today = rect(&rt, "timeline-today");
    assert!(
        today[0] >= track[0] && today[0] + today[2] <= track[0] + track[2],
        "today {today:?} in track {track:?}"
    );
    // The track's box is the one the drawing reported, and its width the header's.
    let b = rt.state.t.timeline.window_x_of_day(0);
    assert!(b.is_some(), "the track's box is recorded");
    assert!((rt.state.t.timeline.track_width() - f64::from(track[2])).abs() < 1.0);
}

#[test]
fn the_toolbar_has_no_date_on_the_left_and_today_and_the_zoom_on_the_right() {
    let rt = drawn(parity());
    assert_eq!(
        label(&rt, "timeline-no-date").as_deref(),
        Some("No date · 1")
    );
    assert_eq!(label(&rt, "timeline-zoom").as_deref(), Some("Month"));
    let sm = token_px(Token::CtrlHSm);
    let no_date = rect(&rt, "timeline-no-date");
    let today = rect(&rt, "timeline-today-button");
    let zoom = rect(&rt, "timeline-zoom");
    assert_eq!(no_date[3], sm);
    assert_eq!(today[3], sm);
    assert!(
        no_date[0] + no_date[2] < today[0],
        "No date sits left of Today"
    );
    assert!(
        today[0] + today[2] <= zoom[0],
        "Today sits left of the zoom"
    );
}

#[test]
fn the_name_column_is_280_px_and_the_header_two_xs_tiers_with_the_today_pill() {
    let rt = drawn(parity());
    assert_eq!(rect(&rt, "timeline-names")[2], 280.0);
    let xs = token_px(Token::CtrlHXs);
    assert_eq!(rect(&rt, "timeline-tier-top")[3], xs);
    assert_eq!(rect(&rt, "timeline-tier-bottom")[3], xs);
    assert_eq!(label(&rt, "timeline-today-pill").as_deref(), Some("Today"));
}

#[test]
fn rows_take_the_row_heights_and_a_task_carries_its_face() {
    let row = token_px(Token::RowH);
    let row_sm = token_px(Token::RowHSm);
    let all = parity();
    let project = key_of(&all, TimelineItemKind::Project);
    let rt = drawn(all);
    assert_eq!(rect(&rt, &format!("timeline-row-{project}"))[3], row);
    let t = parity_at("p1");
    let (section, task) = (
        key_of(&t, TimelineItemKind::Section),
        key_of(&t, TimelineItemKind::Task),
    );
    let rt = drawn(t);
    assert_eq!(rect(&rt, &format!("timeline-row-{section}"))[3], row_sm);
    assert_eq!(rect(&rt, &format!("timeline-row-{task}"))[3], row);
    assert_eq!(
        label(&rt, &format!("timeline-row-{task}-face-initials")).as_deref(),
        Some("PM")
    );
}

#[test]
fn a_point_is_a_12_px_circle() {
    let rt = drawn(parity_at("p1"));
    let icon = token_px(Token::IconXs);
    let m = rect(&rt, "timeline-mark-t0");
    assert_eq!((m[2], m[3]), (icon, icon));
    assert_eq!(
        label(&rt, "timeline-mark-t0").as_deref(),
        Some("2026-10-12")
    );
}

#[test]
fn a_row_press_puts_the_cursor_there() {
    let t = parity_at("p1");
    let task = key_of(&t, TimelineItemKind::Task);
    let mut rt = drawn(t);
    let r = rect(&rt, &format!("timeline-row-{task}"));
    // On the name, clear of the mark.
    tap(&mut rt, (r[0] + 40.0, r[1] + r[3] / 2.0));
    assert_eq!(rt.state.t.timeline.cursor(), Some(task.as_str()));
}

fn editing(sections: Vec<moduo_contracts::model::Section>) -> Runtime<Host> {
    let tasks = vec![in_s1("t0", "a", Some("2026-10-12")), in_s1("t2", "b", None)];
    let t = mount_snap(snap(tasks, sections, vec![]), "p1");
    drawn(t)
}

#[test]
fn a_mark_drags_to_a_day_and_follows_the_pointer() {
    let mut rt = editing(vec![section(None)]);
    // Through the page's plan, so its pick of t0 clears too (a bare ctx write leaves the plan on t0,
    // and the tap's select of t0 then changes nothing).
    rt.update(|s, _| s.t.select(None));
    settle(&mut rt);
    let dw = rt.state.t.timeline.day_width() as f32;
    let mark = rect(&rt, "timeline-mark-t0");
    let from = center(&rt, "timeline-mark-t0");
    let to = (from.0 + 3.0 * dw, from.1);
    drag_to(&mut rt, from, to);
    assert!(live(&rt, "timeline-drag-capture").is_some(), "a drag is on");
    let moving = rect(&rt, "timeline-mark-t0");
    assert!(
        ((moving[0] - mark[0]) - 3.0 * dw).abs() < 1.0,
        "the mark follows: {mark:?} → {moving:?}"
    );
    release(&mut rt, to);
    assert_eq!(
        timeline_intents(&mut rt),
        vec![TimelineIntent::Move {
            task_id: "t0".into(),
            from: "2026-10-12".into(),
            to: "2026-10-15".into(),
        }]
    );
    let back = rect(&rt, "timeline-mark-t0");
    assert!(
        (back[0] - mark[0]).abs() < 1.0,
        "the store moves it, not the view"
    );
    // The click that ends a drag is swallowed; a plain click opens the task.
    assert_eq!(rt.state.t.ctx.cursor, None);
    tap(&mut rt, from);
    assert_eq!(rt.state.t.ctx.cursor.as_deref(), Some("t0"));
}

#[test]
fn a_band_end_resizes_the_section() {
    let mut rt = editing(vec![section(Some(("2026-10-10", "2026-10-20")))]);
    let dw = rt.state.t.timeline.day_width() as f32;
    let end = center(&rt, "timeline-band-section-s1-end");
    let to = (end.0 + 2.0 * dw, end.1);
    drag_to(&mut rt, end, to);
    release(&mut rt, to);
    let day = |k: &str| timeline_fixtures::day(k);
    assert_eq!(
        timeline_intents(&mut rt),
        vec![TimelineIntent::Resize {
            target: SpanTarget::Section("s1".into()),
            edge: SpanEdge::End,
            from: DaySpan {
                start: day("2026-10-10"),
                end: day("2026-10-20"),
            },
            to: DaySpan {
                start: day("2026-10-10"),
                end: day("2026-10-22"),
            },
        }]
    );
}

#[test]
fn a_no_date_task_takes_the_day_under_the_pointer() {
    let mut rt = editing(vec![section(None)]);
    rt.update(|s, _| s.t.timeline.set_no_date_open(true));
    settle(&mut rt);
    let dw = rt.state.t.timeline.day_width() as f32;
    let mark = center(&rt, "timeline-mark-t0");
    let undated = center(&rt, "timeline-undated-t2");
    let to = (mark.0 + 2.0 * dw, mark.1);
    drag_to(&mut rt, undated, to);
    release(&mut rt, to);
    assert_eq!(
        timeline_intents(&mut rt),
        vec![TimelineIntent::DropUndated {
            task_id: "t2".into(),
            day: key_of_day(timeline_fixtures::day("2026-10-14")),
        }]
    );
}
