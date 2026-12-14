//! NT-41 contract (AC16 its part) and NV-17 (AC13, the report's facts): time on a task (start the
//! timer, add an entry from a typed length, edit one, remove one) and the time report (grouped by
//! task or by day, rounded to 15 minutes, exported as CSV; its header, toolbar and footer words).
//! React: `task-time-entries.tsx`, `time-report-sheet.tsx`.
//!
//! The trap: entries are read on demand, never kept in the store; the views report and the app
//! runs the time commands and answers with `Reply`.

use moduo_tasks_core::table::Table;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::rows::{TaskTimeEntryRow, TimeReportRow};
use moduo_tasks_core::time_report::{ReportGroupBy, ReportPeriod};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::intent::{TasksIntent, TimeIntent};
use moduo_tasks_ui::time::{report, tracked_label};
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{Reply, TasksUi, UiRequest};
use moduo_ui::rune::TextEdit;
use serde_json::{json, Value};

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 14)
            .at(10, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

fn entry(id: &str, seconds: f64) -> TaskTimeEntryRow {
    serde_json::from_value(json!({
        "id": id, "task_id": "t1", "kind": "manual", "seconds": seconds,
        "entry_on": "2026-10-13", "note": null, "reason": null, "created_at": "2026-10-13T10:00:00Z"
    }))
    .unwrap()
}

fn row(over: Value) -> TimeReportRow {
    let mut row = json!({
        "entry_id": format!("r-{}", over), "task_id": "t1", "task_title": "Redesign the pricing page",
        "project_id": "p1", "project_name": "Website", "project_is_inbox": false, "user_id": "u1",
        "is_mine": true, "entry_day": "2026-10-06", "seconds": 5700, "kind": "manual",
        "reason": null, "note": null,
    });
    if let (Some(row), Value::Object(over)) = (row.as_object_mut(), over) {
        row.extend(over);
    }
    serde_json::from_value(row).unwrap()
}

fn report_row(id: &str, task: &str, title: &str, day: &str, seconds: f64) -> TimeReportRow {
    row(
        json!({"entry_id": id, "task_id": task, "task_title": title, "entry_day": day, "seconds": seconds}),
    )
}

fn project() -> Bucket {
    Bucket {
        id: "p1".into(),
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

fn ui() -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            tasks: Table::from(vec![Task {
                id: "t1".into(),
                workspace_id: "w".into(),
                bucket_id: "p1".into(),
                title: "Brief".into(),
                ..Task::default()
            }]),
            buckets: Arc::new(vec![project()]),
            ..Snapshot::default()
        }
        .indexed(),
    ));
    t.flush();
    t.take_intents();
    t
}

fn times(t: &mut TasksUi) -> Vec<TimeIntent> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Time(x) => Some(x),
            _ => None,
        })
        .collect()
}

#[test]
fn track_edit_and_remove() {
    let mut t = ui();
    // ⋯ → Track time opens the entries, which are read.
    t.act(|t| t.out.request(UiRequest::TrackTime("t1".into())));
    assert_eq!(
        times(&mut t),
        [TimeIntent::Read {
            task_id: Some("t1".into())
        }]
    );
    t.reply(Reply::TimeEntries {
        task_id: "t1".into(),
        entries: Some(vec![entry("e1", 1800.0)]),
    });

    t.act(|t| t.time.start(&t.ctx, &mut t.out));
    assert_eq!(
        times(&mut t),
        [TimeIntent::Start {
            task_id: "t1".into()
        }]
    );

    t.act(|t| {
        t.time.add = TextEdit::new("1h 30m");
        t.time.commit_add(&t.ctx, &mut t.out);
    });
    assert_eq!(
        times(&mut t),
        [TimeIntent::Add {
            task_id: "t1".into(),
            seconds: 5400,
            day: "2026-10-14".into(),
            note: None
        }]
    );
    assert!(
        t.time.add.text.is_empty(),
        "the field empties for the next one"
    );

    let rows = t.time.entry_rows(&t.ctx);
    assert_eq!(rows.len(), 1, "the entry is listed");
    assert!(rows[0].editable);

    t.act(|t| t.time.start_edit("e1", &mut t.out));
    assert_eq!(t.take_focus().as_deref(), Some("time/entry/e1/field"));
    assert_eq!(t.time.editing.as_ref().unwrap().field.text, "30m");
    t.act(|t| {
        t.time.editing.as_mut().unwrap().field = TextEdit::new("45m");
        t.time.commit_edit(&t.ctx, &mut t.out);
    });
    assert_eq!(
        times(&mut t),
        [TimeIntent::Edit {
            task_id: "t1".into(),
            entry_id: "e1".into(),
            seconds: 2700,
            was: 1800
        }]
    );
    t.act(|t| t.time.remove("e1", &t.ctx, &mut t.out));
    assert_eq!(
        times(&mut t),
        [TimeIntent::Remove {
            task_id: "t1".into(),
            entry_id: "e1".into(),
            seconds: 1800
        }]
    );
}

#[test]
fn a_failed_read_says_so_and_the_timer_ticks_on_the_clock() {
    let mut t = ui();
    t.act(|t| t.time.toggle_entries("t1", &mut t.out));
    t.reply(Reply::TimeEntries {
        task_id: "t1".into(),
        entries: None,
    });
    assert!(t.time.entries_failed);
    let started = clock().now.timestamp() - jiff::SignedDuration::from_mins(5);
    t.reply(Reply::TimeRunning(Some(("t1".into(), started))));
    assert_eq!(t.time.running_seconds("t1", &t.ctx), Some(300));
    let task = t.ctx.task("t1").unwrap().clone();
    assert!(t.time.shows_tracked(&task));
    assert_eq!(tracked_label(&task, true), "Track time · running");
    // The Tracked row closes them again.
    t.act(|t| t.time.toggle_entries("t1", &mut t.out));
    assert!(t.time.open.is_none());
}

fn open_report() -> TasksUi {
    let mut t = ui();
    t.act(|t| t.out.request(UiRequest::TimeReport("p1".into())));
    assert_eq!(times(&mut t), [TimeIntent::Period(ReportPeriod::ThisMonth)]);
    t
}

#[test]
fn the_report_groups_rounds_and_exports() {
    let mut t = open_report();
    t.reply(Reply::TimeReport(Some(vec![
        report_row("r1", "t1", "Brief", "2026-10-12", 3000.0),
        report_row("r2", "t2", "Design", "2026-10-13", 1800.0),
    ])));
    assert_eq!(t.time.report.as_ref().unwrap().total(), "1h 20m");
    t.act(|t| t.time.toggle_round());
    assert_eq!(
        t.time.report.as_ref().unwrap().total(),
        "1h 30m",
        "rounded up per line"
    );
    t.act(|t| t.time.set_group(ReportGroupBy::Day));
    let shaped = t.time.report.as_ref().unwrap().shaped();
    assert!(
        shaped.sections.iter().any(|s| s.key == "2026-10-12"),
        "a section per day"
    );
    t.act(|t| t.time.export_csv(&mut t.out));
    match times(&mut t).pop() {
        Some(TimeIntent::Export { csv, file_name }) => {
            assert!(csv.contains("Brief") && csv.contains("Design"), "{csv}");
            assert_eq!(file_name, "time-report.csv");
        }
        other => panic!("expected an export, got {other:?}"),
    }
}

// ── old `time_report_parity.rs`: the sheet's words ──

#[test]
fn the_report_says_reacts_header_toolbar_and_footer() {
    let mut t = open_report();
    t.reply(Reply::TimeReport(Some(vec![row(json!({}))])));
    let r = t.time.report.as_ref().unwrap();
    assert_eq!(report::TITLE, "Time report");
    assert_eq!(r.description(), "Website · Oct 1 – Oct 31");
    assert_eq!(r.period.label(), "This month");
    assert_eq!(r.group_value(), "task");
    assert_eq!(report::ROUND, "Round to 15 min");
    assert_eq!(r.footer_total(), "Total 1h 35m");
    assert_eq!(r.total(), "1h 35m");
    assert!(r.has_lines(), "Export PDF is on");
}

#[test]
fn the_round_switch_rounds_the_total_up_to_quarters() {
    let mut t = open_report();
    t.reply(Reply::TimeReport(Some(vec![row(json!({}))])));
    t.act(|t| t.time.toggle_round());
    assert_eq!(
        t.time.report.as_ref().unwrap().footer_total(),
        "Total 1h 45m"
    );
}

#[test]
fn a_period_is_asked_of_the_owner() {
    let mut t = open_report();
    t.act(|t| {
        t.time
            .pick_period(ReportPeriod::LastWeek, &t.ctx, &mut t.out)
    });
    assert_eq!(times(&mut t), [TimeIntent::Period(ReportPeriod::LastWeek)]);
    let r = t.time.report.as_ref().unwrap();
    assert_eq!(r.period.label(), "Last week");
    assert_eq!(r.project_id, "p1", "the app reads this project's rows");
}

#[test]
fn a_failed_report_says_so() {
    let mut t = open_report();
    t.reply(Reply::TimeReport(None));
    let r = t.time.report.as_ref().unwrap();
    assert!(r.failed && !r.has_lines());
    assert_eq!(report::FAILED, "Couldn't load the report");
}
