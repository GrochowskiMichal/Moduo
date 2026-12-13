//! NT-29: the Tasks display model, ported one to one from \`display.test.ts\` (38 cases).
//!
//! Ported in grouping.rs (NT-18), not repeated here: the "Group by" block's 10 cases
//! ("Date: Earlier · Today · …", "Date is rolling", "Status: In progress first", "Priority: high,
//! medium, low, then unset", "Assignee: members in picker order", "Project groups follow the rail",
//! "sorting first keeps the order inside every group", "Section (TV-U10)", "Section with no
//! sections yet", "Team: teams by name"). The 28 other cases are below; none was skipped.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::{PriorityLevel, TaskStatus};
use moduo_tasks_core::display::*;
use moduo_tasks_core::order::TaskOrder;
use moduo_tasks_core::GroupBy;
use serde_json::{json, Value};

fn day(offset: i64) -> Option<String> {
    let d = date(2026, 10, 8)
        .checked_add(jiff::Span::new().days(offset))
        .unwrap();
    Some(
        d.at(9, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap()
            .timestamp()
            .to_string(),
    )
}

fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "b1".into(),
        title: id.into(),
        position: id.into(),
        ..Task::default()
    }
}

fn ids(tasks: &[Arc<Task>]) -> Vec<String> {
    tasks.iter().map(|t| t.id.clone()).collect()
}

fn defaults(scope: &str) -> TasksDisplay {
    tasks_display_defaults(scope, RowPreset::Standard, TimelineRoleDefaults::default())
}

fn view_defaults(scope: &str) -> TasksViewPrefs {
    tasks_view_defaults(scope, None, None, None)
}

fn sanitize(raw: Value, scope: &str) -> TasksViewPrefs {
    sanitize_tasks_view(&raw, &view_defaults(scope), scope)
}

fn control_ids(scope: &str, layout: TaskLayout, rows: RowPreset) -> Vec<&'static str> {
    tasks_display_controls(scope, layout, GroupChoices::ALL, rows)
        .iter()
        .map(|c| c.id)
        .collect()
}

fn list_ids(scope: &str, layout: TaskLayout) -> Vec<&'static str> {
    control_ids(scope, layout, RowPreset::Standard)
}

fn option_labels(c: &DisplayControl) -> Vec<&'static str> {
    c.options.iter().map(|o| o.label).collect()
}

// ── Tasks Display — stored value ────────────────────────────────────────────

#[test]
fn defaults_standard_rows_board_by_status_all_by_project_mine_by_status() {
    let json = serde_json::to_value(tasks_display_base()).unwrap();
    assert_eq!(
        json,
        json!({
            "layout": "list",
            "group": "none",
            "boardGroup": "status",
            "boardLanes": "none",
            "cardDescription": "hidden",
            "order": "manual",
            "orderDir": "asc",
            "completed": "hidden",
            "subtasks": "nested",
            "rows": "standard",
            "properties": ["priority", "date", "assignee"],
            "detailedColumns": ["handle", "project", "status", "time", "waiting"],
            "timelineZoom": "month",
            "timelineGroup": "project",
            "colorBy": "none",
            "timelineShow": [],
            "timelineSubtasks": "hidden",
            "timelineDeps": "selected",
        })
    );
    assert_eq!(defaults("all").group, GroupBy::Bucket);
    assert_eq!(defaults("mine").group, GroupBy::Status);
    assert_eq!(defaults("b-42").group, GroupBy::Section);
    assert_eq!(defaults("inbox").group, GroupBy::None);
}

#[test]
fn timeline_opens_all_at_quarter_by_area_project_at_month_by_section() {
    let all = defaults("all");
    assert_eq!(
        (all.timeline_zoom, all.timeline_group),
        (TimelineZoom::Quarter, TimelineGroup::Area)
    );
    let project = defaults("b-42");
    assert_eq!(
        (project.timeline_zoom, project.timeline_group),
        (TimelineZoom::Month, TimelineGroup::Section)
    );
    let mine = defaults("mine");
    assert_eq!(
        (mine.timeline_zoom, mine.timeline_group),
        (TimelineZoom::Month, TimelineGroup::Project)
    );
    let student = tasks_display_defaults(
        "b-42",
        RowPreset::Standard,
        TimelineRoleDefaults { due_per_week: true },
    );
    assert_eq!(student.timeline_show, vec![TimelineShow::DuePerWeek]);
}

#[test]
fn scope_without_stored_layout_starts_with_the_old_workspace_wide_one() {
    assert_eq!(
        tasks_view_defaults("b1", Some(TaskLayout::Board), None, None)
            .display
            .layout,
        TaskLayout::Board
    );
    assert_eq!(view_defaults("b1").display.layout, TaskLayout::List);
    assert!(view_defaults("b1").filters.is_empty());
}

#[test]
fn keeps_every_stored_choice_it_still_offers_filters_included() {
    let stored = json!({
        "layout": "board",
        "group": "date",
        "boardGroup": "bucket",
        "boardLanes": "assignee",
        "cardDescription": "preview",
        "order": "priority",
        "orderDir": "desc",
        "completed": "week",
        "subtasks": "flat",
        "rows": "detailed",
        "properties": ["energy", "priority"],
        "detailedColumns": ["updated", "handle"],
        "timelineZoom": "year",
        "timelineGroup": "none",
        "colorBy": "project",
        "timelineShow": ["repeats", "undated"],
        "timelineSubtasks": "nested",
        "timelineDeps": "all",
        "filters": [{ "dimension": "priority", "operator": "is", "values": ["high"] }],
    });
    let mut expected = stored.clone();
    expected["properties"] = json!(["priority", "energy"]);
    expected["detailedColumns"] = json!(["handle", "updated"]);
    expected["timelineShow"] = json!(["undated", "repeats"]);
    assert_eq!(sanitize(stored, "all").to_json(), expected);
}

#[test]
fn falls_back_to_the_defaults_for_anything_it_does_not_know() {
    let stored = json!({
        "layout": "gallery",
        "group": "mood",
        "order": "random",
        "orderDir": "sideways",
        "completed": "forever",
        "subtasks": "deep",
        "rows": "compact",
        "properties": ["priority", "mood"],
        "timelineZoom": "decade",
        "timelineGroup": "area",
        "colorBy": "project",
        "timelineShow": ["gantt"],
        "detailedColumns": "all",
        "filters": [{ "dimension": "mood", "operator": "is", "values": ["happy"] }, "junk"],
    });
    let mut expected = TasksViewPrefs {
        display: tasks_display_base(),
        filters: vec![],
    };
    expected.display.group = GroupBy::Section;
    expected.display.timeline_group = TimelineGroup::Section;
    expected.display.properties = vec![RowProperty::Priority];
    expected.display.detailed_columns = vec![
        DetailedColumn::Handle,
        DetailedColumn::Status,
        DetailedColumn::Time,
        DetailedColumn::Waiting,
    ];
    assert_eq!(sanitize(stored, "b1"), expected);
    assert_eq!(sanitize(json!("junk"), "b1"), view_defaults("b1"));
}

#[test]
fn project_grouping_only_across_projects_even_from_storage() {
    let stored = json!({ "group": "bucket", "boardGroup": "bucket" });
    let one = sanitize(stored.clone(), "b1").display;
    assert_eq!(
        (one.group, one.board_group),
        (GroupBy::Section, BoardGroupBy::Status)
    );
    let all = sanitize(stored, "all").display;
    assert_eq!(
        (all.group, all.board_group),
        (GroupBy::Bucket, BoardGroupBy::Bucket)
    );
}

#[test]
fn section_grouping_only_inside_one_project_even_from_storage() {
    assert_eq!(
        sanitize(json!({ "group": "section" }), "all").display.group,
        GroupBy::Bucket
    );
    assert_eq!(
        sanitize(json!({ "group": "section" }), "b1").display.group,
        GroupBy::Section
    );
    assert_eq!(
        sanitize(json!({ "group": "team" }), "all").display.group,
        GroupBy::Team
    );
}

#[test]
fn v2_groupings_fall_back_to_the_scope_default() {
    for group in ["tag", "energy", "time", "due", "scheduled"] {
        assert_eq!(
            sanitize(json!({ "group": group }), "mine").display.group,
            GroupBy::Status
        );
    }
}

#[test]
fn is_remembered_per_workspace_and_scope() {
    assert_eq!(
        tasks_display_key("w1", "inbox").as_deref(),
        Some("moduo:tasks:view:w1:inbox")
    );
    assert_eq!(
        tasks_display_key("w1", "b-42").as_deref(),
        Some("moduo:tasks:view:w1:b-42")
    );
    assert_eq!(tasks_display_key("", "inbox"), None);
}

// ── Tasks Display — controls per scope and layout ───────────────────────────

#[test]
fn the_list_controls() {
    assert_eq!(
        list_ids("inbox", TaskLayout::List),
        vec![
            "layout",
            "group",
            "order",
            "completed",
            "subtasks",
            "rows",
            "properties"
        ]
    );
}

#[test]
fn columns_joins_only_the_lists_detailed_rows() {
    for scope in ["b1", "all", "inbox", "upcoming", "today"] {
        assert_eq!(
            control_ids(scope, TaskLayout::List, RowPreset::Detailed).last(),
            Some(&"detailedColumns")
        );
        assert!(
            !control_ids(scope, TaskLayout::List, RowPreset::Standard).contains(&"detailedColumns")
        );
        assert!(!control_ids(scope, TaskLayout::Board, RowPreset::Detailed)
            .contains(&"detailedColumns"));
        assert!(
            !control_ids(scope, TaskLayout::Timeline, RowPreset::Detailed)
                .contains(&"detailedColumns")
        );
    }
    let controls = tasks_display_controls(
        "b1",
        TaskLayout::List,
        GroupChoices::ALL,
        RowPreset::Detailed,
    );
    let columns = controls.last().unwrap();
    assert_eq!(columns.label, "Columns");
    assert_eq!(
        option_labels(columns),
        vec!["ID", "Project", "Status", "Time", "Waiting on", "Updated"]
    );
}

#[test]
fn columns_starts_with_project_only_across_projects_and_updated_off() {
    use DetailedColumn::*;
    let across = vec![Handle, Project, Status, Time, Waiting];
    let inside = vec![Handle, Status, Time, Waiting];
    for scope in ["all", "mine", "today", "upcoming", "wontdo"] {
        assert_eq!(defaults(scope).detailed_columns, across);
    }
    for scope in ["b-42", "inbox"] {
        assert_eq!(defaults(scope).detailed_columns, inside);
    }
    let old = json!({ "layout": "list", "rows": "detailed", "properties": ["priority"] });
    assert_eq!(
        sanitize(old.clone(), "b-42").display.detailed_columns,
        inside
    );
    assert_eq!(sanitize(old, "all").display.detailed_columns, across);
    assert!(sanitize(json!({ "detailedColumns": [] }), "all")
        .display
        .detailed_columns
        .is_empty());
}

#[test]
fn rows_is_standard_detailed() {
    let controls = tasks_display_controls(
        "b1",
        TaskLayout::List,
        GroupChoices::ALL,
        RowPreset::Standard,
    );
    let rows = controls.iter().find(|c| c.id == "rows").unwrap();
    assert_eq!(rows.label, "Rows");
    assert_eq!(option_labels(rows), vec!["Standard", "Detailed"]);
}

#[test]
fn group_by_choices_never_tag_or_energy() {
    let groups = |scope: &str, teams: bool| {
        let controls = tasks_display_controls(
            scope,
            TaskLayout::List,
            GroupChoices { teams, areas: true },
            RowPreset::Standard,
        );
        option_labels(controls.iter().find(|c| c.id == "group").unwrap())
    };
    assert_eq!(
        groups("all", true),
        vec!["Status", "Priority", "Assignee", "Team", "Date", "Project", "None"]
    );
    assert_eq!(
        groups("b1", true),
        vec!["Section", "Status", "Priority", "Assignee", "Team", "Date", "None"]
    );
    assert!(!groups("b1", false).contains(&"Team"));
    let every: Vec<&str> = GROUP_BYS.iter().map(|g| group_label(*g)).collect();
    for gone in ["Tag", "Energy", "Time", "Due date", "Scheduled", "Bucket"] {
        assert!(!every.contains(&gone));
    }
}

#[test]
fn the_board_says_group_by_never_columns_lanes_rows_and_description_too() {
    assert_eq!(
        list_ids("all", TaskLayout::Board),
        vec![
            "layout",
            "boardGroup",
            "boardLanes",
            "order",
            "completed",
            "subtasks",
            "rows",
            "properties",
            "cardDescription"
        ]
    );
    let option = |scope: &str, id: &str, teams: bool, areas: bool| {
        let controls = tasks_display_controls(
            scope,
            TaskLayout::Board,
            GroupChoices { teams, areas },
            RowPreset::Standard,
        );
        option_labels(controls.iter().find(|c| c.id == id).unwrap())
    };
    assert_eq!(
        option("all", "boardGroup", true, true),
        vec![
            "Status",
            "Assignee",
            "Team",
            "Priority",
            "Project",
            "Area",
            "Waiting on"
        ]
    );
    assert_eq!(
        option("b1", "boardGroup", true, true),
        vec![
            "Status",
            "Section",
            "Assignee",
            "Team",
            "Priority",
            "Waiting on"
        ]
    );
    assert!(!option("b1", "boardGroup", false, true).contains(&"Team"));
    assert!(!option("all", "boardGroup", true, false).contains(&"Area"));
    assert_eq!(
        option("all", "boardLanes", true, true),
        vec!["None", "Assignee", "Priority", "Project", "Team"]
    );
    assert_eq!(
        option("b1", "boardLanes", false, true),
        vec!["None", "Assignee", "Priority"]
    );
    assert_eq!(
        option("all", "cardDescription", true, true),
        vec!["Hidden", "Preview"]
    );
    let labels = |scope: &str, layout: TaskLayout| -> Vec<&'static str> {
        tasks_display_controls(scope, layout, GroupChoices::ALL, RowPreset::Standard)
            .iter()
            .map(|c| c.label)
            .collect()
    };
    for layout in [TaskLayout::List, TaskLayout::Board] {
        assert!(!labels("all", layout).contains(&"Columns"));
    }
    assert!(labels("b1", TaskLayout::Board).contains(&"Show on cards"));
}

#[test]
fn stored_board_grouping_a_scope_cannot_offer_falls_back_to_status() {
    let stored = json!({ "boardGroup": "section", "boardLanes": "bucket" });
    let all = sanitize(stored.clone(), "all").display;
    assert_eq!(
        (all.board_group, all.board_lanes),
        (BoardGroupBy::Status, BoardLanes::Bucket)
    );
    let one = sanitize(stored, "b1").display;
    assert_eq!(
        (one.board_group, one.board_lanes),
        (BoardGroupBy::Section, BoardLanes::None)
    );
}

#[test]
fn the_queue_is_a_line_up() {
    assert_eq!(
        list_ids("today", TaskLayout::List),
        vec!["layout", "rows", "properties"]
    );
    assert_eq!(
        list_ids("today", TaskLayout::Board),
        vec!["layout", "rows", "properties", "cardDescription"]
    );
}

#[test]
fn the_timeline_has_its_own_controls() {
    assert_eq!(
        list_ids("inbox", TaskLayout::Timeline),
        vec![
            "layout",
            "timelineGroup",
            "completed",
            "colorBy",
            "timelineDeps",
            "timelineShow",
            "timelineSubtasks"
        ]
    );
    assert_eq!(defaults("inbox").timeline_deps, TimelineDeps::Selected);
}

// ── Order by ────────────────────────────────────────────────────────────────

fn abc() -> Vec<Arc<Task>> {
    let mut a = task("a");
    a.due_date = day(3);
    a.priority = Some(PriorityLevel::Low);
    a.created_at = day(-3).unwrap();
    a.updated_at = day(-1).unwrap();
    let mut b = task("b");
    b.scheduled_at = day(1);
    b.priority = Some(PriorityLevel::High);
    b.created_at = day(-1).unwrap();
    b.updated_at = day(-5).unwrap();
    let mut c = task("c");
    c.due_date = day(1);
    c.scheduled_at = day(2);
    c.created_at = day(-2).unwrap();
    c.updated_at = day(-2).unwrap();
    vec![Arc::new(a), Arc::new(b), Arc::new(c)]
}

fn ordered(list: &[Arc<Task>], order: TaskOrder, dir: OrderDirection) -> Vec<String> {
    ids(&order_tasks(list, order, dir))
}

const ASC: OrderDirection = OrderDirection::Asc;

#[test]
fn manual_keeps_the_incoming_order() {
    assert_eq!(ordered(&abc(), TaskOrder::Manual, ASC), ["a", "b", "c"]);
}

#[test]
fn dates_run_earliest_first_no_date_last() {
    assert_eq!(ordered(&abc(), TaskOrder::Due, ASC), ["c", "a", "b"]);
    assert_eq!(ordered(&abc(), TaskOrder::Scheduled, ASC), ["b", "c", "a"]);
}

#[test]
fn priority_runs_high_to_none() {
    assert_eq!(ordered(&abc(), TaskOrder::Priority, ASC), ["b", "a", "c"]);
}

#[test]
fn created_and_updated_run_newest_first() {
    assert_eq!(ordered(&abc(), TaskOrder::Created, ASC), ["b", "c", "a"]);
    assert_eq!(ordered(&abc(), TaskOrder::Updated, ASC), ["a", "c", "b"]);
}

#[test]
fn ties_keep_the_manual_order() {
    let mut x = task("x");
    x.priority = Some(PriorityLevel::High);
    let mut y = task("y");
    y.priority = Some(PriorityLevel::High);
    assert_eq!(
        ordered(&[x, y].map(Arc::new), TaskOrder::Priority, ASC),
        ["x", "y"]
    );
}

#[test]
fn titles_a_to_z_numbers_in_order_statuses_in_progress_first() {
    let mut t10 = task("t10");
    t10.title = "Step 10".into();
    let mut t2 = task("t2");
    t2.title = "step 2".into();
    let mut blank = task("blank");
    blank.title = String::new();
    assert_eq!(
        ordered(&[t10, blank, t2].map(Arc::new), TaskOrder::Title, ASC),
        ["t2", "t10", "blank"]
    );
    let mut todo = task("todo");
    todo.status = TaskStatus::Todo;
    let mut doing = task("doing");
    doing.status = TaskStatus::InProgress;
    let mut done = task("done");
    done.status = TaskStatus::Done;
    assert_eq!(
        ordered(&[done, todo, doing].map(Arc::new), TaskOrder::Status, ASC),
        ["doing", "todo", "done"]
    );
}

#[test]
fn descending_turns_a_sort_around_and_no_value_stays_last() {
    assert_eq!(
        ordered(&abc(), TaskOrder::Due, OrderDirection::Desc),
        ["a", "c", "b"]
    );
    assert_eq!(
        ordered(&abc(), TaskOrder::Priority, OrderDirection::Desc),
        ["a", "b", "c"]
    );
}

#[test]
fn ids_run_in_number_order_both_ways_unsaved_last() {
    let numbered = |id: &str, n: Option<i64>| {
        let mut t = task(id);
        t.number = n;
        t
    };
    let mixed = [
        numbered("m10", Some(10)),
        numbered("unsaved", None),
        numbered("m999", Some(999)),
        numbered("m2", Some(2)),
    ]
    .map(Arc::new);
    assert_eq!(
        ordered(&mixed, TaskOrder::Id, ASC),
        ["m2", "m10", "m999", "unsaved"]
    );
    assert_eq!(
        ordered(&mixed, TaskOrder::Id, OrderDirection::Desc),
        ["m999", "m10", "m2", "unsaved"]
    );
}

#[test]
fn order_by_offers_id_last_on_the_list_and_the_board() {
    for layout in [TaskLayout::List, TaskLayout::Board] {
        let controls =
            tasks_display_controls("all", layout, GroupChoices::ALL, RowPreset::Standard);
        let order = controls.iter().find(|c| c.id == "order").unwrap();
        let last = order.options.last().unwrap();
        assert_eq!((last.value, last.label), ("id", "ID"));
    }
    assert_eq!(
        sanitize(json!({ "order": "id" }), "b1").display.order,
        TaskOrder::Id
    );
}

// ── Detailed headers (TV-U10) ───────────────────────────────────────────────

#[test]
fn ascending_then_descending_then_back_to_the_views_own_order() {
    let mut state = HeaderSort {
        order: TaskOrder::Manual,
        order_dir: ASC,
    };
    state = next_header_sort(state, TaskOrder::Due, TaskOrder::Manual);
    assert_eq!(
        state,
        HeaderSort {
            order: TaskOrder::Due,
            order_dir: ASC
        }
    );
    state = next_header_sort(state, TaskOrder::Due, TaskOrder::Manual);
    assert_eq!(
        state,
        HeaderSort {
            order: TaskOrder::Due,
            order_dir: OrderDirection::Desc
        }
    );
    state = next_header_sort(state, TaskOrder::Due, TaskOrder::Manual);
    assert_eq!(
        state,
        HeaderSort {
            order: TaskOrder::Manual,
            order_dir: ASC
        }
    );
    let due_desc = HeaderSort {
        order: TaskOrder::Due,
        order_dir: OrderDirection::Desc,
    };
    assert_eq!(
        next_header_sort(due_desc, TaskOrder::Title, TaskOrder::Manual),
        HeaderSort {
            order: TaskOrder::Title,
            order_dir: ASC
        }
    );
    assert_eq!(
        next_header_sort(due_desc, TaskOrder::Due, TaskOrder::Due),
        HeaderSort {
            order: TaskOrder::Due,
            order_dir: ASC
        }
    );
}
