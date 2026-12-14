//! NT-10: the recurrence engine, the repeat picker's rules and a repeat's history, ported one to
//! one from `apps/app/src/features/tasks/` `recurrence-engine.test.ts` (12 cases),
//! `recurrence-zones.test.ts` (9), `repeat.509-4.test.ts` (7) and `repeat-history.test.ts` (4).
//!
//! The trap: rules read in floating time, exactly like the server's `tasks__rrule_next_in`: a
//! 9:00 repeat stays 9:00 across a clock change, and UNTIL is the zone's wall clock as written.
//! TypeScript's "local" dates (`new Date(2026, 5, 12, 10)`) are written here in a named zone.

use jiff::civil::{date, DateTime};
use jiff::tz::TimeZone;
use jiff::Timestamp;
use moduo_contracts::task_rows::iso_string;
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_core::repeat::history::{
    cycle_line, history_summary, CycleKind, CycleLine, TaskCycle,
};
use moduo_tasks_core::repeat::recurrence::{
    change_pattern_rule, current_occurrence, from_floating, occurrence_after, occurrences_between,
    recurrence_on_status_change, skip_occurrence_patch, to_floating, today_in, RecurrenceRule,
};
use moduo_tasks_core::repeat::{
    default_end_day, repeat_summary, rrule_to_spec, spec_to_rrule, MonthlyRule, RepeatEnd,
    RepeatFrequency, RepeatSpec,
};
use moduo_tasks_core::{Task, TaskCompletion};

fn ts(s: &str) -> Timestamp {
    s.parse().expect("an instant")
}

fn iso(t: Option<Timestamp>) -> Option<String> {
    t.map(iso_string)
}

fn s(v: &str) -> Option<String> {
    Some(v.to_string())
}

fn rule(rrule: &str, dtstart: &str) -> RecurrenceRule {
    RecurrenceRule::new(rrule, Some(dtstart))
}

// recurrence-engine.test.ts

/// A Wednesday, the anchor.
const T0: &str = "2026-06-10T08:00:00.000Z";
/// Friday, 2 days + 2h later.
fn now() -> Timestamp {
    ts("2026-06-12T10:00:00.000Z")
}

fn daily() -> RecurrenceRule {
    rule("FREQ=DAILY;INTERVAL=1", T0)
}

fn task() -> Task {
    Task {
        id: "t1".into(),
        workspace_id: "w".into(),
        bucket_id: "b".into(),
        title: "T".into(),
        position: "p".into(),
        created_at: T0.into(),
        updated_at: T0.into(),
        ..Task::default()
    }
}

fn repeating(rec: &RecurrenceRule, scheduled_at: Option<&str>) -> Task {
    Task {
        recurrence: Some(rec.to_value()),
        scheduled_at: scheduled_at.map(Into::into),
        ..task()
    }
}

fn next_of(rec: Option<RecurrenceRule>) -> Option<Option<String>> {
    rec.map(|r| r.next_occurrence)
}

#[test]
fn occurrence_after_is_strictly_after_current_occurrence_is_latest_at_or_before_now() {
    let rec = daily();
    assert_eq!(
        iso(occurrence_after(&rec, now(), None, "UTC")),
        s("2026-06-13T08:00:00.000Z")
    );
    assert_eq!(
        iso(current_occurrence(&rec, now(), None, "UTC")),
        s("2026-06-12T08:00:00.000Z")
    );
    // exactly at an occurrence: after() skips it, before(inc) keeps it
    let at = ts("2026-06-12T08:00:00.000Z");
    assert_eq!(
        iso(occurrence_after(&rec, at, None, "UTC")),
        s("2026-06-13T08:00:00.000Z")
    );
    assert_eq!(
        iso(current_occurrence(&rec, at, None, "UTC")),
        s("2026-06-12T08:00:00.000Z")
    );
}

#[test]
fn is_defensive_about_malformed_rules() {
    let bad = rule("not-an-rrule", T0);
    assert_eq!(occurrence_after(&bad, now(), None, "UTC"), None);
    assert_eq!(current_occurrence(&bad, now(), None, "UTC"), None);
}

#[test]
fn completing_a_drifted_task_advances_from_now_never_backfills() {
    let t = repeating(&daily(), Some("2026-06-12T08:00:00.000Z"));
    let rec = recurrence_on_status_change(&t, TaskStatus::Done, now(), "UTC");
    assert_eq!(next_of(rec), Some(s("2026-06-13T08:00:00.000Z")));
}

#[test]
fn completing_early_advances_past_the_still_pending_occurrence() {
    let t = repeating(&daily(), Some("2026-06-13T08:00:00.000Z"));
    let rec = recurrence_on_status_change(&t, TaskStatus::Done, now(), "UTC");
    assert_eq!(next_of(rec), Some(s("2026-06-14T08:00:00.000Z")));
}

#[test]
fn un_completing_refreshes_the_pointer_non_done_transitions_dont() {
    let t = Task {
        status: TaskStatus::Done,
        ..repeating(&daily(), Some("2026-06-12T08:00:00.000Z"))
    };
    assert_eq!(
        next_of(recurrence_on_status_change(
            &t,
            TaskStatus::Todo,
            now(),
            "UTC"
        )),
        Some(s("2026-06-13T08:00:00.000Z"))
    );
    let open = repeating(&daily(), None);
    assert_eq!(
        recurrence_on_status_change(&open, TaskStatus::InProgress, now(), "UTC"),
        None
    );
    assert_eq!(
        recurrence_on_status_change(&open, TaskStatus::Archived, now(), "UTC"),
        None
    );
}

#[test]
fn no_op_without_a_rule_or_without_a_real_transition() {
    assert_eq!(
        recurrence_on_status_change(&task(), TaskStatus::Done, now(), "UTC"),
        None
    );
    let t = Task {
        status: TaskStatus::Done,
        ..repeating(&daily(), None)
    };
    assert_eq!(
        recurrence_on_status_change(&t, TaskStatus::Done, now(), "UTC"),
        None
    );
}

#[test]
fn a_repeat_done_today_never_comes_back_today() {
    // Daily at 21:00 local; yesterday's was missed; done at 10:00 today: the next one isn't
    // tonight's but tomorrow's. TypeScript's local times are Los Angeles's here, passed as the zone.
    let zone = "America/Los_Angeles";
    let tz = TimeZone::get(zone).expect("tzdb");
    let at = |d: i8, h: i8| {
        date(2026, 6, d)
            .at(h, 0, 0, 0)
            .to_zoned_datetime(tz.clone())
            .expect("a local time")
            .timestamp()
    };
    let t = repeating(
        &rule("FREQ=DAILY;INTERVAL=1", &iso_string(at(10, 21))),
        Some(&iso_string(at(11, 21))),
    );
    let rec = recurrence_on_status_change(&t, TaskStatus::Done, at(12, 10), zone);
    assert_eq!(next_of(rec), Some(Some(iso_string(at(13, 21)))));
    assert_eq!(today_in(at(12, 10), zone), "2026-06-12");
}

#[test]
fn an_exhausted_rule_advances_to_a_null_pointer() {
    let rec = rule("FREQ=DAILY;COUNT=2", T0); // June 10 + 11 only
    let t = repeating(&rec, Some("2026-06-11T08:00:00.000Z"));
    assert_eq!(
        next_of(recurrence_on_status_change(
            &t,
            TaskStatus::Done,
            now(),
            "UTC"
        )),
        Some(None)
    );
}

#[test]
fn skips_a_pending_or_drifted_occurrence_to_the_next_one_no_done_credit() {
    let t = repeating(&daily(), Some("2026-06-12T08:00:00.000Z"));
    let patch = skip_occurrence_patch(&t, now(), "UTC").expect("a skip");
    assert_eq!(patch.scheduled_at, Some(s("2026-06-13T08:00:00.000Z")));
    let rec = patch
        .recurrence
        .clone()
        .flatten()
        .and_then(|v| RecurrenceRule::from_value(&v))
        .expect("a rule");
    assert_eq!(rec.next_occurrence, s("2026-06-14T08:00:00.000Z"));
    assert_eq!(patch.status, None);
    assert_eq!(patch.reschedule_count, None); // a decision, not a slip
}

#[test]
fn skipping_a_future_occurrence_jumps_past_it() {
    let t = repeating(&daily(), Some("2026-06-13T08:00:00.000Z"));
    assert_eq!(
        skip_occurrence_patch(&t, now(), "UTC").and_then(|p| p.scheduled_at),
        Some(s("2026-06-14T08:00:00.000Z"))
    );
}

#[test]
fn releases_todays_commit_when_the_new_occurrence_isnt_today() {
    let t = Task {
        committed_for: Some(today_in(now(), "UTC")),
        commit_order: Some(1),
        ..repeating(&daily(), Some("2026-06-12T08:00:00.000Z"))
    };
    let patch = skip_occurrence_patch(&t, now(), "UTC").expect("a skip");
    assert_eq!(patch.committed_for, Some(None));
    assert_eq!(patch.commit_order, Some(None));
}

#[test]
fn never_offered_on_done_tasks_none_when_the_rule_is_exhausted() {
    let done = Task {
        status: TaskStatus::Done,
        ..repeating(&daily(), None)
    };
    assert_eq!(skip_occurrence_patch(&done, now(), "UTC"), None);
    let exhausted = rule("FREQ=DAILY;COUNT=2", T0);
    assert_eq!(
        skip_occurrence_patch(
            &repeating(&exhausted, Some("2026-06-11T08:00:00.000Z")),
            now(),
            "UTC"
        ),
        None
    );
}

// recurrence-zones.test.ts

/// Monday 9:00 in Warsaw (summer time).
fn mondays() -> RecurrenceRule {
    rule("FREQ=WEEKLY;BYDAY=MO", "2026-10-19T07:00:00.000Z")
}

const WARSAW: &str = "Europe/Warsaw";

#[test]
fn writes_an_instants_wall_clock_as_utc_and_reads_it_back() {
    let at = ts("2026-10-19T07:00:00.000Z");
    let floating = to_floating(at, WARSAW);
    assert_eq!(iso_string(floating), "2026-10-19T09:00:00.000Z");
    assert_eq!(from_floating(floating, WARSAW), at);
}

#[test]
fn resolves_the_clocks_changes_the_way_postgres_does() {
    // 02:30 happens twice on Oct 25 in Warsaw: the later one.
    assert_eq!(
        iso_string(from_floating(ts("2026-10-25T02:30:00Z"), WARSAW)),
        "2026-10-25T01:30:00.000Z"
    );
    // 02:30 doesn't happen on Mar 29: read with the offset from before.
    assert_eq!(
        iso_string(from_floating(ts("2026-03-29T02:30:00Z"), WARSAW)),
        "2026-03-29T01:30:00.000Z"
    );
}

#[test]
fn leaves_utc_and_an_unknown_zone_alone() {
    let at = ts("2026-10-19T07:00:00.000Z");
    assert_eq!(to_floating(at, "UTC"), at);
    assert_eq!(to_floating(at, "Not/A_Zone"), at);
}

#[test]
fn a_monday_9_00_warsaw_repeat_stays_at_9_00_after_the_clocks_go_back() {
    let after = ts("2026-10-20T00:00:00Z");
    assert_eq!(
        iso(occurrence_after(&mondays(), after, None, WARSAW)),
        s("2026-10-26T08:00:00.000Z")
    );
    // UTC (the default) is the old reading.
    assert_eq!(
        iso(occurrence_after(&mondays(), after, None, "UTC")),
        s("2026-10-26T07:00:00.000Z")
    );
    assert_eq!(
        iso(current_occurrence(
            &mondays(),
            ts("2026-11-03T00:00:00Z"),
            None,
            WARSAW
        )),
        s("2026-11-02T08:00:00.000Z")
    );
}

#[test]
fn reads_until_as_the_zones_wall_clock_as_written() {
    // The picker writes the local end day's 23:59:59 (repeat.ts), so UNTIL's digits are Warsaw's
    // clock: 09:00 keeps the 9:00 occurrence, 08:59:59 ends before it.
    let until = |u: &str| RecurrenceRule {
        rrule: format!("FREQ=WEEKLY;BYDAY=MO;UNTIL={u}"),
        ..mondays()
    };
    let after = ts("2026-10-27T00:00:00Z");
    assert_eq!(
        iso(occurrence_after(
            &until("20261102T090000Z"),
            after,
            None,
            WARSAW
        )),
        s("2026-11-02T08:00:00.000Z")
    );
    assert_eq!(
        occurrence_after(&until("20261102T085959Z"), after, None, WARSAW),
        None
    );
}

#[test]
fn lists_the_occurrences_in_a_range_in_the_zone() {
    let got: Vec<String> = occurrences_between(
        &mondays(),
        ts("2026-10-19T00:00:00Z"),
        ts("2026-11-03T00:00:00Z"),
        None,
        WARSAW,
        60,
    )
    .into_iter()
    .map(iso_string)
    .collect();
    assert_eq!(
        got,
        [
            "2026-10-19T07:00:00.000Z",
            "2026-10-26T08:00:00.000Z",
            "2026-11-02T08:00:00.000Z",
        ]
    );
}

#[test]
fn caps_the_list_and_has_none_for_a_repeat_that_counts_from_completion() {
    let daily = rule("FREQ=DAILY", "2026-01-01T09:00:00.000Z");
    let year = occurrences_between(
        &daily,
        ts("2026-01-01T00:00:00Z"),
        ts("2026-12-31T00:00:00Z"),
        None,
        "UTC",
        5,
    );
    assert_eq!(year.len(), 5);
    let after_completion = RecurrenceRule {
        mode: s("after_completion"),
        ..daily
    };
    assert!(occurrences_between(
        &after_completion,
        ts("2026-01-01T00:00:00Z"),
        ts("2026-02-01T00:00:00Z"),
        None,
        "UTC",
        60,
    )
    .is_empty());
}

#[test]
fn moves_a_weekly_rules_weekday_and_its_start() {
    let moved = change_pattern_rule(
        &RecurrenceRule {
            moved_from: s("2026-10-19T07:00:00.000Z"),
            moved_days: Some(2),
            ..mondays()
        },
        ts("2026-10-21T07:00:00.000Z"),
        WARSAW,
    );
    assert_eq!(moved.rrule, "FREQ=WEEKLY;BYDAY=WE");
    assert_eq!(moved.dtstart, s("2026-10-21T07:00:00.000Z"));
    assert_eq!(moved.moved_from, None);
    assert_eq!(moved.moved_days, None);
    assert_eq!(moved.next_occurrence, None);
}

#[test]
fn moves_a_monthly_rules_day_leaves_richer_rules_parts_alone() {
    let monthly = rule("FREQ=MONTHLY;BYMONTHDAY=15", "2026-10-15T09:00:00.000Z");
    assert_eq!(
        change_pattern_rule(&monthly, ts("2026-10-20T09:00:00.000Z"), "UTC").rrule,
        "FREQ=MONTHLY;BYMONTHDAY=20"
    );
    let workdays = rule(
        "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
        "2026-10-19T09:00:00.000Z",
    );
    assert_eq!(
        change_pattern_rule(&workdays, ts("2026-10-21T10:00:00.000Z"), "UTC").rrule,
        "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"
    );
}

// repeat.509-4.test.ts

fn daily_until(until: &str) -> RepeatSpec {
    RepeatSpec {
        frequency: RepeatFrequency::Daily,
        interval: 1,
        weekdays: Vec::new(),
        monthly: MonthlyRule::Day(1),
        end: RepeatEnd::Until(until.into()),
        after_completion: false,
    }
}

/// The wall-clock days (YYYY-MM-DD) of `zone` the occurrences fall on.
fn days_in(dates: &[Timestamp], zone: &str) -> Vec<String> {
    let tz = TimeZone::get(zone).expect("tzdb");
    dates
        .iter()
        .map(|d| d.to_zoned_datetime(tz.clone()).date().to_string())
        .collect()
}

const DEC_12_TO_15: [&str; 4] = ["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"];

fn days_of(dtstart: &str, zone: &str) -> Vec<String> {
    let rule = RecurrenceRule {
        next_occurrence: s(dtstart),
        ..RecurrenceRule::new(&spec_to_rrule(&daily_until("2026-12-15")), Some(dtstart))
    };
    let got = occurrences_between(
        &rule,
        ts("2026-12-10T00:00:00Z"),
        ts("2026-12-22T00:00:00Z"),
        None,
        zone,
        60,
    );
    days_in(&got, zone)
}

#[test]
fn los_angeles_a_6_pm_daily_repeat_until_dec_15_still_comes_on_dec_15() {
    let zone = "America/Los_Angeles";
    // Dec 12, 18:00 in Los Angeles (PST, UTC-8).
    let dtstart = "2026-12-13T02:00:00.000Z";
    let rule = RecurrenceRule::new(&spec_to_rrule(&daily_until("2026-12-15")), Some(dtstart));
    assert!(repeat_summary(&rule, date(2026, 11, 29)).contains("until Dec 15"));
    assert_eq!(days_of(dtstart, zone), DEC_12_TO_15);
}

#[test]
fn auckland_a_9_am_daily_repeat_until_dec_15_does_not_come_back_on_dec_16() {
    // Dec 12, 09:00 in Auckland (NZDT, UTC+13).
    assert_eq!(
        days_of("2026-12-11T20:00:00.000Z", "Pacific/Auckland"),
        DEC_12_TO_15
    );
}

#[test]
fn the_end_days_last_minutes_still_count_and_the_day_after_never_does_in_any_zone() {
    // 23:30 local: an end written as the start of the day, or noon, drops Dec 15; an end pushed a
    // day later (or UNTIL dropped) lets Dec 16 in.
    assert_eq!(
        days_of("2026-12-13T07:30:00.000Z", "America/Los_Angeles"),
        DEC_12_TO_15
    );
    assert_eq!(
        days_of("2026-12-12T10:30:00.000Z", "Pacific/Auckland"),
        DEC_12_TO_15
    );
    assert_eq!(days_of("2026-12-12T23:30:00.000Z", "UTC"), DEC_12_TO_15);
    // 00:00 local on the first day.
    assert_eq!(
        days_of("2026-12-12T08:00:00.000Z", "America/Los_Angeles"),
        DEC_12_TO_15
    );
}

#[test]
fn the_stored_rule_carries_the_picked_day_not_one_shifted_by_the_devices_zone() {
    let rrule = spec_to_rrule(&daily_until("2026-12-15"));
    let at = rrule
        .find("UNTIL=20261215T235959")
        .expect("UNTIL as picked");
    let rest = &rrule[at + "UNTIL=20261215T235959".len()..];
    let rest = rest.strip_prefix('Z').unwrap_or(rest);
    assert!(rest.is_empty() || rest.starts_with(';'), "{rrule}");
    let spec = rrule_to_spec(&RecurrenceRule::new(&rrule, None)).expect("a spec");
    assert_eq!(spec.end, RepeatEnd::Until("2026-12-15".into()));
}

#[test]
fn a_rule_saved_before_the_fix_reads_with_the_fixed_end() {
    // The fix is in the readers, so existing rules need no rewrite.
    let rule = rule(
        "FREQ=DAILY;INTERVAL=1;UNTIL=20261215T235959Z",
        "2026-12-13T02:00:00.000Z",
    );
    let got = occurrences_between(
        &rule,
        ts("2026-12-10T00:00:00Z"),
        ts("2026-12-22T00:00:00Z"),
        None,
        "America/Los_Angeles",
        60,
    );
    assert_eq!(days_in(&got, "America/Los_Angeles"), DEC_12_TO_15);
}

fn local(y: i16, m: i8, d: i8, h: i8, min: i8) -> DateTime {
    date(y, m, d).at(h, min, 0, 0)
}

#[test]
fn the_default_end_day_at_00_30_and_23_30_local_alike() {
    assert_eq!(default_end_day(local(2026, 11, 22, 0, 30)), "2026-12-22");
    assert_eq!(default_end_day(local(2026, 11, 22, 23, 30)), "2026-12-22");
}

#[test]
fn the_default_end_day_across_a_month_end_and_a_clock_change() {
    // Oct 31 → Nov 30, over the end of daylight saving in most northern zones.
    assert_eq!(default_end_day(local(2026, 10, 31, 23, 30)), "2026-11-30");
}

// repeat-history.test.ts (TypeScript's local times are Warsaw's here)

fn warsaw() -> TimeZone {
    TimeZone::get(WARSAW).expect("tzdb")
}

fn at(m: i8, d: i8, h: i8) -> Timestamp {
    local(2026, m, d, h, 0)
        .to_zoned_datetime(warsaw())
        .expect("a local time")
        .timestamp()
}

fn history_now() -> Timestamp {
    at(10, 13, 12)
}

fn completion(task_id: &str, completed_at: Timestamp, deleted_at: Option<&str>) -> TaskCompletion {
    TaskCompletion {
        id: format!("{task_id}-{completed_at}"),
        workspace_id: "w1".into(),
        task_id: task_id.into(),
        user_id: None,
        completed_at: iso_string(completed_at),
        cycle_key: String::new(),
        updated_at: String::new(),
        deleted_at: deleted_at.map(Into::into),
    }
}

#[test]
fn counts_this_tasks_live_completions_and_names_the_last_day() {
    let rows = vec![
        completion("t1", at(10, 6, 9), None),
        completion("t1", at(10, 12, 9), None),
        completion("t1", at(10, 13, 9), Some("x")),
        completion("t2", at(10, 13, 9), None),
    ];
    assert_eq!(
        history_summary(&rows, "t1", history_now(), &warsaw()),
        "2 done · last Yesterday"
    );
}

#[test]
fn reads_history_before_any_cycle_is_done() {
    assert_eq!(
        history_summary(&[], "t1", history_now(), &warsaw()),
        "History"
    );
}

fn name_of(id: &str) -> Option<String> {
    (id == "u2").then(|| "Mike".to_string())
}

#[test]
fn dates_a_cycle_by_its_occurrence_says_who_closed_it_and_only_your_time() {
    let line = cycle_line(
        &TaskCycle {
            kind: CycleKind::Done,
            at: iso_string(at(10, 8, 9)),
            cycle: Some(iso_string(at(10, 6, 9))),
            by: s("u2"),
            my_seconds: 1500,
        },
        Some("u1"),
        name_of,
        history_now(),
        &warsaw(),
    );
    assert_eq!(
        line,
        CycleLine {
            day: "Oct 6".into(),
            what: "Done by Mike".into(),
            mine: s("your time 25m"),
        }
    );
}

#[test]
fn a_skip_by_you_a_one_off_key_and_nobody_known() {
    let when = iso_string(at(10, 12, 9));
    let skipped = TaskCycle {
        kind: CycleKind::Skipped,
        at: when.clone(),
        cycle: s("once"),
        by: s("u1"),
        my_seconds: 0,
    };
    assert_eq!(
        cycle_line(&skipped, Some("u1"), name_of, history_now(), &warsaw()),
        CycleLine {
            day: "Yesterday".into(),
            what: "Skipped by you".into(),
            mine: None,
        }
    );
    let nobody = TaskCycle {
        kind: CycleKind::Done,
        at: when,
        cycle: None,
        by: None,
        my_seconds: 0,
    };
    assert_eq!(
        cycle_line(&nobody, Some("u1"), name_of, history_now(), &warsaw()).what,
        "Done"
    );
}
