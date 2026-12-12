//! NT-30: the Tasks Filter and search, ported one to one from `filters.test.ts` (35 cases) and
//! `search.test.ts` (34 cases).
//!
//! Not ported elsewhere: no case of either file was already in another tests file.
//! Porting notes (no case skipped):
//! - The TS reads Time & region's week start from a global (`applyTimeRegion`); here it is the
//!   context's `week_starts_on` (Monday by default, as the TS `beforeEach` sets).
//! - The TS builds days in the device's zone; here the context's zone is UTC.
//! - `lookupHandleLink` is async in the TS; here the lookup is a plain `Result` closure.

// The two suites share one prelude (split to stay under 32 KB): not every import is used in each.
#![allow(unused_imports, dead_code)]

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use jiff::ZonedDateTime;
use moduo_contracts::model::{ImportedFrom, Task};
use moduo_contracts::vocab::{
    EnergyLevel, PriorityLevel, TaskStatus, TaskStatusCategory, TaskViewIdDimension,
    TaskViewWordDimension,
};
use moduo_tasks_core::filters::*;
use moduo_tasks_core::search::*;
use moduo_tasks_core::statuses::StatusKey;
use serde_json::json;

// ── filters.test.ts ──────────────────────────────────────────────────────────

// Thursday 2026-10-08, 10:00 (UTC here).
fn now() -> ZonedDateTime {
    date(2026, 10, 8)
        .at(10, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
}

fn day_at(offset: i64, hour: i8) -> Option<String> {
    let d = date(2026, 10, 8)
        .checked_add(jiff::Span::new().days(offset))
        .unwrap();
    Some(
        d.at(hour, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap()
            .timestamp()
            .to_string(),
    )
}

fn day(offset: i64) -> Option<String> {
    day_at(offset, 9)
}

fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "b1".into(),
        title: id.into(),
        position: id.into(),
        creator_id: "u1".into(),
        assignee_id: Some("u1".into()),
        ..Task::default()
    }
}

fn ctx() -> TaskFilterContext {
    let mut c = TaskFilterContext::new(now());
    c.tag_ids = HashMap::from([
        ("a".to_string(), vec!["t1".to_string()]),
        ("b".to_string(), vec!["t1".to_string(), "t2".to_string()]),
    ]);
    c.queued = HashSet::from(["a".to_string()]);
    c.blocked = HashSet::from(["b".to_string()]);
    c.with_subtasks = HashSet::from(["c".to_string()]);
    c.attachment_counts = HashMap::from([("b".to_string(), 2)]);
    c
}

fn a() -> Task {
    Task {
        priority: Some(PriorityLevel::High),
        energy_level: Some(EnergyLevel::Low),
        due_date: day(0),
        ..task("a")
    }
}
fn b() -> Task {
    Task {
        assignee_id: Some("u2".into()),
        creator_id: "u2".into(),
        priority: Some(PriorityLevel::Low),
        status: TaskStatus::InProgress,
        scheduled_at: day(-1),
        recurrence: Some(json!({ "rrule": "FREQ=DAILY", "dtstart": null, "nextOccurrence": null })),
        ..task("b")
    }
}
fn c() -> Task {
    Task {
        assignee_id: None,
        status: TaskStatus::Done,
        due_date: day(-2),
        scheduled_at: day(2),
        ..task("c")
    }
}
fn d() -> Task {
    Task {
        creator_unknown: true,
        creator_id: String::new(),
        status: TaskStatus::Archived,
        ..task("d")
    }
}
fn all() -> Vec<Arc<Task>> {
    vec![a(), b(), c(), d()].into_iter().map(Arc::new).collect()
}

fn ids(tasks: &[Arc<Task>]) -> Vec<String> {
    tasks.iter().map(|t| t.id.clone()).collect()
}

fn run_with(
    tasks: &[Arc<Task>],
    conditions: &[FilterCondition],
    ctx: &TaskFilterContext,
) -> Vec<String> {
    ids(&filter_tasks(tasks, conditions, ctx))
}

fn run(conditions: &[FilterCondition]) -> Vec<String> {
    run_with(&all(), conditions, &ctx())
}

fn dim(s: &str) -> TaskFilterDimension {
    TaskFilterDimension::parse(s).unwrap()
}

fn is(dimension: &str, values: &[&str]) -> FilterCondition {
    FilterCondition {
        dimension: dim(dimension),
        operator: if values.len() > 1 {
            FilterOperator::AnyOf
        } else {
            FilterOperator::Is
        },
        values: values.iter().map(|v| v.to_string()).collect(),
    }
}

fn is_not(dimension: &str, values: &[&str]) -> FilterCondition {
    FilterCondition {
        dimension: dim(dimension),
        operator: FilterOperator::IsNot,
        values: values.iter().map(|v| v.to_string()).collect(),
    }
}

fn values(t: &Task, dimension: &str, ctx: &TaskFilterContext) -> Vec<String> {
    task_filter_values(t, dim(dimension), ctx)
}

fn strs(v: &[&str]) -> Vec<String> {
    v.iter().map(|s| s.to_string()).collect()
}

const NO_LOOKUP: CategoryOf<'static> = None;

// describe("Filter dimensions")

#[test]
fn this_week_ends_where_time_and_regions_week_ends_tv_d14() {
    let mut sunday = ctx();
    sunday.week_starts_on = 0;
    let due = |offset| Task {
        due_date: day(offset),
        ..task("x")
    };
    assert_eq!(values(&due(2), "due", &sunday), strs(&["week"]));
    assert!(values(&due(3), "due", &sunday).is_empty());
}

#[test]
fn project_mod_141_the_tasks_project_the_readers_own_inbox_as_inbox() {
    let in_inbox = Task {
        bucket_id: "inbox-1".into(),
        ..task("x")
    };
    let in_project = Task {
        bucket_id: "p1".into(),
        ..task("y")
    };
    let mut with_inbox = ctx();
    with_inbox.inbox_id = Some("inbox-1".into());
    assert_eq!(values(&in_project, "project", &with_inbox), strs(&["p1"]));
    assert_eq!(
        values(&in_inbox, "project", &with_inbox),
        strs(&[INBOX_VALUE])
    );
    // Someone else's Inbox (a task handed on) is just its id.
    assert_eq!(values(&in_inbox, "project", &ctx()), strs(&["inbox-1"]));
    let tasks = [Arc::new(in_inbox), Arc::new(in_project)];
    let only = |values: &[&str], operator: FilterOperator| {
        let cond = FilterCondition {
            dimension: TaskFilterDimension::Project,
            operator,
            values: strs(values),
        };
        run_with(&tasks, &[cond], &with_inbox)
    };
    assert_eq!(only(&["p1"], FilterOperator::Is), strs(&["y"]));
    assert_eq!(
        only(&[INBOX_VALUE, "p1"], FilterOperator::AnyOf),
        strs(&["x", "y"])
    );
    assert_eq!(only(&[INBOX_VALUE], FilterOperator::IsNot), strs(&["y"]));
}

#[test]
fn offers_project_only_where_more_than_one_project_shows_mod_141() {
    for place in ["all", "mine", "upcoming", "wontdo"] {
        assert!(offers_project_filter(place));
    }
    for place in ["inbox", "today", "p1", "archived", "trash", "templates"] {
        assert!(!offers_project_filter(place));
    }
}

#[test]
fn offers_every_s7_dimension_yes_no_ones_take_one_value_under_is() {
    let words: Vec<&str> = TaskFilterDimension::ALL
        .iter()
        .map(|d| d.as_str())
        .collect();
    assert_eq!(
        words,
        [
            "project",
            "assignee",
            "team",
            "creator",
            "tag",
            "status",
            "completed",
            "priority",
            "energy",
            "due",
            "scheduled",
            "queued",
            "blocked",
            "waiting",
            "recurring",
            "subtasks",
            "attachments",
        ]
    );
    let blocked = task_filter_shape(TaskFilterDimension::Blocked);
    assert_eq!(blocked.operators, Some(vec![FilterOperator::Is]));
    assert!(!blocked.multiple);
    assert_eq!(task_filter_shape(TaskFilterDimension::Tag).operators, None);
}

#[test]
fn a_saved_view_keeps_exactly_the_filters_dimensions_tv_u8_the_servers_list() {
    let mut ours: Vec<&str> = TaskFilterDimension::ALL
        .iter()
        .map(|d| d.as_str())
        .collect();
    ours.sort();
    let mut server = TaskViewIdDimension::words();
    server.extend(TaskViewWordDimension::words());
    server.sort();
    assert_eq!(ours, server);
}

#[test]
fn completed_tv_u8_today_this_week_last_week_this_month_not_completed() {
    // Thursday Oct 8 with a Monday week: this week is Oct 5–8, last week Sep 28 – Oct 4.
    let done = |offset| Task {
        status: TaskStatus::Done,
        completed_at: day_at(offset, 15),
        ..task("x")
    };
    let cx = ctx();
    assert_eq!(
        values(&done(0), "completed", &cx),
        strs(&["today", "week", "month"])
    );
    assert_eq!(
        values(&done(-3), "completed", &cx),
        strs(&["week", "month"])
    );
    assert_eq!(
        values(&done(-4), "completed", &cx),
        strs(&["last_week", "month"])
    );
    assert_eq!(values(&done(-10), "completed", &cx), strs(&["last_week"]));
    assert!(values(&done(-11), "completed", &cx).is_empty());
    assert_eq!(values(&task("x"), "completed", &cx), strs(&["none"]));
    // A Sunday week start moves the line: Sunday Oct 4 is this week then.
    let mut sunday = ctx();
    sunday.week_starts_on = 0;
    assert_eq!(
        values(&done(-4), "completed", &sunday),
        strs(&["week", "month"])
    );
}

#[test]
fn a_completed_filter_shows_done_tasks_whatever_display_says_not_completed_doesnt() {
    assert!(shows_done(&[is("completed", &["last_week"])], NO_LOOKUP));
    assert!(!shows_done(&[is("completed", &["none"])], NO_LOOKUP));
    assert!(!shows_done(&[is_not("completed", &["week"])], NO_LOOKUP));
}

#[test]
fn waiting_on_tv_u8_anything_by_kind_or_not_waiting() {
    let mut waiting = ctx();
    waiting.waiting_kinds = HashMap::from([
        ("a".to_string(), strs(&["person", "person"])),
        ("b".to_string(), strs(&["email"])),
    ]);
    assert_eq!(values(&a(), "waiting", &waiting), strs(&["any", "person"]));
    assert_eq!(values(&b(), "waiting", &waiting), strs(&["any", "email"]));
    assert_eq!(values(&c(), "waiting", &waiting), strs(&["none"]));
    let pick = |cond: FilterCondition| run_with(&all(), &[cond], &waiting);
    assert_eq!(pick(is("waiting", &["any"])), strs(&["a", "b"]));
    assert_eq!(pick(is("waiting", &["person"])), strs(&["a"]));
    assert_eq!(pick(is("waiting", &["email", "text"])), strs(&["b"]));
    assert_eq!(pick(is("waiting", &["none"])), strs(&["c", "d"]));
}

#[test]
fn team_tv_d13_a_teams_tasks_no_team() {
    let routed = Task {
        team_id: Some(Some("team-ds".into())),
        ..task("r")
    };
    let cx = ctx();
    assert_eq!(values(&routed, "team", &cx), strs(&["team-ds"]));
    assert_eq!(values(&task("n"), "team", &cx), strs(&["none"]));
    let tasks = [Arc::new(routed), Arc::new(task("n"))];
    assert_eq!(
        run_with(&tasks, &[is("team", &["team-ds"])], &cx),
        strs(&["r"])
    );
    assert_eq!(
        run_with(&tasks, &[is("team", &["none"])], &cx),
        strs(&["n"])
    );
}

#[test]
fn assignee_a_member_unassigned_is_not_any_of() {
    assert_eq!(run(&[is("assignee", &["u1"])]), strs(&["a", "d"]));
    assert_eq!(run(&[is("assignee", &["none"])]), strs(&["c"]));
    assert_eq!(run(&[is_not("assignee", &["u1"])]), strs(&["b", "c"]));
    assert_eq!(run(&[is("assignee", &["u2", "none"])]), strs(&["b", "c"]));
}

#[test]
fn creator_a_creator_lost_before_tv_d1_matches_no_one() {
    assert_eq!(run(&[is("creator", &["u1"])]), strs(&["a", "c"]));
    assert_eq!(run(&[is_not("creator", &["u1"])]), strs(&["b", "d"]));
}

#[test]
fn tag_any_of_its_tags_and_no_tag() {
    assert_eq!(run(&[is("tag", &["t2"])]), strs(&["b"]));
    assert_eq!(run(&[is("tag", &["t1"])]), strs(&["a", "b"]));
    assert_eq!(run(&[is_not("tag", &["t2"])]), strs(&["a", "c", "d"]));
    assert_eq!(run(&[is("tag", &["none"])]), strs(&["c", "d"]));
    assert_eq!(run(&[is("tag", &["t2", "none"])]), strs(&["b", "c", "d"]));
}

#[test]
fn status_including_wont_do_stored_as_archived_until_tv_d7() {
    assert_eq!(run(&[is("status", &["archived"])]), strs(&["d"]));
    assert_eq!(
        run(&[is("status", &["todo", "in_progress"])]),
        strs(&["a", "b"])
    );
    assert_eq!(run(&[is_not("status", &["done"])]), strs(&["a", "b", "d"]));
}

#[test]
fn priority_and_energy_with_their_unset_values() {
    assert_eq!(run(&[is("priority", &["high"])]), strs(&["a"]));
    assert_eq!(run(&[is("priority", &["none"])]), strs(&["c", "d"]));
    assert_eq!(run(&[is("energy", &["low"])]), strs(&["a"]));
    assert_eq!(run(&[is_not("energy", &["none"])]), strs(&["a"]));
}

#[test]
fn due_date_today_this_week_earlier_no_date() {
    assert_eq!(run(&[is("due", &["today"])]), strs(&["a"]));
    assert_eq!(run(&[is("due", &["week"])]), strs(&["a"]));
    assert_eq!(run(&[is("due", &["earlier"])]), strs(&["c"]));
    assert_eq!(run(&[is("due", &["none"])]), strs(&["b", "d"]));
    // Sunday is still this week; Monday isn't (weeks start on Monday).
    let due = |offset| Task {
        due_date: day(offset),
        ..task("x")
    };
    assert_eq!(values(&due(3), "due", &ctx()), strs(&["week"]));
    assert!(values(&due(4), "due", &ctx()).is_empty());
}

#[test]
fn scheduled_today_this_week_none_drifted() {
    assert_eq!(run(&[is("scheduled", &["drifted"])]), strs(&["b"]));
    assert_eq!(run(&[is("scheduled", &["week"])]), strs(&["c"]));
    assert_eq!(run(&[is("scheduled", &["none"])]), strs(&["a", "d"]));
    // A time that passed today is both Today and Drifted.
    let passed = Task {
        scheduled_at: day_at(0, 8),
        ..task("x")
    };
    assert_eq!(
        values(&passed, "scheduled", &ctx()),
        strs(&["today", "week", "drifted"])
    );
    // A done task never drifts.
    let done = Task {
        scheduled_at: day(-1),
        status: TaskStatus::Done,
        ..task("x")
    };
    assert!(values(&done, "scheduled", &ctx()).is_empty());
}

#[test]
fn the_yes_no_dimensions() {
    assert_eq!(run(&[is("queued", &["yes"])]), strs(&["a"]));
    assert_eq!(run(&[is("queued", &["no"])]), strs(&["b", "c", "d"]));
    assert_eq!(run(&[is("blocked", &["yes"])]), strs(&["b"]));
    assert_eq!(run(&[is("recurring", &["yes"])]), strs(&["b"]));
    assert_eq!(run(&[is("subtasks", &["yes"])]), strs(&["c"]));
    assert_eq!(run(&[is("attachments", &["yes"])]), strs(&["b"]));
    assert_eq!(run(&[is("attachments", &["no"])]), strs(&["a", "c", "d"]));
}

#[test]
fn combines_dimensions_with_and() {
    assert_eq!(
        run(&[is("tag", &["t1"]), is("priority", &["low"])]),
        strs(&["b"])
    );
    assert_eq!(
        run(&[
            is("assignee", &["u1"]),
            is_not("status", &["archived"]),
            is("due", &["today"])
        ]),
        strs(&["a"])
    );
    assert_eq!(run(&[]), strs(&["a", "b", "c", "d"]));
}

// describe("Status brings hidden tasks back")

#[test]
fn wont_do_joins_the_scope_only_when_status_asks_for_it() {
    assert!(shows_archived(&[is("status", &["archived"])], NO_LOOKUP));
    assert!(shows_archived(
        &[is("status", &["todo", "archived"])],
        NO_LOOKUP
    ));
    assert!(!shows_archived(
        &[is_not("status", &["archived"])],
        NO_LOOKUP
    ));
    assert!(!shows_archived(&[is("priority", &["high"])], NO_LOOKUP));
}

#[test]
fn asking_for_done_shows_done_tasks_whatever_completed_says() {
    assert!(shows_done(&[is("status", &["done"])], NO_LOOKUP));
    assert!(!shows_done(&[is_not("status", &["done"])], NO_LOOKUP));
}

#[test]
fn the_statuses_a_status_filter_lets_through_the_boards_groups() {
    let keys = |f: Option<StatusFilter>| -> Vec<&'static str> {
        [
            StatusKey::Backlog,
            StatusKey::Todo,
            StatusKey::InProgress,
            StatusKey::Done,
            StatusKey::Archived,
        ]
        .into_iter()
        .filter(|k| f.as_ref().is_some_and(|f| f.has(*k, None)))
        .map(StatusKey::as_str)
        .collect()
    };
    assert!(statuses_let_through(&[is("priority", &["high"])], NO_LOOKUP).is_none());
    assert_eq!(
        keys(statuses_let_through(
            &[is("status", &["archived"])],
            NO_LOOKUP
        )),
        ["archived"]
    );
    assert_eq!(
        keys(statuses_let_through(
            &[is("status", &["done", "todo"])],
            NO_LOOKUP
        )),
        ["todo", "done"]
    );
    // "Is not" never brings Won't do in.
    assert_eq!(
        keys(statuses_let_through(
            &[is_not("status", &["done"])],
            NO_LOOKUP
        )),
        ["todo", "in_progress"]
    );
}

// describe("Status filter on one project's statuses (MOD-240)")

fn category_of(id: &str) -> Option<TaskStatusCategory> {
    Some(match id {
        "building" | "review" => TaskStatusCategory::InProgress,
        "shipped" => TaskStatusCategory::Done,
        "wontdo" => TaskStatusCategory::WontDo,
        "later" => TaskStatusCategory::Backlog,
        _ => return None,
    })
}
const LOOKUP: CategoryOf<'static> = Some(&category_of);

fn project_task(id: &str, status_id: Option<&str>) -> Task {
    Task {
        status: TaskStatus::InProgress,
        status_id: status_id.map(Into::into),
        ..task(id)
    }
}
fn run_project(conditions: &[FilterCondition]) -> Vec<String> {
    let tasks = [
        Arc::new(project_task("building", Some("building"))),
        Arc::new(project_task("review", Some("review"))),
        Arc::new(project_task("legacy", None)),
    ];
    run_with(&tasks, conditions, &ctx())
}

#[test]
fn a_tasks_values_are_its_key_and_its_exact_status() {
    let cx = ctx();
    assert_eq!(
        values(&project_task("building", Some("building")), "status", &cx),
        strs(&["in_progress", "building"])
    );
    assert_eq!(
        values(&project_task("legacy", None), "status", &cx),
        strs(&["in_progress"])
    );
}

#[test]
fn matches_the_exact_status_and_older_category_values_still_match_by_category() {
    assert_eq!(
        run_project(&[is("status", &["building"])]),
        strs(&["building"])
    );
    assert_eq!(
        run_project(&[is_not("status", &["building"])]),
        strs(&["review", "legacy"])
    );
    assert_eq!(
        run_project(&[is("status", &["in_progress"])]),
        strs(&["building", "review", "legacy"])
    );
}

#[test]
fn a_status_of_a_closed_category_brings_its_tasks_in_like_the_category_does() {
    assert!(shows_done(&[is("status", &["shipped"])], LOOKUP));
    assert!(!shows_done(&[is("status", &["building"])], LOOKUP));
    assert!(shows_archived(&[is("status", &["wontdo"])], LOOKUP));
    assert!(shows_backlog(&[is("status", &["later"])], LOOKUP));
    // Unknown without the lookup (a status not loaded): nothing extra joins.
    assert!(!shows_done(&[is("status", &["shipped"])], NO_LOOKUP));
}

#[test]
fn lets_through_the_named_status_per_column_its_category_per_category_column() {
    let f = statuses_let_through(&[is("status", &["building"])], LOOKUP).unwrap();
    assert!(f.has(StatusKey::InProgress, Some("building")));
    assert!(!f.has(StatusKey::InProgress, Some("review")));
    assert!(f.has(StatusKey::InProgress, None));
    assert!(!f.has(StatusKey::Done, None));
    let not = statuses_let_through(&[is_not("status", &["building"])], LOOKUP).unwrap();
    assert!(!not.has(StatusKey::InProgress, Some("building")));
    assert!(not.has(StatusKey::InProgress, Some("review")));
    assert!(!not.has(StatusKey::Archived, Some("wontdo")));
}

// describe("Stored filters")

#[test]
fn keep_well_formed_conditions_normalised() {
    let stored = json!([
        { "dimension": "tag", "operator": "is", "values": ["t1", "t2"] },
        { "dimension": "blocked", "operator": "is", "values": ["no", "yes"] },
    ]);
    assert_eq!(
        sanitize_task_filters(&stored),
        vec![
            is("tag", &["t1", "t2"]),
            // A yes/no dimension keeps one value.
            is("blocked", &["yes"]),
        ]
    );
}

#[test]
fn keep_a_project_condition_so_a_view_saves_it_like_the_others_mod_141() {
    let stored =
        json!([{ "dimension": "project", "operator": "any_of", "values": ["inbox", "p1"] }]);
    assert_eq!(
        sanitize_task_filters(&stored),
        vec![is("project", &["inbox", "p1"])]
    );
}

#[test]
fn drop_junk_unknown_dimensions_and_operators_a_dimension_doesnt_offer() {
    assert!(sanitize_task_filters(&json!("junk")).is_empty());
    assert!(sanitize_task_filters(&json!([
        { "dimension": "mood", "operator": "is", "values": ["happy"] },
        { "dimension": "tag", "operator": "contains", "values": ["t1"] },
        { "dimension": "tag", "operator": "is", "values": [] },
        null,
    ]))
    .is_empty());
    // "is not" isn't offered on a yes/no dimension: it falls back to "is".
    assert_eq!(
        sanitize_task_filters(
            &json!([{ "dimension": "queued", "operator": "is_not", "values": ["yes"] }])
        ),
        vec![is("queued", &["yes"])]
    );
}

// describe("addFilterValue (a #tag or @name typed in search)")

#[test]
fn creates_the_condition_adds_to_it_never_removes() {
    let one = add_filter_value(&[], TaskFilterDimension::Tag, "t1");
    assert_eq!(one, vec![is("tag", &["t1"])]);
    let two = add_filter_value(&one, TaskFilterDimension::Tag, "t2");
    assert_eq!(two, vec![is("tag", &["t1", "t2"])]);
    assert_eq!(add_filter_value(&two, TaskFilterDimension::Tag, "t1"), two);
}

#[test]
fn turns_is_not_into_is_that_value() {
    assert_eq!(
        add_filter_value(
            &[is_not("assignee", &["u2"])],
            TaskFilterDimension::Assignee,
            "u2"
        ),
        vec![is("assignee", &["u2"])]
    );
}

// describe("captureSeed (U2-5)")

fn seed(tag_ids: &[&str]) -> CaptureSeed {
    CaptureSeed {
        tag_ids: strs(tag_ids),
        ..CaptureSeed::default()
    }
}

#[test]
fn pre_fills_the_filters_tag_assignee_and_priority() {
    assert_eq!(
        capture_seed(&[
            is("tag", &["t1"]),
            is("assignee", &["u2"]),
            is("priority", &["high"])
        ]),
        CaptureSeed {
            assignee_id: Some(Some("u2".into())),
            priority: Some(Some(PriorityLevel::High)),
            ..seed(&["t1"])
        }
    );
}

#[test]
fn is_any_of_gives_its_first_value_is_not_gives_nothing() {
    assert_eq!(
        capture_seed(&[is("tag", &["t2", "t1"]), is_not("priority", &["low"])]),
        seed(&["t2"])
    );
}

#[test]
fn unassigned_and_no_priority_seed_as_empty_no_tag_seeds_nothing() {
    assert_eq!(
        capture_seed(&[
            is("assignee", &["none"]),
            is("priority", &["none"]),
            is("tag", &["none"])
        ]),
        CaptureSeed {
            assignee_id: Some(None),
            priority: Some(None),
            ..seed(&[])
        }
    );
}

#[test]
fn other_dimensions_dont_seed() {
    assert_eq!(
        capture_seed(&[is("status", &["todo"]), is("due", &["today"])]),
        seed(&[])
    );
}

#[test]
fn a_project_filter_names_where_new_files_the_task_mod_141() {
    assert_eq!(
        capture_seed(&[is("project", &["p2", "p1"])]),
        CaptureSeed {
            project_id: Some(Some("p2".into())),
            ..seed(&[])
        }
    );
    // Inbox: the reader's own; "is not" says nothing.
    assert_eq!(
        capture_seed(&[is("project", &[INBOX_VALUE])]),
        CaptureSeed {
            project_id: Some(None),
            ..seed(&[])
        }
    );
    assert_eq!(capture_seed(&[is_not("project", &["p1"])]), seed(&[]));
    // Only a project the reader holds; the Inbox and a gone one are the
    // capture's own default (the Inbox).
    let live = strs(&["p1", "p2"]);
    assert_eq!(
        seeded_project(&capture_seed(&[is("project", &["p2"])]), &live),
        Some("p2".into())
    );
    assert_eq!(
        seeded_project(&capture_seed(&[is("project", &[INBOX_VALUE])]), &live),
        None
    );
    assert_eq!(
        seeded_project(&capture_seed(&[is("project", &["gone"])]), &live),
        None
    );
    assert_eq!(
        seeded_project(&capture_seed(&[is("tag", &["t1"])]), &live),
        None
    );
}
