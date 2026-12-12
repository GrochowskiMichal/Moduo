//! TV-D14 contract: "Add time…", the time report and getting a list out, one to one from
//! \`apps/app/src/features/tasks/time-report.test.ts\` (all 21): the quick line's length, day and
//! note, an entry edit that sends only what changed, how an entry reads, the report's sums,
//! rounding, people and sections, its spreadsheet-safe CSV, the report periods (with the saved
//! zone, MOD-110), and Copy as text / Export view as CSV.
//!
//! The TS runs in the device's zone; these run in UTC, so "local midnight" is UTC midnight.
//!
//! The trap: a period starts from the saved zone's day, never the device's or UTC's.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use jiff::{Timestamp, ZonedDateTime};
use moduo_contracts::model::Task;
use moduo_contracts::rows::{TaskTimeEntryRow, TimeReportRow};
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_core::time_report::{
    csv_cell, custom_range_problem, entry_edit_change, entry_edit_line, entry_line,
    parse_time_entry, project_overview_text, range_label, report_csv, report_file_name,
    report_range, round_up_to_quarter, shape_time_report, tasks_as_csv, tasks_as_text, EntryEdit,
    ListExportContext, OverviewExtra, ParsedTimeEntry, ProjectFacts, ProjectOverview,
    ReportGroupBy, ReportPeriod, ReportRange,
};
use moduo_tasks_core::{make_task, NewTask};

// Thursday Oct 8 2026, 15:00.
fn thu() -> ZonedDateTime {
    date(2026, 10, 8)
        .at(15, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
}

fn parsed(minutes: i64, day: &str, note: Option<&str>) -> Option<ParsedTimeEntry> {
    Some(ParsedTimeEntry {
        minutes,
        day: day.into(),
        note: note.map(Into::into),
    })
}

fn range(from: &str, to: &str) -> ReportRange {
    ReportRange {
        from: from.into(),
        to: to.into(),
    }
}

// "Add time…" reads one quick line (AC6.1)

#[test]
fn two_hours_yesterday_with_a_note() {
    assert_eq!(
        parse_time_entry("2h yesterday call with Anna", &thu()),
        parsed(120, "2026-10-07", Some("call with Anna"))
    );
}

#[test]
fn the_day_is_optional_and_so_is_the_note() {
    assert_eq!(
        parse_time_entry("45m", &thu()),
        parsed(45, "2026-10-08", None)
    );
    assert_eq!(
        parse_time_entry("1h 30m · Kickoff", &thu()),
        parsed(90, "2026-10-08", Some("Kickoff"))
    );
}

#[test]
fn a_weekday_is_the_last_one_a_date_is_taken_as_it_is() {
    let day = |s: &str| parse_time_entry(s, &thu()).map(|p| p.day);
    assert_eq!(day("1h mon").as_deref(), Some("2026-10-05"));
    assert_eq!(day("1h thursday").as_deref(), Some("2026-10-08"));
    assert_eq!(
        parse_time_entry("30m 2026-10-01 audit", &thu()),
        parsed(30, "2026-10-01", Some("audit"))
    );
}

#[test]
fn needs_a_length_of_up_to_24_hours_never_a_day_ahead() {
    assert_eq!(parse_time_entry("call with Anna", &thu()), None);
    assert_eq!(parse_time_entry("25h", &thu()), None);
    assert_eq!(parse_time_entry("0m", &thu()), None);
    assert_eq!(parse_time_entry("1h 2026-10-09", &thu()), None);
}

// Editing an entry sends only what changed

fn focus_entry() -> TaskTimeEntryRow {
    TaskTimeEntryRow {
        id: "f1".into(),
        task_id: "t1".into(),
        kind: "focus".into(),
        seconds: 90.0,
        started_at: Some("2026-10-08T08:00:00Z".into()),
        ended_at: Some("2026-10-08T08:01:30Z".into()),
        entry_on: None,
        note: None,
        reason: None,
        run_id: None,
        created_at: "2026-10-08T08:01:30Z".into(),
    }
}

fn logged_entry() -> TaskTimeEntryRow {
    TaskTimeEntryRow {
        id: "m1".into(),
        kind: "manual".into(),
        seconds: 7200.0,
        started_at: None,
        ended_at: None,
        entry_on: Some("2026-10-07".into()),
        note: Some("Call".into()),
        ..focus_entry()
    }
}

fn note(s: &str) -> Option<EntryEdit> {
    Some(EntryEdit {
        note: Some(s.into()),
        ..EntryEdit::default()
    })
}

#[test]
fn a_note_on_a_focus_stretch_keeps_its_seconds_and_its_weekday_words() {
    let focus = focus_entry();
    assert_eq!(entry_edit_line(&focus, &TimeZone::UTC), "2m");
    assert_eq!(
        entry_edit_change(&focus, "2m monday standup", &thu()),
        note("monday standup")
    );
    assert_eq!(
        entry_edit_change(&focus, "2m", &thu()),
        Some(EntryEdit::default())
    );
    assert_eq!(
        entry_edit_change(&focus, "25m", &thu()),
        Some(EntryEdit {
            seconds: Some(1500),
            ..EntryEdit::default()
        })
    );
}

#[test]
fn a_focus_stretch_under_a_minute_can_still_take_a_note() {
    let short = TaskTimeEntryRow {
        seconds: 20.0,
        ..focus_entry()
    };
    assert_eq!(entry_edit_line(&short, &TimeZone::UTC), "0m");
    assert_eq!(
        entry_edit_change(&short, "0m quick check", &thu()),
        note("quick check")
    );
}

#[test]
fn a_logged_entry_changes_its_length_day_and_note_one_by_one() {
    let logged = logged_entry();
    assert_eq!(
        entry_edit_line(&logged, &TimeZone::UTC),
        "2h 2026-10-07 Call"
    );
    assert_eq!(
        entry_edit_change(&logged, "2h 2026-10-07 Call", &thu()),
        Some(EntryEdit::default())
    );
    assert_eq!(
        entry_edit_change(&logged, "2h mon Call", &thu()),
        Some(EntryEdit {
            on: Some("2026-10-05".into()),
            ..EntryEdit::default()
        })
    );
    assert_eq!(
        entry_edit_change(&logged, "1h 2026-10-07", &thu()),
        Some(EntryEdit {
            seconds: Some(3600),
            note: Some(String::new()),
            ..EntryEdit::default()
        })
    );
    assert_eq!(entry_edit_change(&logged, "call", &thu()), None);
}

// Your entries read as what they are

#[test]
fn logged_and_focus_entries_can_change_adjustments_and_give_backs_cant() {
    let base = TaskTimeEntryRow {
        id: "e1".into(),
        created_at: "2026-10-08T09:00:00Z".into(),
        ..logged_entry()
    };
    let line = entry_line(&base, &thu());
    assert_eq!(
        (
            line.day.as_str(),
            line.length.as_str(),
            line.label,
            line.editable
        ),
        ("Yesterday", "2h", "Logged", true)
    );
    let focus = TaskTimeEntryRow {
        kind: "focus".into(),
        entry_on: None,
        started_at: Some("2026-10-08T08:00:00Z".into()),
        ..base.clone()
    };
    let line = entry_line(&focus, &thu());
    assert_eq!((line.label, line.editable), ("Focus", true));
    let give_back = TaskTimeEntryRow {
        kind: "adjustment".into(),
        seconds: -180.0,
        reason: Some("give_back".into()),
        ..base
    };
    let line = entry_line(&give_back, &thu());
    assert_eq!(line.label, "Given back");
    assert_eq!(line.length, "−3m");
    assert_eq!(line.note.as_deref(), Some("Counted on two devices at once"));
    assert!(!line.editable);
}

// The report (AC6.2, AC6.3)

fn row() -> TimeReportRow {
    TimeReportRow {
        entry_id: "e".into(),
        task_id: "t1".into(),
        task_title: "Design the logo".into(),
        project_id: Some("p1".into()),
        project_name: Some("Acme".into()),
        project_is_inbox: Some(false),
        user_id: "me".into(),
        is_mine: true,
        entry_day: "2026-10-06".into(),
        seconds: 3600.0,
        kind: "manual".into(),
        reason: None,
        note: None,
    }
}

fn name_of(id: &str) -> String {
    match id {
        "me" => "Maciej Grzywacz",
        "anna" => "Anna Nowak",
        _ => "Former member",
    }
    .into()
}

fn brief(seconds: f64) -> TimeReportRow {
    TimeReportRow {
        task_id: "t2".into(),
        task_title: "Brief".into(),
        seconds,
        ..row()
    }
}

#[test]
fn sums_by_task_nets_a_give_back_out_never_shows_a_line_below_zero() {
    let report = shape_time_report(
        &[
            TimeReportRow {
                note: Some("Sketches".into()),
                ..row()
            },
            TimeReportRow {
                seconds: 1800.0,
                entry_day: "2026-10-07".into(),
                note: Some("Sketches".into()),
                ..row()
            },
            TimeReportRow {
                seconds: -600.0,
                kind: "adjustment".into(),
                reason: Some("give_back".into()),
                ..row()
            },
            brief(-60.0),
        ],
        ReportGroupBy::Task,
        false,
        &name_of,
    );
    assert_eq!(report.sections.len(), 1);
    let lines = &report.sections[0].lines;
    assert_eq!(lines.len(), 1);
    assert_eq!(
        (
            lines[0].title.as_str(),
            lines[0].seconds,
            lines[0].notes.clone()
        ),
        ("Design the logo", 4800, vec!["Sketches".to_string()])
    );
    assert_eq!(report.total_seconds, 4800);
    assert!(!report.show_people);
}

#[test]
fn by_day_each_day_its_own_section_in_order() {
    let report = shape_time_report(
        &[
            TimeReportRow {
                entry_day: "2026-10-07".into(),
                ..row()
            },
            TimeReportRow {
                entry_day: "2026-10-06".into(),
                seconds: 900.0,
                ..row()
            },
        ],
        ReportGroupBy::Day,
        false,
        &name_of,
    );
    let sections: Vec<_> = report
        .sections
        .iter()
        .map(|s| (s.key.as_str(), s.seconds))
        .collect();
    assert_eq!(sections, [("2026-10-06", 900), ("2026-10-07", 3600)]);
    assert_eq!(report.sections[0].label, "Tue, Oct 6");
}

#[test]
fn rounds_each_line_up_to_the_quarter_hour_when_asked_the_total_is_their_sum() {
    assert_eq!(round_up_to_quarter(0), 0);
    assert_eq!(round_up_to_quarter(60), 900);
    assert_eq!(round_up_to_quarter(900), 900);
    let report = shape_time_report(
        &[
            TimeReportRow {
                seconds: 600.0,
                ..row()
            },
            brief(1000.0),
        ],
        ReportGroupBy::Task,
        true,
        &name_of,
    );
    let secs: Vec<_> = report.sections[0].lines.iter().map(|l| l.seconds).collect();
    assert_eq!(secs, [1800, 900]);
    assert_eq!(report.total_seconds, 2700);
}

#[test]
fn says_whose_time_it_is_once_a_teammate_shares_theirs() {
    let report = shape_time_report(
        &[
            row(),
            TimeReportRow {
                user_id: "anna".into(),
                is_mine: false,
                seconds: 1800.0,
                ..row()
            },
        ],
        ReportGroupBy::Task,
        false,
        &name_of,
    );
    assert!(report.show_people);
    let lines: Vec<_> = report.sections[0]
        .lines
        .iter()
        .map(|l| (l.person.clone().unwrap_or_default(), l.seconds))
        .collect();
    assert_eq!(
        lines,
        [
            ("Anna Nowak".to_string(), 1800),
            ("Maciej Grzywacz".to_string(), 3600)
        ]
    );
}

#[test]
fn names_a_project_the_reader_cant_see_only_as_a_private_one() {
    let report = shape_time_report(
        &[TimeReportRow {
            project_name: None,
            project_id: Some("p9".into()),
            ..row()
        }],
        ReportGroupBy::Task,
        false,
        &name_of,
    );
    assert_eq!(report.sections[0].label, "Private project");
}

#[test]
fn exports_the_same_lines_as_csv_spreadsheet_safe() {
    let report = shape_time_report(
        &[TimeReportRow {
            task_title: "=HYPERLINK(\"x\")".into(),
            note: Some("a, b".into()),
            ..row()
        }],
        ReportGroupBy::Task,
        false,
        &name_of,
    );
    let csv = report_csv(&report, ReportGroupBy::Task);
    assert_eq!(
        csv.split("\r\n").collect::<Vec<_>>(),
        [
            "Project,Task,Hours,Duration,Notes",
            "Acme,\"'=HYPERLINK(\"\"x\"\")\",1.00,1h,\"a, b\"",
            "Total,,1.00,1h,",
            "",
        ]
    );
    assert_eq!(csv_cell("-2"), "'-2");
    assert_eq!(csv_cell("@me"), "'@me");
    assert_eq!(
        report_file_name("Acme Inc.", &range("2026-10-01", "2026-10-31"), "csv"),
        "time-report-acme-inc-2026-10-01-2026-10-31.csv"
    );
}

#[test]
fn picked_dates_the_report_cant_take_say_why() {
    assert_eq!(
        custom_range_problem(&range("2026-10-01", "2026-10-31")),
        None
    );
    assert!(custom_range_problem(&range("2026-10-31", "2026-10-01"))
        .unwrap()
        .contains("comes after"));
    assert!(custom_range_problem(&range("2025-01-01", "2026-10-01"))
        .unwrap()
        .contains("up to a year"));
}

#[test]
fn periods_follow_the_week_start() {
    let r = |id, ws| report_range(id, &thu(), ws, None, None);
    assert_eq!(
        r(ReportPeriod::ThisWeek, 1),
        range("2026-10-05", "2026-10-11")
    );
    assert_eq!(
        r(ReportPeriod::ThisWeek, 0),
        range("2026-10-04", "2026-10-10")
    );
    assert_eq!(
        r(ReportPeriod::LastWeek, 1),
        range("2026-09-28", "2026-10-04")
    );
    assert_eq!(
        r(ReportPeriod::ThisMonth, 1),
        range("2026-10-01", "2026-10-31")
    );
    assert_eq!(
        r(ReportPeriod::LastMonth, 1),
        range("2026-09-01", "2026-09-30")
    );
    assert_eq!(
        r(ReportPeriod::Last30, 1),
        range("2026-09-09", "2026-10-08")
    );
    assert_eq!(
        range_label(&range("2026-10-05", "2026-10-11"), &thu()),
        "Oct 5 – Oct 11"
    );
}

#[test]
fn with_the_saved_zone_periods_start_from_that_zones_day_whatever_the_devices() {
    // 23:30 UTC on Saturday Oct 31 is already Sunday Nov 1 in Auckland and
    // still Oct 31 in Los Angeles.
    let at = "2026-10-31T23:30:00.000Z"
        .parse::<Timestamp>()
        .unwrap()
        .to_zoned_datetime(TimeZone::UTC);
    let tz = |name: &str| TimeZone::get(name).unwrap();
    let r = |id, ws, zone: &str| report_range(id, &at, ws, None, Some(&tz(zone)));
    let akl = "Pacific/Auckland";
    assert_eq!(
        r(ReportPeriod::ThisMonth, 1, akl),
        range("2026-11-01", "2026-11-30")
    );
    assert_eq!(
        r(ReportPeriod::LastMonth, 1, akl),
        range("2026-10-01", "2026-10-31")
    );
    assert_eq!(
        r(ReportPeriod::ThisMonth, 1, "America/Los_Angeles"),
        range("2026-10-01", "2026-10-31")
    );
    assert_eq!(
        r(ReportPeriod::ThisMonth, 1, "UTC"),
        range("2026-10-01", "2026-10-31")
    );
    // Sunday ends a Monday week and starts a Sunday one.
    assert_eq!(
        r(ReportPeriod::ThisWeek, 1, akl),
        range("2026-10-26", "2026-11-01")
    );
    assert_eq!(
        r(ReportPeriod::ThisWeek, 0, akl),
        range("2026-11-01", "2026-11-07")
    );
    assert_eq!(
        r(ReportPeriod::Last30, 1, akl),
        range("2026-10-03", "2026-11-01")
    );
}

// Getting a list out (default f)

fn task(id: &str) -> Task {
    let mut t = make_task(
        NewTask {
            workspace_id: "w1".into(),
            bucket_id: "p1".into(),
            title: id.into(),
            position: id.into(),
            ..NewTask::default()
        },
        &TimeZone::UTC,
    );
    t.id = id.into();
    t
}

fn project_name(id: &str) -> String {
    if id == "p1" {
        "Acme"
    } else {
        "Private project"
    }
    .into()
}

fn assignee_name(id: Option<&str>) -> Option<String> {
    (id == Some("u1")).then(|| "Anna".into())
}

fn handle_of(t: &Task) -> Option<String> {
    t.number.map(|n| format!("MOD-{n}"))
}

fn ctx() -> ListExportContext<'static> {
    ListExportContext {
        project_name: &project_name,
        assignee_name: &assignee_name,
        status_name: None,
        handle_of: Some(&handle_of),
        now: thu(),
    }
}

#[test]
fn copy_as_text_pastes_cleanly_subtasks_under_their_parent() {
    let parent = Task {
        number: Some(7),
        assignee_id: Some("u1".into()),
        due_date: Some("2026-10-16T00:00:00.000Z".into()),
        ..task("Send the quote")
    };
    let child = Task {
        parent_id: Some(parent.id.clone()),
        status: TaskStatus::Done,
        ..task("Draft numbers")
    };
    assert_eq!(
        tasks_as_text(&[parent, child].map(Arc::new), &ctx(), Some("Acme")),
        [
            "Acme",
            "",
            "- [ ] Send the quote (MOD-7) · due Oct 16 · Anna",
            "  - [x] Draft numbers",
        ]
        .join("\n")
    );
}

#[test]
fn export_view_as_csv_has_one_row_per_task() {
    let csv = tasks_as_csv(
        &[Task {
            number: Some(1),
            ..task("A, the first")
        }]
        .map(Arc::new),
        &ctx(),
    );
    let lines: Vec<_> = csv.split("\r\n").collect();
    assert_eq!(
        lines[0],
        "ID,Title,Status,Project,Parent,Assignee,Due,Priority,Estimate,Tracked hours,Created,Completed"
    );
    assert!(lines[1].starts_with("MOD-1,\"A, the first\",To do,Acme,"));
}

#[test]
fn a_project_overview_copies_its_state_progress_and_open_tasks() {
    let text = project_overview_text(
        &ProjectOverview {
            name: "Acme".into(),
            status: Some("active".into()),
            starts_on: Some("2026-10-01".into()),
            target_on: Some("2026-10-31".into()),
        },
        ProjectFacts {
            done: 3,
            total: 5,
            open: 2,
        },
        &[task("Open one")].map(Arc::new),
        &ctx(),
        None,
    );
    assert_eq!(
        text,
        [
            "Acme",
            "Active · Oct 1 → Oct 31",
            "3 of 5 done · 2 open",
            "",
            "- [ ] Open one"
        ]
        .join("\n")
    );
}

#[test]
fn with_its_description_and_done_this_month() {
    let text = project_overview_text(
        &ProjectOverview {
            name: "Acme".into(),
            status: Some("done".into()),
            starts_on: None,
            target_on: None,
        },
        ProjectFacts {
            done: 5,
            total: 5,
            open: 0,
        },
        &[],
        &ctx(),
        Some(&OverviewExtra {
            description: Some("Rebrand for the spring launch.\n".into()),
            done_this_month: Some("Done this month · 14 · 22h".into()),
        }),
    );
    assert_eq!(
        text,
        [
            "Acme",
            "Done",
            "5 of 5 done · 0 open",
            "Done this month · 14 · 22h",
            "",
            "Rebrand for the spring launch.",
        ]
        .join("\n")
    );
}
