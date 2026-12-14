//! NT-37 contract: the Inbox's triage rules, one to one from
//! `apps/app/src/features/tasks/inbox-triage.test.ts` (all 8): the four keys, snoozes that come back
//! on their day or with a comment, Decline's two ways, the source words and the Duplicate's copied
//! comments. Written for a Monday week start, as the TS case is.
//!
//! The trap: the keys never act with a modifier (⌘1 switches modules; ⌥1 is the OS's).

use std::collections::HashMap;

use jiff::civil::date;
use jiff::tz::TimeZone;
use jiff::ZonedDateTime;
use moduo_contracts::model::Task;
use moduo_tasks_core::inbox::{
    agent_via_of, decline_comment, decline_mode, duplicate_comment, inbox_source_label,
    snooze_choices, snoozed_until_label, split_snoozed, triage_action_for, DeclineMode,
    InboxSnooze, TriageAction,
};

fn at(y: i16, m: i8, d: i8) -> ZonedDateTime {
    date(y, m, d)
        .at(10, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
}

fn key(k: &str) -> Option<TriageAction> {
    triage_action_for(k, false, false, false)
}

fn snooze(until: &str, stamp: Option<&str>) -> InboxSnooze {
    InboxSnooze {
        until: until.into(),
        stamp: stamp.map(String::from),
    }
}

fn ids(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
}

fn maker(creator: &str, unknown: bool) -> Task {
    Task {
        creator_id: creator.into(),
        creator_unknown: unknown,
        ..Task::default()
    }
}

#[test]
fn one_two_three_h_never_with_a_modifier() {
    assert_eq!(key("1"), Some(TriageAction::Accept));
    assert_eq!(key("2"), Some(TriageAction::Decline));
    assert_eq!(key("3"), Some(TriageAction::Duplicate));
    assert_eq!(key("h"), Some(TriageAction::Snooze));
    assert_eq!(key("H"), Some(TriageAction::Snooze));
    assert_eq!(triage_action_for("1", true, false, false), None);
    assert_eq!(triage_action_for("2", false, false, true), None);
    assert_eq!(key("4"), None);
}

#[test]
fn a_snooze_holds_until_its_day_or_a_new_comment_one_whose_task_left_is_stale() {
    let tasks = ids(&["a", "b", "c", "d", "e"]);
    let snoozes = vec![
        ("a".to_string(), snooze("2026-10-20", None)),
        ("b".to_string(), snooze("2026-10-14", None)),
        ("c".to_string(), snooze("2026-10-20", Some("t1#1"))),
        ("e".to_string(), snooze("2026-10-21", Some("t1#1"))),
        ("gone".to_string(), snooze("2026-10-20", None)),
    ];
    let stamps: HashMap<String, String> = [("c".to_string(), "t2#2".to_string())].into();
    let split = split_snoozed(&tasks, &snoozes, "2026-10-14", &stamps);
    assert_eq!(split.snoozed, ids(&["a", "e"]));
    assert_eq!(split.woken, ids(&["b", "c"]));
    assert_eq!(split.active, ids(&["b", "c", "d"]));
    assert_eq!(split.stale, ids(&["gone"]));
    let first: HashMap<String, String> = [("a".to_string(), "t#1".to_string())].into();
    let one = split_snoozed(
        &ids(&["a"]),
        &[("a".to_string(), snooze("2026-10-20", None))],
        "2026-10-14",
        &first,
    );
    assert_eq!(one.woken, ids(&["a"]));
}

#[test]
fn snoozes_until_tomorrow_or_next_monday() {
    let now = at(2026, 10, 14);
    let choices: Vec<(String, String)> = snooze_choices(&now, 1);
    assert_eq!(
        choices,
        vec![
            ("Tomorrow".to_string(), "2026-10-15".to_string()),
            ("Next week".to_string(), "2026-10-19".to_string()),
        ]
    );
    assert_eq!(
        snooze_choices(&at(2026, 10, 18), 1),
        vec![("Tomorrow".to_string(), "2026-10-19".to_string())]
    );
    assert_eq!(snoozed_until_label("2026-10-15", &now), "until Tomorrow");
}

#[test]
fn decline_hands_someone_elses_task_back_with_a_note_your_own_becomes_wont_do() {
    assert_eq!(
        decline_mode(&maker("mike", false), Some("me")),
        DeclineMode::HandBack
    );
    assert_eq!(
        decline_mode(&maker("me", false), Some("me")),
        DeclineMode::WontDo
    );
    assert_eq!(
        decline_mode(&maker("mike", true), Some("me")),
        DeclineMode::WontDo
    );
    assert_eq!(
        decline_comment("Maciej", "  not mine "),
        "Declined by Maciej: not mine"
    );
    assert_eq!(decline_comment("Maciej", ""), "Declined by Maciej.");
}

#[test]
fn a_task_someone_else_made_reads_from_mike_your_own_says_nothing() {
    let first = |id: &str| (id == "mike").then(|| "Mike".to_string());
    assert_eq!(
        inbox_source_label(&maker("mike", false), Some("me"), &first, None).as_deref(),
        Some("from Mike")
    );
    assert_eq!(
        inbox_source_label(&maker("me", false), Some("me"), &first, None),
        None
    );
}

#[test]
fn an_agents_capture_reads_via_claude_desktop_someone_elses_agent_from_mike_via() {
    let first = |id: &str| (id == "mike").then(|| "Mike".to_string());
    assert_eq!(
        inbox_source_label(
            &maker("me", false),
            Some("me"),
            &first,
            Some("Claude Desktop")
        )
        .as_deref(),
        Some("via Claude Desktop")
    );
    assert_eq!(
        inbox_source_label(&maker("mike", false), Some("me"), &first, Some("Cursor")).as_deref(),
        Some("from Mike via Cursor")
    );
    assert_eq!(
        inbox_source_label(&maker("gone", true), Some("me"), &first, Some("Cursor")).as_deref(),
        Some("via Cursor")
    );
}

#[test]
fn the_keys_name_comes_from_the_trails_label_whoever_the_person_is() {
    assert_eq!(
        agent_via_of(Some("Alex · via Claude Desktop")).as_deref(),
        Some("Claude Desktop")
    );
    assert_eq!(
        agent_via_of(Some("Claude Desktop")).as_deref(),
        Some("Claude Desktop")
    );
    assert_eq!(agent_via_of(Some("  ")), None);
    assert_eq!(agent_via_of(None), None);
}

#[test]
fn duplicate_copies_the_duplicates_comments_with_who_wrote_each() {
    assert_eq!(
        duplicate_comment("Fix login", &[("Anna", "Seen on Safari"), ("Mike", "  ")]),
        "Merged “Fix login” into this task.\n\nAnna: Seen on Safari"
    );
    assert_eq!(
        duplicate_comment("", &[]),
        "Merged “Untitled” into this task."
    );
}
