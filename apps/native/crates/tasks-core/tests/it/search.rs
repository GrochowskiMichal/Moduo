//! NT-30: the Tasks search, ported one to one from `search.test.ts` (34 cases); split from
//! `filters.rs` to keep each test file under 32 KB.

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
fn arcs(tasks: Vec<Task>) -> Vec<Arc<Task>> {
    tasks.into_iter().map(Arc::new).collect()
}

fn all() -> Vec<Arc<Task>> {
    arcs(vec![a(), b(), c(), d()])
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

// ── search.test.ts ───────────────────────────────────────────────────────────

fn search(v: serde_json::Value) -> TasksSearch {
    validate_tasks_search(&v)
}
fn only(place: Option<&str>, view: Option<&str>, id: Option<&str>) -> TasksSearch {
    TasksSearch {
        place: place.map(Into::into),
        view: view.map(Into::into),
        id: id.map(Into::into),
    }
}

// describe("validateTasksSearch")

#[test]
fn keeps_a_non_empty_string_id() {
    assert_eq!(search(json!({ "id": "t1" })), only(None, None, Some("t1")));
}

#[test]
fn drops_an_empty_missing_or_non_string_id() {
    assert_eq!(search(json!({})), TasksSearch::default());
    assert_eq!(search(json!({ "id": "" })), TasksSearch::default());
}

#[test]
fn keeps_a_place_the_sidebar_opens_and_drops_any_other() {
    let uuid = "9d1c3a7e-1111-4222-8333-444455556666";
    assert_eq!(
        search(json!({ "place": "upcoming" })),
        only(Some("upcoming"), None, None)
    );
    let view = format!("view:{uuid}");
    for place in [
        "inbox",
        "today",
        "mine",
        "all",
        "trash",
        uuid,
        view.as_str(),
    ] {
        assert_eq!(
            search(json!({ "place": place })),
            only(Some(place), None, None)
        );
    }
    let tmp = format!("tmp-{uuid}");
    assert_eq!(
        search(json!({ "place": tmp })),
        only(Some(&tmp), None, None)
    );
    assert_eq!(
        search(json!({ "place": "view:all" })),
        TasksSearch::default()
    );
    assert_eq!(
        search(json!({ "place": format!("{uuid}'") })),
        TasksSearch::default()
    );
    // The task comes last, so the address bar ends with it (MOD-28).
    assert_eq!(
        search(json!({ "id": "t1", "place": "mine" })).keys(),
        ["place", "id"]
    );
    assert_eq!(
        search(json!({ "place": "settings" })),
        TasksSearch::default()
    );
    assert_eq!(search(json!({ "place": 3 })), TasksSearch::default());
    assert_eq!(search(json!({ "id": 42 })), TasksSearch::default());
    assert_eq!(search(json!({ "id": ["a"] })), TasksSearch::default());
}

#[test]
fn drops_unknown_params() {
    assert_eq!(
        search(json!({ "id": "t1", "junk": "x" })),
        only(None, None, Some("t1"))
    );
}

#[test]
fn keeps_a_saved_views_id_tv_u8_and_only_an_id() {
    let id = "0b6a7c64-1111-4222-8333-944455556666";
    assert_eq!(search(json!({ "view": id })), only(None, Some(id), None));
    assert_eq!(
        search(json!({ "id": "t1", "view": id })),
        only(None, Some(id), Some("t1"))
    );
    assert_eq!(search(json!({ "view": "all" })), TasksSearch::default());
    assert_eq!(
        search(json!({ "view": format!("{id}'") })),
        TasksSearch::default()
    );
    assert_eq!(search(json!({ "view": 7 })), TasksSearch::default());
}

// describe("resolveTasksDeepLink")

fn located(id: &str, bucket: &str) -> Task {
    Task {
        id: id.into(),
        bucket_id: bucket.into(),
        ..Task::default()
    }
}
fn deep_tasks() -> Vec<Arc<Task>> {
    arcs(vec![
        located("t1", "b1"),
        located("t2", "b-inbox"),
        located("sub1", "b1"),
    ])
}
fn buckets() -> Vec<String> {
    strs(&["b1", "b2"])
}
fn on_task(id: &str, scope: &str) -> TasksDeepLinkTarget {
    TasksDeepLinkTarget::Task {
        task_id: id.into(),
        scope: scope.into(),
    }
}

#[test]
fn resolves_a_task_id_to_the_task_scoped_to_its_bucket() {
    assert_eq!(
        resolve_tasks_deep_link("t1", &deep_tasks(), &buckets(), Some("b-inbox")),
        on_task("t1", "b1")
    );
}

#[test]
fn normalizes_an_inbox_tasks_scope_to_the_inbox_alias() {
    assert_eq!(
        resolve_tasks_deep_link("t2", &deep_tasks(), &buckets(), Some("b-inbox")),
        on_task("t2", "inbox")
    );
}

#[test]
fn resolves_a_bucket_id_a_project_deep_link_to_a_scope_only_target() {
    assert_eq!(
        resolve_tasks_deep_link("b2", &deep_tasks(), &buckets(), Some("b-inbox")),
        TasksDeepLinkTarget::Bucket { scope: "b2".into() }
    );
    assert_eq!(
        resolve_tasks_deep_link("b-inbox", &deep_tasks(), &buckets(), Some("b-inbox")),
        TasksDeepLinkTarget::Bucket {
            scope: "inbox".into()
        }
    );
}

#[test]
fn resolves_an_unknown_stale_id_to_none_graceful_degrade_ac() {
    assert_eq!(
        resolve_tasks_deep_link("nope", &deep_tasks(), &buckets(), Some("b-inbox")),
        TasksDeepLinkTarget::None
    );
}

#[test]
fn a_task_in_a_project_you_cant_see_opens_in_all_never_inbox_tv_p0_ac1_10() {
    let mut tasks = deep_tasks();
    tasks.push(Arc::new(located("assigned-to-me", "b-someone-elses")));
    assert_eq!(
        resolve_tasks_deep_link("assigned-to-me", &tasks, &buckets(), Some("b-inbox")),
        on_task("assigned-to-me", "all")
    );
}

#[test]
fn handles_a_missing_inbox_no_crash_on_a_fresh_workspace() {
    assert_eq!(
        resolve_tasks_deep_link("t1", &deep_tasks(), &buckets(), None),
        on_task("t1", "b1")
    );
}

// describe("taskMatchesQuery")

fn described(title: &str, description: &str) -> Task {
    Task {
        title: title.into(),
        description: description.into(),
        ..Task::default()
    }
}
fn capture_task() -> Task {
    described("Fix the Capture modal", "Assignee picker is too big")
}
fn numbered(number: i64) -> Task {
    Task {
        number: Some(number),
        ..capture_task()
    }
}

#[test]
fn matches_the_title_or_the_description_ignoring_case() {
    assert!(task_matches_query(&capture_task(), "capture", None));
    assert!(task_matches_query(&capture_task(), "PICKER", None));
    assert!(!task_matches_query(&capture_task(), "calendar", None));
}

#[test]
fn needs_every_word_wherever_it_is() {
    assert!(task_matches_query(&capture_task(), "modal big", None));
    assert!(!task_matches_query(&capture_task(), "modal small", None));
}

#[test]
fn finds_a_task_by_the_key_it_was_imported_under_tv_d16_ac3_6() {
    let imported = Task {
        imported_from: Some(Some(ImportedFrom {
            source: "linear".into(),
            key: "ENG-123".into(),
        })),
        ..capture_task()
    };
    assert!(task_matches_query(&imported, "eng-123", None));
    assert!(task_matches_query(&imported, "ENG-123 capture", None));
    assert!(!task_matches_query(&capture_task(), "ENG-123", None));
}

#[test]
fn finds_a_task_by_its_own_handle_however_its_typed_mod_126() {
    let t = numbered(99);
    for query in ["mod-99", "MOD-99", "Mod-99", "mod 99", "MOD-99 capture"] {
        assert!(task_matches_query(&t, query, Some("MOD")), "{query}");
    }
    assert!(!task_matches_query(&t, "mod-98", Some("MOD")));
    assert!(!task_matches_query(&t, "eng-99", Some("MOD")));
    assert!(!task_matches_query(&t, "MOD-99 calendar", Some("MOD")));
    // No key (a workspace without one) or no number yet (unsaved): no handle.
    assert!(!task_matches_query(&t, "mod-99", None));
    assert!(!task_matches_query(&capture_task(), "mod-99", Some("MOD")));
}

#[test]
fn only_a_whole_handle_counts_its_key_or_a_digit_alone_doesnt_find_every_task() {
    let seventeen = numbered(17);
    assert!(!task_matches_query(&seventeen, "mod-1", Some("MOD")));
    assert!(!task_matches_query(&seventeen, "mod-170", Some("MOD")));
    assert!(!task_matches_query(&seventeen, "7", Some("MOD")));
    assert!(!task_matches_query(&seventeen, "mod 1", Some("MOD")));
    // "mod" alone is a word like any other: "Fix the Capture modal" has it.
    assert!(task_matches_query(&seventeen, "mod", Some("MOD")));
    let plan = Task {
        title: "Plan Q3".into(),
        ..seventeen
    };
    assert!(!task_matches_query(&plan, "mod", Some("MOD")));
}

#[test]
fn an_empty_query_matches_everything() {
    assert!(task_matches_query(&capture_task(), "", None));
    assert!(task_matches_query(&capture_task(), "   ", None));
}

#[test]
fn reads_a_descriptions_words_never_its_html() {
    let rich = described(
        "Plan the offsite",
        r#"<p dir="ltr"><span style="white-space: pre-wrap;">Book the venue &amp; the bus</span></p>"#,
    );
    assert!(task_matches_query(&rich, "venue", None));
    assert!(task_matches_query(&rich, "venue & bus", None));
    for markup in ["span", "style", "pre-wrap", "dir", "ltr"] {
        assert!(!task_matches_query(&rich, markup, None), "{markup}");
    }
    // Plain text is read as it is, angle brackets included.
    assert!(task_matches_query(&described("x", "a <b> c"), "<b>", None));
}

#[test]
fn never_matches_the_title_an_older_reference_chip_stored_rf_1() {
    let with_chip = described(
        "Weekly sync",
        r#"<p>See <span data-lexical-entity-ref="true" data-entity-type="task" data-entity-id="t1">Acquire Northwind</span> first</p>"#,
    );
    assert!(!task_matches_query(&with_chip, "northwind", None));
    assert!(task_matches_query(&with_chip, "first", None));
}

#[test]
fn reads_a_markdown_descriptions_words_never_its_symbols_or_a_references_address_call_15() {
    let md = described(
        "Dogfood board",
        "**Adding an issue**\n- Put it in *Triage*\n- [x] snake_case `code`\n\nSee [task](moduo://task/11111111-1111-4111-8111-111111111111) by [Oct 17](moduo://date/2026-10-17), [the docs](https://example.com).",
    );
    assert!(task_matches_query(&md, "adding issue", None));
    assert!(task_matches_query(&md, "triage snake_case code", None));
    assert!(task_matches_query(&md, "oct 17", None));
    assert!(task_matches_query(&md, "the docs", None));
    for markup in ["**", "moduo", "11111111", "example.com", "[x]"] {
        assert!(!task_matches_query(&md, markup, None), "{markup}");
    }
}

#[test]
fn finds_the_same_words_in_a_description_whichever_way_its_stored() {
    let html = described(
        "x",
        r#"<p class="mb-2 last:mb-0"><b><strong class="font-semibold" style="white-space: pre-wrap;">Book</strong></b><span style="white-space: pre-wrap;"> the venue</span></p>"#,
    );
    let markdown = described("x", "**Book** the venue");
    for t in [&html, &markdown] {
        assert!(task_matches_query(t, "book the venue", None));
        assert!(!task_matches_query(t, "strong", None));
    }
    assert_eq!(
        description_words(&html.description).trim(),
        description_words(&markdown.description).trim()
    );
}

// describe("taskIdForHandle — ?id=MOD-142 (RF-1)")

fn numbered_id(id: &str, number: i64) -> Task {
    Task {
        id: id.into(),
        number: Some(number),
        ..Task::default()
    }
}
fn handle_tasks() -> Vec<Arc<Task>> {
    arcs(vec![numbered_id("a", 142), numbered_id("b", 7)])
}

#[test]
fn finds_the_loaded_task_by_its_number_under_the_current_key_any_case() {
    assert_eq!(
        task_id_for_handle("MOD-142", &handle_tasks(), Some("MOD")),
        Some("a".into())
    );
    assert_eq!(
        task_id_for_handle("mod-7", &handle_tasks(), Some("MOD")),
        Some("b".into())
    );
}

#[test]
fn leaves_another_key_an_unknown_number_or_no_key_to_the_server() {
    assert_eq!(
        task_id_for_handle("ML-142", &handle_tasks(), Some("MOD")),
        None
    );
    assert_eq!(
        task_id_for_handle("MOD-9", &handle_tasks(), Some("MOD")),
        None
    );
    assert_eq!(task_id_for_handle("MOD-142", &handle_tasks(), None), None);
}

#[test]
fn reads_a_space_as_the_hyphen_as_typed_in_cmd_k_mod_144() {
    assert_eq!(
        task_id_for_handle("mod 142", &handle_tasks(), Some("MOD")),
        Some("a".into())
    );
    assert_eq!(
        task_id_for_handle(" MOD  7 ", &handle_tasks(), Some("MOD")),
        Some("b".into())
    );
    // A key alone, a number alone or more words name no task.
    assert_eq!(
        task_id_for_handle("mod", &handle_tasks(), Some("MOD")),
        None
    );
    assert_eq!(
        task_id_for_handle("142", &handle_tasks(), Some("MOD")),
        None
    );
    assert_eq!(
        task_id_for_handle("mod 142 copy", &handle_tasks(), Some("MOD")),
        None
    );
}

// describe("a task link, either form (MOD-28)")

fn link_tasks() -> Vec<Arc<Task>> {
    arcs(vec![
        Task {
            bucket_id: "p1".into(),
            ..numbered_id("f2968388-7a0f-4cd7-9d01-7b9242ebc1ce", 142)
        },
        Task {
            bucket_id: "inbox".into(),
            ..numbered_id("b", 7)
        },
    ])
}

#[test]
fn what_the_app_writes_the_handle_and_an_old_link_the_id_open_the_same_task() {
    let tasks = link_tasks();
    let bucket_ids = strs(&["p1"]);
    let written = task_link_id(Some("MOD"), &tasks[0]);
    assert_eq!(written, "MOD-142");
    let from_handle = task_id_for_handle(&written, &tasks, Some("MOD"));
    assert_eq!(from_handle.as_deref(), Some(tasks[0].id.as_str()));
    let via_handle =
        resolve_tasks_deep_link(&from_handle.unwrap(), &tasks, &bucket_ids, Some("inbox"));
    let via_id = resolve_tasks_deep_link(&tasks[0].id, &tasks, &bucket_ids, Some("inbox"));
    assert_eq!(via_handle, on_task(&tasks[0].id, "p1"));
    assert_eq!(via_id, via_handle);
}

#[test]
fn a_task_without_a_number_yet_is_linked_and_opened_by_its_id() {
    let fresh = located("tmp-1", "inbox");
    assert_eq!(task_link_id(Some("MOD"), &fresh), "tmp-1");
    let mut tasks = link_tasks();
    tasks.push(Arc::new(fresh));
    assert_eq!(
        resolve_tasks_deep_link("tmp-1", &tasks, &strs(&["p1"]), Some("inbox")),
        on_task("tmp-1", "inbox")
    );
}

// describe("a handle link on refresh, back or forward (MOD-28)")

fn open_step(id: &str) -> HandleLinkStep {
    HandleLinkStep::Task { task_id: id.into() }
}

#[test]
fn opens_a_loaded_task_at_once_an_archived_projects_too() {
    let tasks = [numbered_id("open", 1), numbered_id("arch", 2)].map(Arc::new);
    assert_eq!(
        handle_link_step("MOD-1", &tasks, Some("MOD"), false),
        open_step("open")
    );
    assert_eq!(
        handle_link_step("MOD-2", &tasks, Some("MOD"), false),
        open_step("arch")
    );
}

#[test]
fn waits_for_done_wont_do_and_backlog_tasks_before_asking_the_server() {
    let live = [Arc::new(numbered_id("open", 1))];
    assert_eq!(
        handle_link_step("MOD-3", &live, Some("MOD"), false),
        HandleLinkStep::Wait
    );
    // Loaded now: the Done task opens here, no lookup.
    let loaded = [numbered_id("open", 1), numbered_id("done", 3)].map(Arc::new);
    assert_eq!(
        handle_link_step("MOD-3", &loaded, Some("MOD"), true),
        open_step("done")
    );
    // Still not here (an old key, a task not loaded): only then the server.
    assert_eq!(
        handle_link_step("ML-3", &live, Some("MOD"), true),
        HandleLinkStep::Lookup
    );
}

#[test]
fn tells_the_servers_no_such_task_from_a_lookup_that_couldnt_answer_offline() {
    assert_eq!(
        lookup_handle_link("MOD-9", |_| Ok::<_, String>(Some("t9".into()))),
        HandleLookup::Task {
            task_id: "t9".into()
        }
    );
    assert_eq!(
        lookup_handle_link("MOD-9", |_| Ok::<_, String>(None)),
        HandleLookup::Gone
    );
    assert_eq!(
        lookup_handle_link("MOD-9", |_| Err::<Option<String>, _>("Failed to fetch")),
        HandleLookup::Failed
    );
}

// describe("takeSearchTokens")

fn token_ctx() -> SearchTokenContext {
    SearchTokenContext {
        tags: vec![
            SearchTag {
                id: "t1".into(),
                name: "design".into(),
            },
            SearchTag {
                id: "t2".into(),
                name: "Bug".into(),
            },
            SearchTag {
                id: "t3".into(),
                name: "backend".into(),
            },
        ],
        people: vec![
            SearchPerson {
                user_id: "u1".into(),
                name: "Me".into(),
                is_me: true,
            },
            SearchPerson {
                user_id: "u2".into(),
                name: "Mike Grochowski".into(),
                is_me: false,
            },
            SearchPerson {
                user_id: "u3".into(),
                name: "Ola".into(),
                is_me: false,
            },
        ],
    }
}
fn tag(v: &str) -> SearchToken {
    SearchToken {
        dimension: TaskFilterDimension::Tag,
        value: v.into(),
    }
}
fn person(v: &str) -> SearchToken {
    SearchToken {
        dimension: TaskFilterDimension::Assignee,
        value: v.into(),
    }
}
fn taken(query: &str, tokens: Vec<SearchToken>) -> TakenSearch {
    TakenSearch {
        query: query.into(),
        tokens,
    }
}

#[test]
fn a_finished_tag_word_becomes_a_tag_value_and_leaves_the_query() {
    assert_eq!(
        take_search_tokens("modal #design ", &token_ctx(), false),
        taken("modal ", vec![tag("t1")])
    );
    assert_eq!(
        take_search_tokens("#bug ", &token_ctx(), false),
        taken("", vec![tag("t2")])
    );
}

#[test]
fn waits_while_the_word_is_still_being_typed_enter_finishes_it() {
    assert_eq!(
        take_search_tokens("#des", &token_ctx(), false),
        taken("#des", vec![])
    );
    assert_eq!(
        take_search_tokens("fix #des", &token_ctx(), true),
        taken("fix", vec![tag("t1")])
    );
}

#[test]
fn name_becomes_an_assignee_value_me_a_first_name_a_unique_prefix() {
    assert_eq!(
        take_search_tokens("@me ", &token_ctx(), false).tokens,
        vec![person("u1")]
    );
    assert_eq!(
        take_search_tokens("@mike ", &token_ctx(), false).tokens,
        vec![person("u2")]
    );
    assert_eq!(
        take_search_tokens("@ol ", &token_ctx(), false).tokens,
        vec![person("u3")]
    );
}

#[test]
fn several_at_once() {
    assert_eq!(
        take_search_tokens("#design @ola notes ", &token_ctx(), false),
        taken("notes ", vec![tag("t1"), person("u3")])
    );
}

#[test]
fn no_match_or_more_than_one_stays_text_so_do_123_and_c_sharp() {
    assert_eq!(
        take_search_tokens("#b ", &token_ctx(), false),
        taken("#b ", vec![])
    );
    assert_eq!(
        take_search_tokens("#123 ", &token_ctx(), false),
        taken("#123 ", vec![])
    );
    assert_eq!(
        take_search_tokens("C# ", &token_ctx(), false),
        taken("C# ", vec![])
    );
    assert_eq!(
        take_search_tokens("@nobody ", &token_ctx(), false),
        taken("@nobody ", vec![])
    );
}
