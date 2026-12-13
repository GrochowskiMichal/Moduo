//! NT-13 contract: the List row's columns, widths, drop order and cell words, ported one to one
//! from `apps/app/src/features/tasks/row-layout.test.ts` (26 cases; `waitingLabelsOf` lives in
//! `apps/app/src/features/tasks/ui/row-facts.ts`, `formatAge` in `apps/app/src/lib/time-format.ts`).
//! The TS cases run in the test machine's local zone with `Intl`'s default (en-US, 12-hour)
//! words; here the clock is UTC and 12-hour, so the expected words are written out.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use jiff::ZonedDateTime;
use moduo_contracts::model::{Task, TaskWaitingEntry};
use moduo_contracts::vocab::{
    EnergyLevel, PriorityLevel, TaskStatus, TaskStatusCategory, TaskWaitingKind,
};
use moduo_tasks_core::is_late;
use moduo_tasks_ui::columns::{
    column_widths, fit_columns, RowColumns, RowColumnsContext, RowPreset, RowTexts, DEFAULT_CH_PX,
    DEFAULT_ROW_PROPERTIES,
};
use moduo_tasks_ui::words::{
    due_label, format_age, format_short_date, handle_label, project_label, row_date,
    waiting_labels_of, Clock, DateKind,
};

fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "b".into(),
        title: id.into(),
        position: id.into(),
        assignee_id: None,
        ..Task::default()
    }
}

/// The columns of these rows, each shared as the List shares them.
fn row_columns(rows: &[Task], ctx: &RowColumnsContext) -> RowColumns {
    let shared: Vec<Arc<Task>> = rows.iter().map(|t| Arc::new(t.to_owned_row())).collect();
    moduo_tasks_ui::columns::row_columns(&shared, ctx)
}

fn ctx() -> RowColumnsContext {
    RowColumnsContext {
        properties: DEFAULT_ROW_PROPERTIES
            .iter()
            .map(|s| s.to_string())
            .collect(),
        rows: RowPreset::Standard,
        detailed_columns: None,
        show_assignee: true,
        can_edit: true,
        is_queued: Box::new(|_| false),
        is_claimed: Box::new(|_| false),
        task_key: None,
        is_waiting: None,
        has_when: None,
    }
}

fn props(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
}

/// A local moment on the test clock (UTC), as the ISO instant a row stores.
fn iso(y: i16, m: i8, d: i8, h: i8) -> String {
    date(y, m, d)
        .at(h, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
        .timestamp()
        .to_string()
}

fn clock(y: i16, m: i8, d: i8, h: i8) -> Clock {
    let now: ZonedDateTime = date(y, m, d)
        .at(h, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap();
    Clock { now, hour12: true }
}

// ── rowColumns (U1-1) ──────────────────────────────────────────────────────

#[test]
fn collapses_every_property_column_thats_empty_on_all_rows() {
    let cols = row_columns(&[task("a"), task("b")], &ctx());
    assert!(!cols.priority && !cols.energy && !cols.date && !cols.assignee);
}

#[test]
fn shows_a_column_as_soon_as_one_row_has_a_value_for_it() {
    let cols = row_columns(
        &[
            Task {
                priority: Some(PriorityLevel::High),
                ..task("a")
            },
            Task {
                due_date: Some("2026-10-20T00:00:00.000Z".into()),
                ..task("b")
            },
            Task {
                assignee_id: Some("u1".into()),
                ..task("c")
            },
        ],
        &ctx(),
    );
    assert!(cols.priority && cols.date && cols.assignee);
}

#[test]
fn counts_a_scheduled_time_as_a_date_too() {
    let rows = [Task {
        scheduled_at: Some("2026-10-20T09:00:00.000Z".into()),
        ..task("a")
    }];
    assert!(row_columns(&rows, &ctx()).date);
}

#[test]
fn keeps_energy_off_by_default_and_shows_it_once_display_turns_it_on() {
    let rows = [Task {
        energy_level: Some(EnergyLevel::Low),
        ..task("a")
    }];
    assert!(!row_columns(&rows, &ctx()).energy);
    let on = RowColumnsContext {
        properties: props(&["priority", "date", "assignee", "energy"]),
        ..ctx()
    };
    assert!(row_columns(&rows, &on).energy);
}

#[test]
fn drops_a_column_display_turned_off_even_with_values() {
    let rows = [Task {
        priority: Some(PriorityLevel::High),
        due_date: Some("2026-10-20T00:00:00.000Z".into()),
        ..task("a")
    }];
    let cols = row_columns(
        &rows,
        &RowColumnsContext {
            properties: props(&["date"]),
            ..ctx()
        },
    );
    assert!(!cols.priority);
    assert!(cols.date);
}

#[test]
fn has_no_assignee_column_where_theres_nobody_to_tell_apart() {
    let rows = [Task {
        assignee_id: Some("u1".into()),
        ..task("a")
    }];
    let solo = RowColumnsContext {
        show_assignee: false,
        ..ctx()
    };
    assert!(!row_columns(&rows, &solo).assignee);
}

#[test]
fn an_editor_gets_the_queue_column_for_any_open_row_done_rows_cant_be_queued() {
    assert!(row_columns(&[task("a")], &ctx()).queue);
    let done = Task {
        status: TaskStatus::Done,
        ..task("a")
    };
    assert!(!row_columns(&[done], &ctx()).queue);
}

#[test]
fn read_only_the_queue_column_shows_only_when_something_is_queued_or_claimed() {
    let rows = [task("a"), task("b")];
    assert!(
        !row_columns(
            &rows,
            &RowColumnsContext {
                can_edit: false,
                ..ctx()
            }
        )
        .queue
    );
    let claimed = RowColumnsContext {
        can_edit: false,
        is_claimed: Box::new(|id| id == "b"),
        ..ctx()
    };
    assert!(row_columns(&rows, &claimed).queue);
}

#[test]
fn widens_the_queue_cell_only_when_some_row_is_in_my_queue_and_someone_elses() {
    let rows = [task("a"), task("b")];
    let mine = RowColumnsContext {
        is_queued: Box::new(|id| id == "a"),
        ..ctx()
    };
    assert!(!row_columns(&rows, &mine).queue_wide);
    let both = RowColumnsContext {
        is_queued: Box::new(|id| id == "a"),
        is_claimed: Box::new(|id| id == "a"),
        ..ctx()
    };
    assert!(row_columns(&rows, &both).queue_wide);
}

// ── formatShortDate ────────────────────────────────────────────────────────

#[test]
fn names_today_tomorrow_and_yesterday() {
    let now = clock(2026, 10, 9, 12); // Fri Oct 9 2026
    assert_eq!(format_short_date(&iso(2026, 10, 9, 8), &now), "Today");
    assert_eq!(format_short_date(&iso(2026, 10, 10, 0), &now), "Tomorrow");
    assert_eq!(format_short_date(&iso(2026, 10, 8, 0), &now), "Yesterday");
}

#[test]
fn uses_the_weekday_for_the_rest_of_the_coming_week_the_date_after_that() {
    let now = clock(2026, 10, 9, 12);
    assert_eq!(format_short_date(&iso(2026, 10, 15, 0), &now), "Thu");
    assert_eq!(format_short_date(&iso(2026, 10, 16, 0), &now), "Oct 16");
}

#[test]
fn never_uses_a_weekday_for_the_past() {
    let now = clock(2026, 10, 9, 12);
    assert_eq!(format_short_date(&iso(2026, 10, 5, 0), &now), "Oct 5");
}

#[test]
fn adds_the_year_outside_this_year() {
    let now = clock(2026, 10, 9, 12);
    assert_eq!(format_short_date(&iso(2027, 1, 5, 0), &now), "Jan 5, 2027");
}

// ── rowDate (U1-1: one date column) ────────────────────────────────────────

fn at(d: i8, h: i8) -> Option<String> {
    Some(iso(2026, 10, d, h))
}

#[test]
fn row_date_is_none_without_dates() {
    assert!(row_date(&task("a"), &clock(2026, 10, 9, 12)).is_none());
}

#[test]
fn shows_a_time_scheduled_for_today_as_the_time_with_no_drift_before_it() {
    let date = row_date(
        &Task {
            scheduled_at: at(9, 15),
            ..task("a")
        },
        &clock(2026, 10, 9, 12),
    )
    .expect("a date");
    assert_eq!(date.kind, DateKind::Scheduled);
    assert_eq!(date.label, "3:00 PM");
    assert!(!date.drifted);
}

#[test]
fn marks_a_passed_scheduled_time_on_an_open_task_as_drifted() {
    let now = clock(2026, 10, 9, 12);
    assert!(
        row_date(
            &Task {
                scheduled_at: at(8, 9),
                ..task("a")
            },
            &now
        )
        .unwrap()
        .drifted
    );
    let done = Task {
        scheduled_at: at(8, 9),
        status: TaskStatus::Done,
        ..task("a")
    };
    assert!(!row_date(&done, &now).unwrap().drifted);
}

#[test]
fn shows_whichever_date_comes_first_by_day_the_scheduled_time_wins_a_tie() {
    let now = clock(2026, 10, 9, 12);
    let due_first = Task {
        scheduled_at: at(14, 10),
        due_date: at(12, 0),
        ..task("a")
    };
    assert_eq!(row_date(&due_first, &now).unwrap().kind, DateKind::Due);
    let scheduled_first = Task {
        scheduled_at: at(10, 10),
        due_date: at(14, 0),
        ..task("a")
    };
    assert_eq!(
        row_date(&scheduled_first, &now).unwrap().kind,
        DateKind::Scheduled
    );
    let same_day = Task {
        scheduled_at: at(12, 10),
        due_date: at(12, 0),
        ..task("a")
    };
    assert_eq!(row_date(&same_day, &now).unwrap().kind, DateKind::Scheduled);
}

#[test]
fn says_a_passed_due_date_is_late_in_words_on_an_open_task_only() {
    let now = clock(2026, 10, 9, 12);
    let label = |t: Task| row_date(&t, &now).unwrap().label;
    assert!(label(Task {
        due_date: at(7, 0),
        ..task("a")
    })
    .ends_with(" · late"));
    assert!(due_label(
        &Task {
            due_date: at(7, 0),
            ..task("a")
        },
        &now
    )
    .unwrap()
    .ends_with(" · late"));
    // Today and later aren't late; a finished task never is.
    assert!(!label(Task {
        due_date: at(9, 0),
        ..task("a")
    })
    .contains("late"));
    assert!(!label(Task {
        due_date: at(12, 0),
        ..task("a")
    })
    .contains("late"));
    let done = Task {
        due_date: at(7, 0),
        status: TaskStatus::Done,
        status_category: Some(TaskStatusCategory::Done),
        ..task("a")
    };
    assert!(!label(done.to_owned_row()).contains("late"));
    assert!(!due_label(&done, &now).unwrap().contains("late"));
    // A session shown first keeps its own words.
    assert!(!label(Task {
        scheduled_at: at(6, 10),
        due_date: at(7, 0),
        ..task("a")
    })
    .contains("late"));
}

#[test]
fn describes_both_dates_the_shown_one_first() {
    let now = clock(2026, 10, 9, 12);
    let shape = |d: &str, first: &str, second: &str| {
        let (a, b) = d.split_once(" · ").expect("two parts");
        assert!(
            a.starts_with(&format!("{first} ")) && a.len() > first.len() + 1,
            "{d}"
        );
        assert!(
            b.starts_with(&format!("{second} ")) && b.len() > second.len() + 1,
            "{d}"
        );
    };
    let scheduled = Task {
        scheduled_at: at(10, 10),
        due_date: at(14, 0),
        ..task("a")
    };
    shape(
        &row_date(&scheduled, &now).unwrap().description,
        "Scheduled",
        "Due",
    );
    let due = Task {
        scheduled_at: at(14, 10),
        due_date: at(12, 0),
        ..task("a")
    };
    shape(
        &row_date(&due, &now).unwrap().description,
        "Due",
        "Scheduled",
    );
}

// ── Detailed rows (TV-U10) ─────────────────────────────────────────────────

fn detailed() -> RowColumnsContext {
    RowColumnsContext {
        rows: RowPreset::Detailed,
        task_key: Some("MOD".into()),
        is_waiting: Some(Box::new(|id| id == "w")),
        ..ctx()
    }
}

#[test]
fn adds_handle_project_status_due_next_session_waiting_and_updated() {
    let cols = row_columns(
        &[
            Task {
                number: Some(7),
                due_date: Some("2026-10-20T00:00:00.000Z".into()),
                ..task("a")
            },
            Task {
                scheduled_at: Some("2026-10-21T09:00:00.000Z".into()),
                ..task("w")
            },
        ],
        &detailed(),
    );
    assert!(cols.handle && cols.project && cols.status && cols.due && cols.session);
    assert!(cols.waiting && cols.updated);
    // Detailed's two date columns replace Standard's one.
    assert!(!cols.date);
}

#[test]
fn needs_the_workspace_key_and_a_numbered_task_for_handles() {
    let numbered = [Task {
        number: Some(7),
        ..task("a")
    }];
    assert!(
        !row_columns(
            &numbered,
            &RowColumnsContext {
                task_key: None,
                ..detailed()
            }
        )
        .handle
    );
    assert!(!row_columns(&[task("a")], &detailed()).handle);
    assert_eq!(
        handle_label(Some("MOD"), Some(142)).as_deref(),
        Some("MOD-142")
    );
    assert_eq!(handle_label(None, Some(142)), None);
    assert_eq!(project_label("Acme", Some("Design")), "Acme › Design");
    assert_eq!(project_label("Acme", None), "Acme");
}

#[test]
fn sizes_each_column_to_its_widest_value_never_narrower_than_its_header() {
    let widths = column_widths(
        &[
            RowTexts {
                due: Some("Tomorrow".into()),
                status: Some("In review".into()),
                ..Default::default()
            },
            RowTexts {
                due: Some("Oct 16".into()),
                ..Default::default()
            },
        ],
        true,
    );
    // "Tomorrow" (8) + its room (1); "In review" (9) + the icon's room (3).
    assert_eq!(widths.due, 9);
    assert_eq!(widths.status, 12);
    // Nothing in view: the header label's width ("Updated").
    assert_eq!(widths.updated, 7);
    // A long project name stops growing the column (it wraps in its cell).
    let long = [RowTexts {
        project: Some("x".repeat(80)),
        ..Default::default()
    }];
    assert_eq!(column_widths(&long, false).project, 32);
}

#[test]
fn drops_whole_columns_in_order_as_the_centre_narrows() {
    let cols = row_columns(
        &[Task {
            number: Some(7),
            due_date: Some("2026-10-20T00:00:00.000Z".into()),
            scheduled_at: None,
            ..task("a")
        }],
        &detailed(),
    );
    let widths = column_widths(
        &[RowTexts {
            project: Some("Acme rebrand › Design".into()),
            status: Some("In review".into()),
            ..Default::default()
        }],
        true,
    );
    let wide = fit_columns(cols, &widths, 1600., RowPreset::Detailed, DEFAULT_CH_PX);
    assert_eq!(wide.hidden, 0);
    let narrow = fit_columns(cols, &widths, 460., RowPreset::Detailed, DEFAULT_CH_PX);
    assert!(narrow.hidden > 0);
    // Updated goes first; Due never goes.
    assert!(!narrow.updated);
    assert!(narrow.due);
    // Standard drops nothing.
    assert_eq!(
        fit_columns(cols, &widths, 300., RowPreset::Standard, DEFAULT_CH_PX),
        cols
    );
}

// ── The List's facts (TV-U10) ──────────────────────────────────────────────

#[test]
fn ages_read_short_now_minutes_hours_days_weeks_then_the_date() {
    let now = clock(2026, 10, 13, 12);
    let ago = |secs: i64| {
        now.now
            .timestamp()
            .checked_sub(jiff::SignedDuration::from_secs(secs))
            .unwrap()
            .to_string()
    };
    assert_eq!(format_age(&ago(10), &now), "now");
    assert_eq!(format_age(&ago(5 * 60), &now), "5m");
    assert_eq!(format_age(&ago(3 * 3_600), &now), "3h");
    assert_eq!(format_age(&ago(2 * 86_400), &now), "2d");
    assert_eq!(format_age(&ago(15 * 86_400), &now), "2w");
    assert_eq!(format_age(&ago(60 * 86_400), &now), "Aug 14");
}

#[test]
fn late_is_an_open_task_past_its_due_day_never_backlog_or_closed() {
    let tz = TimeZone::UTC;
    let due = |t: Task| Task {
        due_on: Some("2026-10-12".into()),
        ..t
    };
    assert!(is_late(&due(task("t")), "2026-10-13", &tz));
    assert!(!is_late(&due(task("t")), "2026-10-12", &tz));
    assert!(!is_late(
        &due(Task {
            status: TaskStatus::Done,
            ..task("t")
        }),
        "2026-10-13",
        &tz
    ));
    let backlog = Task {
        status_category: Some(TaskStatusCategory::Backlog),
        ..task("t")
    };
    assert!(!is_late(&due(backlog), "2026-10-13", &tz));
    assert!(!is_late(&task("t"), "2026-10-13", &tz));
}

#[test]
fn waiting_reads_on_anna_2d_the_earliest_first_with_plus_n_for_more() {
    let now = clock(2026, 10, 13, 12);
    let back = |secs: i64| {
        now.now
            .timestamp()
            .checked_sub(jiff::SignedDuration::from_secs(secs))
            .unwrap()
            .to_string()
    };
    let entry = |task: &str, kind, reference: Option<&str>, label: Option<&str>, since: String| {
        TaskWaitingEntry {
            id: format!("{task}-{since}"),
            workspace_id: "w".into(),
            task_id: task.into(),
            kind,
            reference: reference.map(Into::into),
            label: label.map(Into::into),
            since,
            created_by: None,
            updated_at: String::new(),
        }
    };
    let labels = waiting_labels_of(
        &[
            entry(
                "t1",
                TaskWaitingKind::Person,
                Some("u2"),
                None,
                back(2 * 86_400),
            ),
            entry(
                "t1",
                TaskWaitingKind::Text,
                None,
                Some("the printer"),
                back(3_600),
            ),
            entry("t2", TaskWaitingKind::Email, None, None, back(3_600)),
        ],
        |id| (id == "u2").then(|| "Anna".to_string()),
        &now,
    );
    assert_eq!(
        labels.get("t1").map(String::as_str),
        Some("on Anna +1 · 2d")
    );
    assert_eq!(
        labels.get("t2").map(String::as_str),
        Some("on a reply · 1h")
    );
}
