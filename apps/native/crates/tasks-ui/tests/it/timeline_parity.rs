//! NV-14 contract (AC11): what the Timeline draws, as React says it (`timeline-toolbar.tsx`
//! :33-82, `timeline-header.tsx` :102-207, `timeline-row.tsx` :208-513). The toolbar says
//! "No date · n" and the zoom; a project or task row is a full row, a section a short one; a task
//! carries its assignee. Sizes, faces and the order of the toolbar wait for the drawing.

use crate::timeline_fixtures;

use std::sync::Arc;

use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::timeline::{is_header, zoom_choices, TimelineItemKind, TimelineState};
use moduo_tasks_ui::TasksUi;
use timeline_fixtures::*;

fn ui() -> TasksUi {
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
    // At All the project gets its own row.
    mount_snap(s, "all")
}

fn kind_row(t: &TasksUi, kind: TimelineItemKind) -> moduo_tasks_ui::timeline::TimelineItem {
    t.timeline
        .rows()
        .iter()
        .find(|r| r.kind == kind)
        .cloned()
        .unwrap_or_else(|| panic!("a {kind:?} row in {:?}", t.timeline.rows()))
}

#[test]
fn the_toolbar_has_no_date_and_the_zoom() {
    let t = ui();
    assert_eq!(t.timeline.no_date_count().as_deref(), Some("· 1"));
    assert_eq!(t.timeline.zoom_label(), "Month");
    let labels: Vec<&str> = zoom_choices().into_iter().map(|(_, l)| l).collect();
    assert_eq!(labels, vec!["Week", "Month", "Quarter", "Year"]);
}

#[test]
fn the_header_has_two_tiers_and_today() {
    let t = ui();
    assert!(!t.timeline.top_labels(&t.ctx).is_empty(), "months on top");
    let days = t.timeline.bottom_labels(&t.ctx);
    assert!(days.iter().any(|c| c.today), "today among the days");
    let x = t.timeline.today_x(&t.ctx);
    assert!(x > 0.0 && x < t.timeline.track_width());
}

#[test]
fn rows_take_the_row_heights_and_a_task_carries_its_face() {
    let t = ui();
    let project = kind_row(&t, TimelineItemKind::Project);
    assert_eq!(project.label, "Mobile app");
    assert!(!is_header(project.kind), "a project is a full row");
    assert!(project.folded, "at All a project opens to show its tasks");
    let t = mount_snap(
        snap(
            vec![{
                let mut t0 = in_s1("t0", "a", Some("2026-10-12"));
                t0.assignee_id = Some("u1".into());
                t0
            }],
            vec![section(None)],
            vec![],
        ),
        "p1",
    );
    let task = kind_row(&t, TimelineItemKind::Task);
    assert!(!is_header(task.kind));
    assert_eq!(task.assignee.as_deref(), Some("u1"));
    let _ = TimelineState::today(&t.ctx);
}

#[test]
fn a_section_is_a_short_row() {
    let t = mount_snap(
        snap(
            vec![in_s1("t0", "a", Some("2026-10-12"))],
            vec![section(None)],
            vec![],
        ),
        "p1",
    );
    let section = kind_row(&t, TimelineItemKind::Section);
    assert!(is_header(section.kind));
    assert_eq!(section.label, "Launch");
}
