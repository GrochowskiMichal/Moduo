//! TV-F7 contract: the Focus screen's rules, one to one from
//! `apps/app/src/features/tasks/focus-screen.test.ts` (all 39): the Now card and Up next, project dividers, a move inside Up next as the
//! whole line-up, the Up next summary, the Per task pill, today's scheduled rows of the empty
//! state and the done line; TV-F8's meeting divider, Arrange by project, the along-the-way offer
//! and In flight.
//!
//! The TS runs in the device's zone; these run in UTC, so "local midnight" is UTC midnight.
//!
//! The trap: Now is the session's task wherever it sits, so a move inside Up next must keep Now's
//! place in the line-up while it places the moved task by its Up next neighbours.

use std::collections::HashSet;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use jiff::ZonedDateTime;
use moduo_contracts::model::{
    AgentSession, Task, TaskQueueEntry, TaskReminder, TaskSession, TaskWaitingEntry,
};
use moduo_contracts::vocab::{
    AgentSessionState, PriorityLevel, TaskReminderKind, TaskStatus, TaskStatusCategory,
    TaskWaitingKind,
};
use moduo_tasks_core::focus::*;
use moduo_tasks_core::queue::{apply_queue_moves, queue_move, queue_moves};

const ME: &str = "u-me";

fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "b1".into(),
        title: format!("Task {id}"),
        position: id.into(),
        ..Task::default()
    }
}

fn in_bucket(id: &str, bucket: &str) -> Task {
    Task {
        bucket_id: bucket.into(),
        ..task(id)
    }
}

fn est(t: Task, minutes: Option<i64>) -> Task {
    Task {
        estimate_minutes: Some(minutes),
        ..t
    }
}

fn done(t: Task) -> Task {
    Task {
        status: TaskStatus::Done,
        ..t
    }
}

fn ids(list: &[Arc<Task>]) -> Vec<&str> {
    list.iter().map(|t| t.id.as_str()).collect()
}

fn line_word(l: &UpNextLine) -> String {
    match l {
        UpNextLine::Divider { project_id, .. } => format!("|{project_id}"),
        UpNextLine::Meeting { title, .. } => format!("@{title}"),
        UpNextLine::Task { task, .. } => task.id.clone(),
    }
}

fn words(lines: &[UpNextLine]) -> Vec<String> {
    lines.iter().map(line_word).collect()
}

fn none() -> HashSet<String> {
    HashSet::new()
}

// ── focusLineup: the Now card and Up next ──

#[test]
fn now_is_the_head_of_up_next_when_no_session_is_on() {
    let l = focus_lineup(
        &[task("a"), task("b"), task("c")].map(Arc::new),
        None,
        &none(),
    );
    assert_eq!(l.now.map(|t| t.id.clone()), Some("a".into()));
    assert_eq!(ids(&l.up_next), ["b", "c"]);
}

#[test]
fn now_is_the_sessions_task_wherever_it_sits_in_the_line_up() {
    let b = Arc::new(task("b"));
    let l = focus_lineup(
        &[Arc::new(task("a")), b.clone(), Arc::new(task("c"))],
        Some(&b),
        &none(),
    );
    assert_eq!(l.now.map(|t| t.id.clone()), Some("b".into()));
    assert_eq!(ids(&l.up_next), ["a", "c"]);
}

#[test]
fn a_finished_session_task_falls_back_to_the_head_done_ones_leave_up_next() {
    let d = Arc::new(done(task("a")));
    let l = focus_lineup(
        &[d.clone(), Arc::new(task("b")), Arc::new(task("c"))],
        Some(&d),
        &none(),
    );
    assert_eq!(l.now.map(|t| t.id.clone()), Some("b".into()));
    assert_eq!(ids(&l.up_next), ["c"]);
}

#[test]
fn a_task_still_saving_is_never_now_but_stays_in_up_next() {
    let l = focus_lineup(&[task("tmp-1"), task("b")].map(Arc::new), None, &none());
    assert_eq!(l.now.map(|t| t.id.clone()), Some("b".into()));
    assert_eq!(ids(&l.up_next), ["tmp-1"]);
}

#[test]
fn nothing_lined_up_no_now() {
    assert!(focus_lineup(&[], None, &none()).now.is_none());
}

// ── upNextLines: project dividers (62) ──

#[test]
fn marks_every_project_change_keeping_the_line_ups_order() {
    let lines = up_next_lines(
        &[
            in_bucket("a", "bugs"),
            in_bucket("b", "web"),
            in_bucket("c", "web"),
            in_bucket("d", "bugs"),
        ]
        .map(Arc::new),
        None,
    );
    assert_eq!(
        words(&lines),
        ["|bugs", "a", "|web", "b", "c", "|bugs", "d"]
    );
    let numbers: Vec<usize> = lines
        .iter()
        .filter_map(|l| match l {
            UpNextLine::Task { number, .. } => Some(*number),
            _ => None,
        })
        .collect();
    assert_eq!(numbers, [1, 2, 3, 4]);
}

#[test]
fn a_line_up_in_one_project_has_no_dividers() {
    let lines = up_next_lines(&[task("a"), task("b")].map(Arc::new), None);
    assert!(lines.iter().all(|l| matches!(l, UpNextLine::Task { .. })));
}

// ── upNextMove: a move inside Up next, as the whole line-up ──
// The line-up N, X, C, D with the session on X: Up next shows N, C, D.

const QUEUE: [&str; 4] = ["N", "X", "C", "D"];
const UP_NEXT: [&str; 3] = ["N", "C", "D"];

#[test]
fn to_the_top_of_up_next_right_before_the_task_it_now_precedes_now_stays() {
    assert_eq!(
        up_next_move(&QUEUE, &UP_NEXT, "D", 0),
        Some(vec!["D".into(), "N".into(), "X".into(), "C".into()])
    );
}

#[test]
fn down_or_up_right_after_the_task_it_now_follows() {
    let s = |v: [&str; 4]| Some(v.iter().map(|x| x.to_string()).collect::<Vec<_>>());
    assert_eq!(
        up_next_move(&QUEUE, &UP_NEXT, "N", 1),
        s(["X", "C", "N", "D"])
    );
    // Up next then reads N, D, C; Now keeps its place in the line-up.
    assert_eq!(
        up_next_move(&QUEUE, &UP_NEXT, "D", 1),
        s(["N", "D", "X", "C"])
    );
    assert_eq!(
        up_next_move(&QUEUE, &UP_NEXT, "C", 0),
        s(["C", "N", "X", "D"])
    );
}

#[test]
fn each_result_is_one_task_moved_which_reorder_queue_can_apply() {
    for (id, to) in [("D", 0), ("N", 2), ("C", 0)] {
        let next = up_next_move(&QUEUE, &UP_NEXT, id, to).expect("a move");
        let next: Vec<&str> = next.iter().map(String::as_str).collect();
        assert_eq!(
            queue_move(&QUEUE, &next).map(|m| m.task_id),
            Some(id.into())
        );
    }
}

#[test]
fn no_move_a_task_not_in_up_next_or_past_the_ends_null() {
    assert_eq!(up_next_move(&QUEUE, &UP_NEXT, "C", 1), None);
    assert_eq!(up_next_move(&QUEUE, &UP_NEXT, "X", 0), None);
    assert_eq!(up_next_move(&QUEUE, &UP_NEXT, "N", 3), None);
    assert_eq!(up_next_move(&QUEUE, &UP_NEXT, "N", -1), None);
}

// ── upNextSummary: "· 4 · ~1h" ──

#[test]
fn counts_and_sums_the_estimates_there_are() {
    let list = [
        est(task("a"), Some(10)),
        est(task("b"), Some(50)),
        est(task("c"), None),
    ]
    .map(Arc::new);
    assert_eq!(up_next_summary(&list), "· 3 · ~1h");
}

#[test]
fn no_estimates_just_the_count_nothing_nothing() {
    assert_eq!(up_next_summary(&[Arc::new(est(task("a"), None))]), "· 1");
    assert_eq!(up_next_summary(&[]), "");
}

// ── pillReading: one number per job (62, 62a, 63) ──

fn pill(sitting: f64, total: f64, estimate_minutes: Option<i64>, countdown: bool) -> PillReading {
    pill_reading(PillInput {
        sitting,
        total,
        estimate_minutes,
        countdown,
    })
}

fn reads(clock: &str, note: Option<&str>, over: bool) -> PillReading {
    PillReading {
        clock: clock.into(),
        note: note.map(Into::into),
        over,
    }
}

#[test]
fn no_estimate_this_sittings_clock_alone() {
    assert_eq!(pill(65.0, 65.0, None, false), reads("1:05", None, false));
}

#[test]
fn of_45m_when_nothing_was_tracked_before_this_sitting() {
    assert_eq!(
        pill(1082.0, 1082.0, Some(45), false),
        reads("18:02", Some("of ~45m"), false)
    );
}

#[test]
fn twelve_m_left_when_some_was_tracked_before() {
    // 15m before + 18m now of 45m → 12m left.
    assert_eq!(
        pill(1080.0, 1980.0, Some(45), false),
        reads("18:00", Some("~12m left"), false)
    );
}

#[test]
fn past_the_estimate_a_neutral_plus_5m() {
    assert_eq!(
        pill(3000.0, 3000.0, Some(45), false),
        reads("50:00", Some("+5m"), true)
    );
}

#[test]
fn count_down_the_estimate_whats_left_then_plus_m_ss() {
    assert_eq!(
        pill(600.0, 600.0, Some(45), true),
        reads("35:00", Some("left"), false)
    );
    assert_eq!(
        pill(2830.0, 2830.0, Some(45), true),
        reads("+2:10", None, true)
    );
}

#[test]
fn count_down_with_no_estimate_counts_up() {
    assert_eq!(pill(30.0, 30.0, None, true).clock, "0:30");
}

// ── scheduledToday: the empty state's rows (66) ──

// Oct 13 2026, 08:00.
fn now() -> ZonedDateTime {
    date(2026, 10, 13)
        .at(8, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
}

fn at_on(day: i8, h: i8, m: i8) -> String {
    format!("2026-10-{day:02}T{h:02}:{m:02}:00.000Z")
}

fn at(h: i8, m: i8) -> String {
    at_on(13, h, m)
}

fn session(task_id: &str, user_id: &str, starts_at: String) -> TaskSession {
    TaskSession {
        id: format!("s-{task_id}-{starts_at}"),
        workspace_id: "w1".into(),
        task_id: task_id.into(),
        user_id: Some(user_id.into()),
        starts_at,
        ends_at: String::new(),
        updated_at: String::new(),
    }
}

#[test]
fn my_sessions_today_each_task_once_at_its_first_time_in_time_order() {
    let now = now();
    let rows = scheduled_today(ScheduledTodayInput {
        tasks: &[task("a"), task("b")].map(Arc::new),
        sessions: &[
            session("a", ME, at(15, 0)),
            session("b", ME, at(9, 30)),
            session("a", ME, at(11, 0)),
        ],
        me: Some(ME),
        now: &now,
        queued_ids: &none(),
    });
    let got: Vec<(&str, i64)> = rows
        .iter()
        .map(|r| (r.task.id.as_str(), (r.at / 3_600_000) % 24))
        .collect();
    assert_eq!(got, [("b", 9), ("a", 11)]);
}

#[test]
fn leaves_out_teammates_sessions_other_days_queued_finished_and_backlog_tasks() {
    let now = now();
    let rows = scheduled_today(ScheduledTodayInput {
        tasks: &[
            task("theirs"),
            task("tomorrow"),
            task("queued"),
            done(task("done")),
            Task {
                status_category: Some(TaskStatusCategory::Backlog),
                ..task("backlog")
            },
        ]
        .map(Arc::new),
        sessions: &[
            session("theirs", "u-mike", at(10, 0)),
            session("tomorrow", ME, at_on(14, 10, 0)),
            session("queued", ME, at(10, 0)),
            session("done", ME, at(10, 0)),
            session("backlog", ME, at(10, 0)),
        ],
        me: Some(ME),
        now: &now,
        queued_ids: &HashSet::from(["queued".to_string()]),
    });
    assert!(rows.is_empty());
}

#[test]
fn a_task_with_no_session_known_shows_by_its_scheduled_time_if_its_mine_or_nobodys() {
    let now = now();
    let sched = |id: &str, h: i8, assignee: Option<&str>| Task {
        scheduled_at: Some(at(h, 0)),
        assignee_id: assignee.map(Into::into),
        ..task(id)
    };
    let rows = scheduled_today(ScheduledTodayInput {
        tasks: &[
            sched("mine", 14, Some(ME)),
            sched("nobody", 13, None),
            sched("mike", 12, Some("u-mike")),
        ]
        .map(Arc::new),
        sessions: &[],
        me: Some(ME),
        now: &now,
        queued_ids: &none(),
    });
    let got: Vec<&str> = rows.iter().map(|r| r.task.id.as_str()).collect();
    assert_eq!(got, ["nobody", "mine"]);
}

// ── doneLineText: "2 done · 1h 12m" (62a) ──

#[test]
fn count_and_time_under_off_just_the_count() {
    assert_eq!(done_line_text(2, 72 * 60, true), "2 done · 1h 12m");
    assert_eq!(done_line_text(2, 72 * 60, false), "2 done");
    assert_eq!(done_line_text(1, 20, true), "1 done");
}

// ── TV-F8: the meeting divider, Arrange, along the way, In flight ──

const MIN: i64 = 60_000;

// 2026-10-14T12:00:00Z.
fn now_ms() -> i64 {
    "2026-10-14T12:00:00Z"
        .parse::<jiff::Timestamp>()
        .unwrap()
        .as_millisecond()
}

fn iso(ms: i64) -> String {
    jiff::Timestamp::from_millisecond(ms).unwrap().to_string()
}

fn event(id: &str, starts_at: i64) -> MeetingEvent {
    MeetingEvent {
        id: id.into(),
        title: format!("Event {id}"),
        starts_at: iso(starts_at),
        ends_at: iso(starts_at + 30 * MIN),
        all_day: false,
        rrule: None,
        status: "confirmed".into(),
        deleted_at: None,
        owner_id: ME.into(),
    }
}

fn meeting(horizon_ms: Option<i64>) -> NextMeetingInput<'static> {
    NextMeetingInput {
        me: Some(ME),
        now_ms: now_ms(),
        horizon_ms,
        zone: "UTC",
    }
}

// ── the next meeting divider (64, AC8.6) ──

#[test]
fn is_the_next_event_of_mine_within_two_hours() {
    let now = now_ms();
    let events = [
        event("late", now + 3 * 60 * MIN),
        event("call", now + 90 * MIN),
        MeetingEvent {
            owner_id: "u-other".into(),
            ..event("theirs", now + 20 * MIN)
        },
        MeetingEvent {
            status: "cancelled".into(),
            ..event("gone", now + 10 * MIN)
        },
        MeetingEvent {
            all_day: true,
            ..event("day", now + 10 * MIN)
        },
        event("past", now - 5 * MIN),
    ];
    assert_eq!(
        next_meeting(&events, meeting(None)).map(|m| m.title),
        Some("Event call".into())
    );
    // Nothing within two hours: no divider.
    let late = [event("late", now + 3 * 60 * MIN)];
    assert_eq!(next_meeting(&late, meeting(None)), None);
    // A line-up longer than two hours looks as far as it runs.
    assert_eq!(
        next_meeting(&late, meeting(Some(4 * 60 * MIN))).map(|m| m.title),
        Some("Event late".into())
    );
}

#[test]
fn sits_after_the_tasks_that_fit_before_it_by_their_estimates() {
    let now = now_ms();
    let up_next = [
        est(task("a"), Some(20)),
        est(task("b"), Some(30)),
        est(task("c"), Some(15)),
    ]
    .map(Arc::new);
    // 90 minutes away, Now has 30 left: a (20) and b (30) fit, c doesn't.
    let at = meeting_slot(
        &up_next,
        MeetingSlotInput {
            now_ms: now,
            starts_at: now + 90 * MIN,
            has_now: true,
            now_left_minutes: Some(30.0),
        },
    );
    assert_eq!(at, 2);
    let line = MeetingLine {
        index: at,
        title: "Acme call".into(),
        starts_at: now + 90 * MIN,
    };
    assert_eq!(
        words(&up_next_lines(&up_next, Some(&line))),
        ["a", "b", "@Acme call", "c"]
    );
}

#[test]
fn without_estimates_it_sits_at_the_top_everything_fitting_puts_it_last() {
    let now = now_ms();
    let unknown = [task("a"), est(task("b"), Some(10))].map(Arc::new);
    let in60 = |has_now: bool, now_left_minutes: Option<f64>| MeetingSlotInput {
        now_ms: now,
        starts_at: now + 60 * MIN,
        has_now,
        now_left_minutes,
    };
    assert_eq!(meeting_slot(&unknown, in60(true, None)), 0);
    assert_eq!(meeting_slot(&unknown, in60(false, None)), 0);
    let small = [Arc::new(est(task("a"), Some(5)))];
    let at = meeting_slot(&small, in60(true, Some(10.0)));
    assert_eq!(at, 1);
    let line = MeetingLine {
        index: at,
        title: "Call".into(),
        starts_at: now,
    };
    assert_eq!(words(&up_next_lines(&small, Some(&line))), ["a", "@Call"]);
}

#[test]
fn goes_ahead_of_the_project_divider_where_it_falls() {
    let line = MeetingLine {
        index: 1,
        title: "Call".into(),
        starts_at: now_ms(),
    };
    let lines = up_next_lines(
        &[in_bucket("a", "web"), in_bucket("b", "home")].map(Arc::new),
        Some(&line),
    );
    assert_eq!(words(&lines), ["|web", "a", "@Call", "|home", "b"]);
}

// ── Arrange by project (57, AC8.7) ──

fn mixed() -> Vec<Arc<Task>> {
    vec![
        in_bucket("a", "bugs"),
        in_bucket("b", "web"),
        in_bucket("c", "bugs"),
        in_bucket("d", "web"),
        Task {
            priority: Some(PriorityLevel::High),
            ..in_bucket("e", "home")
        },
    ]
    .into_iter()
    .map(Arc::new)
    .collect()
}

#[test]
fn groups_by_project_nows_first_then_high_priority_order_kept_inside() {
    let now = in_bucket("now", "web");
    let mixed = mixed();
    let a = arrange_by_project(Some(&now), &mixed);
    assert_eq!(ids(&a.order), ["b", "d", "e", "a", "c"]);
    // now(web) a b c d e: 5 switches; arranged web web web home bugs bugs: 2.
    let projects: Vec<&str> = std::iter::once("web")
        .chain(mixed.iter().map(|t| t.bucket_id.as_str()))
        .collect();
    assert_eq!(project_switches(&projects), 5);
    assert_eq!(a.saved, 3);
}

#[test]
fn saves_nothing_on_a_line_up_already_together() {
    let now = in_bucket("now", "web");
    let together = [in_bucket("a", "web"), in_bucket("b", "bugs")].map(Arc::new);
    assert_eq!(arrange_by_project(Some(&now), &together).saved, 0);
}

#[test]
fn keeps_now_and_other_lined_up_tasks_in_their_slots() {
    assert_eq!(
        arranged_queue(
            &["x", "now", "a", "b", "c"],
            &["a", "b", "c"],
            &["c", "a", "b"]
        ),
        ["x", "now", "c", "a", "b"]
    );
}

#[test]
fn turns_into_single_moves_the_queue_op_can_apply_and_undo_walks_back() {
    let before = ["now", "a", "b", "c", "d", "e"];
    let after = ["now", "b", "d", "e", "a", "c"];
    let moves = queue_moves(&before, &after);
    let entries: Vec<TaskQueueEntry> = before
        .iter()
        .enumerate()
        .map(|(i, task_id)| TaskQueueEntry {
            id: format!("q-{task_id}"),
            workspace_id: "w1".into(),
            user_id: ME.into(),
            task_id: (*task_id).into(),
            position: format!("a{i}"),
            queued_at: String::new(),
            updated_at: String::new(),
        })
        .collect();
    let order =
        |rows: &[TaskQueueEntry]| rows.iter().map(|e| e.task_id.clone()).collect::<Vec<_>>();
    assert_eq!(order(&apply_queue_moves(&entries, &moves)), after);
    let back = apply_queue_moves(
        &apply_queue_moves(&entries, &moves),
        &queue_moves(&after, &before),
    );
    assert_eq!(order(&back), before);
    assert!(queue_moves(&before, &before).is_empty());
}

// ── the along-the-way offer (57, 59a, AC8.8) ──

fn offer(
    next: Option<&Task>,
    tasks: &[Arc<Task>],
    lineup: &[&str],
    blocked: &[&str],
    waiting: &[&str],
) -> Option<String> {
    let set = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<HashSet<_>>();
    let leaving = in_bucket("logo", "acme");
    along_the_way_offer(AlongTheWayInput {
        leaving: &leaving,
        next,
        tasks,
        lineup: &set(lineup),
        me: Some(ME),
        blocked: &set(blocked),
        waiting: &set(waiting),
    })
    .map(|t| t.id.clone())
}

fn quick(id: &str) -> Task {
    est(in_bucket(id, "acme"), Some(5))
}

#[test]
fn offers_one_quick_task_from_the_project_youre_leaving_only_at_a_project_change() {
    let leaving = in_bucket("logo", "acme");
    let next = Arc::new(in_bucket("site", "web"));
    let invoice = Arc::new(quick("invoice"));
    assert_eq!(
        offer(
            Some(&next),
            &[Arc::new(leaving), next.clone(), invoice.clone()],
            &[],
            &[],
            &[]
        ),
        Some("invoice".into())
    );
    // Same project next: no offer. Nothing next (the session ends): no offer.
    let same = in_bucket("x", "acme");
    assert_eq!(
        offer(Some(&same), std::slice::from_ref(&invoice), &[], &[], &[]),
        None
    );
    assert_eq!(offer(None, &[invoice], &[], &[], &[]), None);
}

#[test]
fn only_quick_open_unqueued_tasks_that_are_mine_or_nobodys() {
    let next = in_bucket("site", "web");
    let skip = [
        est(
            in_bucket("long", "acme"),
            Some(ALONG_THE_WAY_MAX_MINUTES + 1),
        ),
        est(in_bucket("none", "acme"), None),
        Task {
            assignee_id: Some("u-other".into()),
            ..quick("theirs")
        },
        quick("queued"),
        quick("blocked"),
        quick("waits"),
        Task {
            status: TaskStatus::Todo,
            status_category: Some(TaskStatusCategory::Backlog),
            ..quick("parked")
        },
        done(quick("done")),
        Task {
            bucket_id: "home".into(),
            ..quick("other")
        },
    ]
    .map(Arc::new);
    assert_eq!(
        offer(Some(&next), &skip, &["queued"], &["blocked"], &["waits"]),
        None
    );
}

#[test]
fn high_priority_first_then_the_soonest_due_then_the_smallest() {
    let next = in_bucket("site", "web");
    let tasks = [
        est(in_bucket("small", "acme"), Some(2)),
        Task {
            due_date: Some("2026-10-15".into()),
            ..est(in_bucket("due", "acme"), Some(10))
        },
        Task {
            priority: Some(PriorityLevel::High),
            ..est(in_bucket("high", "acme"), Some(15))
        },
    ]
    .map(Arc::new);
    assert_eq!(
        offer(Some(&next), &tasks, &[], &[], &[]),
        Some("high".into())
    );
    assert_eq!(
        offer(Some(&next), &tasks[..2], &[], &[], &[]),
        Some("due".into())
    );
}

// ── In flight (call 5's hand-offs) ──

fn wait(task_id: &str) -> TaskWaitingEntry {
    TaskWaitingEntry {
        id: format!("w-{task_id}"),
        workspace_id: "w1".into(),
        task_id: task_id.into(),
        kind: TaskWaitingKind::Person,
        reference: Some("u-sam".into()),
        label: None,
        since: iso(now_ms() - 60 * MIN),
        created_by: Some(ME.into()),
        updated_at: String::new(),
    }
}

fn waited_by(task_id: &str, who: &str) -> TaskWaitingEntry {
    TaskWaitingEntry {
        created_by: Some(who.into()),
        ..wait(task_id)
    }
}

fn reminder(task_id: &str, at: i64) -> TaskReminder {
    TaskReminder {
        id: format!("r-{task_id}-{at}"),
        workspace_id: "w1".into(),
        task_id: task_id.into(),
        user_id: ME.into(),
        kind: TaskReminderKind::At,
        at: Some(iso(at)),
        fired_at: None,
        suspended_at: None,
        updated_at: String::new(),
    }
}

fn in_flight(
    tasks: &[Arc<Task>],
    waiting: &[TaskWaitingEntry],
    reminders: &[TaskReminder],
    agent_sessions: &[AgentSession],
    lineup: &[&str],
) -> Vec<InFlightItem> {
    let lineup: HashSet<String> = lineup.iter().map(|s| s.to_string()).collect();
    in_flight_items(InFlightInput {
        tasks,
        waiting,
        reminders,
        agent_sessions,
        lineup: &lineup,
        me: Some(ME),
        now_ms: now_ms(),
    })
}

#[test]
fn lists_what_i_handed_off_and_my_lined_up_tasks_that_wait_not_others_hand_offs() {
    let items = in_flight(
        &[
            task("mine"),
            task("queued"),
            task("theirs"),
            done(task("closed")),
        ]
        .map(Arc::new),
        &[
            wait("mine"),
            waited_by("queued", "u-other"),
            waited_by("theirs", "u-other"),
            wait("closed"),
        ],
        &[],
        &[],
        &["queued"],
    );
    let mut got: Vec<&str> = items.iter().map(|i| i.task.id.as_str()).collect();
    got.sort();
    assert_eq!(got, ["mine", "queued"]);
}

#[test]
fn a_check_back_ahead_says_when_a_passed_one_with_none_ahead_is_due_and_comes_first() {
    let now = now_ms();
    let items = in_flight(
        &[task("later"), task("due"), task("old")].map(Arc::new),
        &[wait("later"), wait("due"), wait("old")],
        &[
            reminder("later", now + 12 * MIN),
            TaskReminder {
                fired_at: Some(iso(now - 2 * MIN)),
                ..reminder("due", now - 2 * MIN)
            },
            // A reminder from before the wait began isn't a check-back.
            reminder("old", now - 3 * 60 * MIN),
        ],
        &[],
        &[],
    );
    assert!(items[0].due);
    assert!(items[0].attention);
    assert_eq!(items[0].task.id, "due");
    let later = items.iter().find(|i| i.task.id == "later").unwrap();
    assert_eq!(later.next_check_back, Some(now + 12 * MIN));
    assert!(!later.due);
    let old = items.iter().find(|i| i.task.id == "old").unwrap();
    assert!(!old.due);
    assert_eq!(old.next_check_back, None);
}

#[test]
fn a_later_check_back_un_brightens_a_passed_one() {
    let now = now_ms();
    let items = in_flight(
        &[Arc::new(task("t"))],
        &[wait("t")],
        &[
            reminder("t", now - 5 * MIN),
            reminder("t", now + 20 * 60 * MIN),
        ],
        &[],
        &[],
    );
    assert!(!items[0].due);
}

#[test]
fn my_agents_work_is_in_flight_a_teammates_isnt() {
    let now = now_ms();
    let session = |id: &str, user_id: &str, state: AgentSessionState| AgentSession {
        id: id.into(),
        workspace_id: "w1".into(),
        task_id: id.into(),
        user_id: user_id.into(),
        agent: "Claude".into(),
        state,
        note: None,
        step: None,
        steps: None,
        links: vec![],
        earlier: vec![],
        summary_at: None,
        summary_posted_at: None,
        started_at: iso(now - 16 * MIN),
        updated_at: iso(now - MIN),
        stopped_at: None,
        deleted_at: None,
    };
    let items = in_flight(
        &[task("a"), task("b"), task("c")].map(Arc::new),
        &[],
        &[],
        &[
            session("a", ME, AgentSessionState::Working),
            session("b", ME, AgentSessionState::Ready),
            session("c", "u-other", AgentSessionState::Working),
        ],
        &[],
    );
    let got: Vec<&str> = items.iter().map(|i| i.task.id.as_str()).collect();
    assert_eq!(got, ["b", "a"]);
    assert!(items[0].attention);
}

#[test]
fn lined_up_tasks_that_wait_leave_up_next_the_sessions_own_stays_now() {
    let (a, b) = (Arc::new(task("a")), Arc::new(task("b")));
    let waits = HashSet::from(["a".to_string()]);
    let l = focus_lineup(&[a.clone(), b.clone(), Arc::new(task("c"))], None, &waits);
    assert_eq!(l.now.map(|t| t.id.clone()), Some("b".into()));
    assert_eq!(ids(&l.up_next), ["c"]);
    assert_eq!(
        focus_lineup(&[a.clone(), b], Some(&a), &waits)
            .now
            .map(|t| t.id.clone()),
        Some("a".into())
    );
}
