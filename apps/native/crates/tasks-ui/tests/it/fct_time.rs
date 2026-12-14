//! The time surfaces drawn headless (old `time_report_parity.rs`, the drawing half of `time.rs`):
//! the report sheet's header, toolbar, sections and footer, Round to 15 min, a failed read, and
//! the detail pane's Tracked row opening the timer and entries.

use crate::fct_support;

use std::collections::HashMap;

use fct_support::*;
use moduo_contracts::model::Task;
use moduo_contracts::rows::{TaskTimeEntryRow, TimeReportRow};
use moduo_tasks_ui::intent::TimeIntent;
use moduo_tasks_ui::time::{time_view, tracked_view};
use moduo_tasks_ui::{TasksIntent, TasksUi};
use moduo_ui::primitives::{root, Overlays};
use moduo_ui::rune::{self, Cx, El, Runtime};
use serde_json::{json, Value};

fn row(over: Value) -> TimeReportRow {
    let mut row = json!({
        "entry_id": format!("r-{}", over), "task_id": "t1", "task_title": "Redesign the pricing page",
        "project_id": "b1", "project_name": "Website", "project_is_inbox": false, "user_id": "u1",
        "is_mine": true, "entry_day": "2026-10-06", "seconds": 5700, "kind": "manual",
        "reason": null, "note": null,
    });
    if let (Some(row), Value::Object(over)) = (row.as_object_mut(), over) {
        row.extend(over);
    }
    serde_json::from_value(row).unwrap()
}

fn time_entry(id: &str, seconds: f64) -> TaskTimeEntryRow {
    serde_json::from_value(json!({
        "id": id, "task_id": "t1", "kind": "manual", "seconds": seconds,
        "entry_on": "2026-10-08", "note": null, "reason": null, "created_at": "2026-10-08T10:00:00Z"
    }))
    .unwrap()
}

fn tracked() -> Task {
    Task {
        time_spent_seconds: 5400,
        ..task("t1", "b1")
    }
}

/// The detail slot for t1, and the report layer.
fn view(h: &Host, cx: &mut Cx<Host>) -> El {
    let mut ov = Overlays::new(cx);
    let body = match h.t.ctx.task("t1") {
        Some(t) => tracked_view::<Host>(&h.t, t),
        None => rune::el(),
    };
    time_view::<Host>(&h.t, &mut ov);
    root(rune::col().w_full().child(body), ov)
}

fn tasks() -> TasksUi {
    tasks_on(snapshot(vec![tracked()], vec![], HashMap::new()), "b1")
}

fn report() -> Runtime<Host> {
    let mut t = tasks();
    t.act(|t| t.time.open_report("b1", &t.ctx, &mut t.out));
    t.take_intents();
    let rows = vec![row(json!({}))];
    t.act(|t| {
        let ctx = t.ctx.clone();
        t.time.set_report(Some(rows), &ctx)
    });
    mount(t, view)
}

#[test]
fn the_report_draws_its_header_toolbar_and_footer() {
    let rt = report();
    assert!(live(&rt, "time-report-sheet").is_some(), "the sheet");
    let description = label(&rt, "time-report-description").unwrap_or_default();
    assert!(description.starts_with("Website · "), "{description}");
    for (key, want) in [
        ("time-report-title", "Time report"),
        ("time-report-round", "Round to 15 min"),
        ("time-report-footer-total", "Total 1h 35m"),
        ("time-report-total", "1h 35m"),
    ] {
        assert_eq!(label(&rt, key).as_deref(), Some(want), "{key}");
    }
    for key in [
        "time-report-period",
        "time-report-group-task",
        "time-report-group-day",
        "time-report-export",
        "time-report-export-pdf",
    ] {
        assert!(live(&rt, key).is_some(), "{key}");
    }
    let sections: Vec<_> = rt
        .elements()
        .into_iter()
        .filter(|e| {
            e.key
                .as_deref()
                .is_some_and(|k| k.starts_with("time-report-section-"))
        })
        .collect();
    assert_eq!(sections.len(), 1, "one project, one section");
    assert_eq!(sections[0].label.as_deref(), Some("Website"));
    let lines = rt
        .elements()
        .into_iter()
        .filter(|e| {
            e.key
                .as_deref()
                .is_some_and(|k| k.starts_with("time-report-line-"))
        })
        .count();
    assert_eq!(lines, 1, "one task, one line");
}

#[test]
fn round_to_15_min_rounds_the_total_up_to_quarters() {
    let mut rt = report();
    click(&mut rt, "time-report-round");
    assert_eq!(
        label(&rt, "time-report-footer-total").as_deref(),
        Some("Total 1h 45m")
    );
}

#[test]
fn export_csv_hands_the_lines_to_the_app() {
    let mut rt = report();
    click(&mut rt, "time-report-export");
    assert!(ran(&mut rt)
        .iter()
        .any(|i| matches!(i, TasksIntent::Time(TimeIntent::Export { .. }))));
}

#[test]
fn a_failed_read_says_so_in_place_of_the_lines() {
    let mut rt = report();
    act(&mut rt, |h| {
        let ctx = h.t.ctx.clone();
        h.t.time.set_report(None, &ctx)
    });
    assert_eq!(
        label(&rt, "time-report-failed").as_deref(),
        Some("Couldn't load the report")
    );
    assert!(
        el(&rt, "time-report-export-pdf").opacity < 1.0,
        "no lines, no PDF"
    );
}

#[test]
fn the_tracked_row_opens_the_timer_and_entries() {
    let mut rt = mount(tasks(), view);
    assert_eq!(label(&rt, "detail-time").as_deref(), Some("Tracked 1h 30m"));
    assert!(live(&rt, "time-entries").is_none());
    click(&mut rt, "detail-time");
    assert!(ran(&mut rt)
        .iter()
        .any(|i| matches!(i, TasksIntent::Time(TimeIntent::Read { .. }))));
    act(&mut rt, |h| {
        h.t.time
            .set_entries("t1", Some(vec![time_entry("e1", 1800.0)]))
    });
    assert!(live(&rt, "time-start").is_some());
    assert!(live(&rt, "time/add").is_some(), "Add time…");
    let entry = label(&rt, "time-entry-e1").unwrap_or_default();
    assert!(entry.contains("30m"), "{entry}");
    click(&mut rt, "time-entry-e1-edit");
    assert_eq!(focused(&rt).as_deref(), Some("time/entry/e1/field"));
}
