//! NT-36 contract: Upcoming, one to one from `apps/app/src/features/tasks/upcoming.test.ts` (all 10): its
//! coverage rule, its one Date grouping (Earlier · Today · Tomorrow · five day names · Later, the
//! seven days always there), one row per task at its next session or due date, "missed 2:00 PM",
//! the day headers' load line and the move-to-another-day writes.
//!
//! The TS runs in the device's zone; these run in UTC, so "local midnight" is UTC midnight.
//!
//! The trap: the buckets follow the device's day, so at midnight they shift.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use jiff::ZonedDateTime;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::{PriorityLevel, TaskStatus, TaskStatusCategory};
use moduo_tasks_core::upcoming::{
    drop_day_for, in_upcoming, is_missed_session, move_to_day, order_upcoming, shift_day,
    still_moved, upcoming_accepts, upcoming_groups, upcoming_header_line, upcoming_when, DropDay,
    UpcomingCoverage, UpcomingMove,
};

const ME: &str = "me";

// Wednesday, Oct 14 2026, 10:00.
fn now() -> ZonedDateTime {
    date(2026, 10, 14)
        .at(10, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
}

fn at(day: i8, h: i8, m: i8) -> String {
    format!("2026-10-{day:02}T{h:02}:{m:02}:00.000Z")
}

fn d(day: i8) -> Option<String> {
    Some(at(day, 0, 0))
}

fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "p1".into(),
        title: id.into(),
        position: id.into(),
        creator_id: ME.into(),
        assignee_id: Some(ME.into()),
        status_category: Some(TaskStatusCategory::Todo),
        ..Task::default()
    }
}

fn due(id: &str, day: i8) -> Task {
    Task {
        due_date: d(day),
        ..task(id)
    }
}

fn done(t: Task) -> Task {
    Task {
        status: TaskStatus::Done,
        status_category: Some(TaskStatusCategory::Done),
        ..t
    }
}

fn coverage() -> UpcomingCoverage {
    UpcomingCoverage {
        me: Some(ME.into()),
        my_teams: vec!["design".into()],
    }
}

fn arcs(tasks: Vec<Task>) -> Vec<Arc<Task>> {
    tasks.into_iter().map(Arc::new).collect()
}

fn ids(list: &[Arc<Task>]) -> Vec<&str> {
    list.iter().map(|t| t.id.as_str()).collect()
}

#[test]
fn covers_your_dated_work_and_unassigned_work_minus_other_teams_and_backlog() {
    let all = vec![
        due("mine", 15),
        Task {
            assignee_id: None,
            ..due("unassigned", 15)
        },
        Task {
            assignee_id: None,
            team_id: Some(Some("design".into())),
            ..due("ours", 15)
        },
        Task {
            assignee_id: None,
            team_id: Some(Some("dev".into())),
            ..due("theirs", 15)
        },
        Task {
            assignee_id: Some("mike".into()),
            ..due("someone", 15)
        },
        task("dateless"),
        Task {
            status_category: Some(TaskStatusCategory::Backlog),
            ..due("parked", 15)
        },
        Task {
            status: TaskStatus::Archived,
            status_category: Some(TaskStatusCategory::WontDo),
            ..due("wont", 15)
        },
        done(due("doneToday", 14)),
        done(due("doneEarlier", 10)),
    ];
    let shown: Vec<Task> = all
        .into_iter()
        .filter(|t| in_upcoming(t, &coverage(), &now()))
        .collect();
    assert_eq!(
        ids(&arcs(shown)),
        vec!["mine", "unassigned", "ours", "doneToday"]
    );
}

#[test]
fn groups_earlier_today_tomorrow_five_day_names_later_the_seven_days_always() {
    let next_month = Task {
        due_date: Some("2026-11-07T00:00:00.000Z".into()),
        ..task("nextMonth")
    };
    let groups = upcoming_groups(
        &[
            due("late", 12),
            due("today", 14),
            due("sat", 17),
            next_month,
        ]
        .map(Arc::new),
        &now(),
    );
    let keys: Vec<&str> = groups.iter().map(|g| g.key).collect();
    assert_eq!(
        keys,
        vec!["earlier", "today", "tomorrow", "day2", "day3", "day4", "day5", "day6", "later"]
    );
    let labels: Vec<&str> = groups.iter().map(|g| g.label.as_str()).collect();
    assert_eq!(
        labels,
        vec!["Earlier", "Today", "Tomorrow", "Fri", "Sat", "Sun", "Mon", "Tue", "Later"]
    );
    let sat = groups.iter().find(|g| g.key == "day3").unwrap();
    assert_eq!(ids(&sat.tasks), vec!["sat"]);
    let only: Vec<&str> = upcoming_groups(&[due("t", 15)].map(Arc::new), &now())
        .iter()
        .map(|g| g.key)
        .collect();
    assert_eq!(
        only,
        vec!["today", "tomorrow", "day2", "day3", "day4", "day5", "day6"]
    );
}

#[test]
fn places_a_row_at_its_next_session_or_due_date_whichever_comes_first() {
    let session_first = Task {
        scheduled_at: Some(at(15, 9, 0)),
        due_date: d(17),
        ..task("a")
    };
    let due_first = Task {
        scheduled_at: Some(at(19, 9, 0)),
        due_date: d(16),
        ..task("b")
    };
    let groups = upcoming_groups(&[session_first, due_first].map(Arc::new), &now());
    let where_ = |id: &str| {
        groups
            .iter()
            .find(|g| g.tasks.iter().any(|t| t.id == id))
            .map(|g| g.key)
    };
    assert_eq!(where_("a"), Some("tomorrow"));
    assert_eq!(where_("b"), Some("day2"));
    assert_eq!(groups.iter().map(|g| g.tasks.len()).sum::<usize>(), 2);
}

#[test]
fn a_session_that_ended_with_the_task_open_reads_missed_a_passed_due_date_reads_late() {
    let missed = Task {
        scheduled_at: Some(at(13, 14, 0)),
        duration_minutes: Some(30),
        ..task("m")
    };
    assert!(is_missed_session(&missed, &now()));
    assert_eq!(
        upcoming_when(&missed, &now()).as_deref(),
        Some("missed Yesterday, 2:00 PM")
    );
    let missed_today = Task {
        scheduled_at: Some(at(14, 8, 0)),
        duration_minutes: Some(60),
        ..task("mt")
    };
    assert_eq!(
        upcoming_when(&missed_today, &now()).as_deref(),
        Some("missed 8:00 AM")
    );
    let running = Task {
        scheduled_at: Some(at(14, 9, 30)),
        duration_minutes: Some(60),
        ..task("r")
    };
    assert!(!is_missed_session(&running, &now()));
    assert_eq!(
        upcoming_when(&running, &now()).as_deref(),
        Some("9:30 AM · 1h")
    );
    let late = due("l", 8);
    assert_eq!(
        upcoming_when(&late, &now()).as_deref(),
        Some("Oct 8 · late")
    );
    assert_eq!(
        upcoming_groups(&[missed, late].map(Arc::new), &now())[0].key,
        "earlier"
    );
}

#[test]
fn a_row_inside_a_day_shows_only_its_time_later_shows_the_day() {
    assert_eq!(
        upcoming_when(&due("d", 15), &now()).as_deref(),
        Some("due Tomorrow")
    );
    let timed = Task {
        due_time: Some("17:00:00".into()),
        ..due("t", 16)
    };
    assert_eq!(
        upcoming_when(&timed, &now()).as_deref(),
        Some("due 5:00 PM")
    );
    let later = Task {
        due_date: Some("2026-11-07T00:00:00.000Z".into()),
        ..task("n")
    };
    assert_eq!(upcoming_when(&later, &now()).as_deref(), Some("due Nov 7"));
}

#[test]
fn day_headers_carry_the_days_load_the_estimate_only_when_there_is_one() {
    let tomorrow = arcs(vec![
        Task {
            estimate_minutes: Some(Some(90)),
            ..due("x", 15)
        },
        Task {
            scheduled_at: Some(at(15, 9, 0)),
            duration_minutes: Some(60),
            ..task("y")
        },
        done(Task {
            estimate_minutes: Some(Some(30)),
            ..due("z", 15)
        }),
    ]);
    assert_eq!(
        upcoming_header_line("tomorrow", &tomorrow, &now()).as_deref(),
        Some("· Thu, Oct 15 · 2 · ~2h 30m")
    );
    assert_eq!(
        upcoming_header_line("day2", &[due("w", 16)].map(Arc::new), &now()).as_deref(),
        Some("· Oct 16 · 1")
    );
    assert_eq!(
        upcoming_header_line("day3", &[], &now()).as_deref(),
        Some("· Oct 17")
    );
    assert_eq!(upcoming_header_line("earlier", &[], &now()), None);
}

#[test]
fn within_a_day_timed_first_then_priority_then_the_sidebars_project_order() {
    let rank = |id: &str| if id == "p1" { 0 } else { 1 };
    let ordered = order_upcoming(
        &[
            Task {
                bucket_id: "p2".into(),
                ..due("plain-p2", 15)
            },
            due("plain-p1", 15),
            Task {
                priority: Some(PriorityLevel::High),
                bucket_id: "p2".into(),
                ..due("high", 15)
            },
            Task {
                scheduled_at: Some(at(15, 11, 0)),
                ..task("at-11")
            },
            Task {
                scheduled_at: Some(at(15, 9, 0)),
                ..task("at-9")
            },
            due("today", 14),
        ]
        .map(Arc::new),
        &now(),
        rank,
    );
    assert_eq!(
        ids(&ordered),
        vec!["today", "at-9", "at-11", "high", "plain-p1", "plain-p2"]
    );
}

#[test]
fn moving_to_another_day_moves_the_due_date_or_the_session_keeping_its_time() {
    let tz = TimeZone::UTC;
    let d15 = due("due", 15);
    assert_eq!(
        move_to_day(&d15, "2026-10-17", &tz),
        Some(UpcomingMove::Due {
            due_date: at(17, 0, 0),
            day: "2026-10-17".into()
        })
    );
    let session = Task {
        scheduled_at: Some(at(15, 9, 30)),
        duration_minutes: Some(45),
        ..task("s")
    };
    assert_eq!(
        move_to_day(&session, "2026-10-19", &tz),
        Some(UpcomingMove::Session {
            scheduled_at: at(19, 9, 30),
            day: "2026-10-19".into()
        })
    );
    assert_eq!(move_to_day(&d15, "2026-10-15", &tz), None);
    assert_eq!(shift_day("2026-10-31", 1), "2026-11-01");
}

#[test]
fn a_moves_undo_checks_the_row_still_stands_where_it_went_as_a_moment() {
    let tz = TimeZone::UTC;
    let session = Task {
        scheduled_at: Some(at(15, 9, 30)),
        duration_minutes: Some(45),
        ..task("s")
    };
    let mv = move_to_day(&session, "2026-10-19", &tz).unwrap();
    let from_server = at(19, 9, 30).replace(".000Z", "+00:00");
    let now_row = Task {
        scheduled_at: Some(from_server),
        ..task("s")
    };
    assert!(still_moved(Some(&now_row), &mv));
    let again = Task {
        scheduled_at: Some(at(20, 9, 30)),
        ..task("s")
    };
    assert!(!still_moved(Some(&again), &mv));
    let dmv = move_to_day(&due("d", 15), "2026-10-17", &tz).unwrap();
    assert!(still_moved(Some(&due("d", 17)), &dmv));
    assert!(!still_moved(None, &dmv));
}

#[test]
fn drops_earlier_takes_nothing_later_opens_the_picker_a_day_its_date() {
    let d15 = due("due", 15);
    assert_eq!(drop_day_for("earlier", &now()), None);
    assert_eq!(drop_day_for("later", &now()), Some(DropDay::Pick));
    assert_eq!(
        drop_day_for("day3", &now()),
        Some(DropDay::Day("2026-10-17".into()))
    );
    assert!(!upcoming_accepts("earlier", &d15, &now()));
    assert!(!upcoming_accepts("tomorrow", &d15, &now()));
    assert!(upcoming_accepts("day3", &d15, &now()));
    assert!(upcoming_accepts("later", &d15, &now()));
}
