//! NT-38 contract: the Board's columns and lanes, one to one from
//! `apps/app/src/features/tasks/board-columns.test.ts` (all 20): a project's own statuses
//! with their category's icon, the categories (or shared names) across projects, sections, people,
//! teams, priorities, projects and areas; which always show and which hide when empty; what folds;
//! what a drop writes; what the "+" adds. Plus 3 for `moveInGrid` (`ui/board-keys.ts`): the
//! Board's cursor keys.
//!
//! The trap: a status column's "+" files into the status it was clicked on only when that status
//! isn't its category's first, and it reads the set of where the task files (the project, or your
//! Inbox's default set), never the board's.

use std::collections::HashMap;
use std::sync::Arc;

use moduo_contracts::model::{ProjectStatus, Task};
use moduo_contracts::vocab::{PriorityLevel, TaskStatus, TaskStatusCategory};
use moduo_tasks_core::board::{
    build_board_columns, build_board_lanes, effective_board_group, effective_lanes, move_in_grid,
    shared_status_names, AddSeed, BoardAdd, BoardAssignee, BoardBucket, BoardColumn, BoardContext,
    BoardMark, BoardSection, BoardTarget, GridDir,
};
use moduo_tasks_core::display::{BoardGroupBy, BoardLanes};
use moduo_tasks_core::filters::{
    statuses_let_through, FilterCondition, FilterOperator, TaskFilterDimension,
};
use moduo_tasks_core::statuses::StatusKey;

use TaskStatusCategory as C;

fn in_progress(value: &str) -> Vec<FilterCondition> {
    vec![FilterCondition {
        dimension: TaskFilterDimension::Status,
        operator: FilterOperator::Is,
        values: vec![value.to_string()],
    }]
}

fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: id.into(),
        position: id.into(),
        assignee_id: None,
        ..Task::default()
    }
}

fn with(id: &str, f: impl FnOnce(&mut Task)) -> Task {
    let mut t = task(id);
    f(&mut t);
    t
}

fn status(id: &str, project: Option<&str>, category: C, name: &str) -> ProjectStatus {
    status_at(id, project, category, name, 0.0, false)
}

fn status_at(
    id: &str,
    project: Option<&str>,
    category: C,
    name: &str,
    position: f64,
    hidden: bool,
) -> ProjectStatus {
    ProjectStatus {
        id: id.into(),
        workspace_id: "w".into(),
        project_id: project.map(Into::into),
        category,
        name: name.into(),
        position,
        hidden,
        created_at: "2026-10-01T00:00:00Z".into(),
        updated_at: "2026-10-01T00:00:00Z".into(),
    }
}

// A dev project: Backlog · Todo · In progress · In review · Done · Canceled.
fn dev() -> Vec<ProjectStatus> {
    vec![
        status("p1-backlog", Some("p1"), C::Backlog, "Backlog"),
        status("p1-todo", Some("p1"), C::Todo, "Todo"),
        status_at(
            "p1-doing",
            Some("p1"),
            C::InProgress,
            "In progress",
            0.0,
            false,
        ),
        status_at(
            "p1-review",
            Some("p1"),
            C::InProgress,
            "In review",
            1.0,
            false,
        ),
        status("p1-done", Some("p1"), C::Done, "Done"),
        status("p1-cancel", Some("p1"), C::WontDo, "Canceled"),
        status_at("p1-hidden", Some("p1"), C::Todo, "Ready", 5.0, true),
    ]
}

fn defaults() -> Vec<ProjectStatus> {
    vec![
        status("d-backlog", None, C::Backlog, "Backlog"),
        status("d-todo", None, C::Todo, "To do"),
        status("d-doing", None, C::InProgress, "In progress"),
        status("d-done", None, C::Done, "Done"),
        status("d-wont", None, C::WontDo, "Won't do"),
    ]
}

fn bucket(id: &str, is_system: bool, area: Option<&str>) -> BoardBucket {
    BoardBucket {
        id: id.into(),
        is_system,
        area_id: area.map(Into::into),
    }
}

fn ctx() -> BoardContext {
    BoardContext {
        scope: "p1".into(),
        group_by: BoardGroupBy::Status,
        inbox_id: Some("inbox".into()),
        can_edit: true,
        today: "2026-10-13".into(),
        statuses: [dev(), defaults()].concat(),
        buckets: vec![
            bucket("inbox", true, None),
            bucket("p1", false, Some("a1")),
            bucket("p2", false, None),
        ],
        bucket_names: HashMap::from([
            ("inbox".into(), "Inbox".into()),
            ("p1".into(), "Website".into()),
            ("p2".into(), "Studio".into()),
        ]),
        sections: vec![
            BoardSection::new("s2", "p1", "Week 2", 2.0),
            BoardSection::new("s1", "p1", "Week 1", 1.0),
            BoardSection::new("sx", "p2", "Elsewhere", 0.0),
        ],
        teams: vec![
            ("t2".into(), "Marketing".into()),
            ("t1".into(), "Design".into()),
        ],
        assignees: vec![
            BoardAssignee::new("me", "You", true),
            BoardAssignee::new("sam", "Sam", true),
            BoardAssignee::new("vic", "Vic", false),
        ],
        areas: vec![moduo_tasks_core::board::BoardArea {
            id: "a1".into(),
            name: "Clients".into(),
            color: Some("teal".into()),
            position: 0.0,
        }],
        status_filter: None,
        waiting: vec![],
    }
}

fn labels(cols: &[BoardColumn]) -> Vec<&str> {
    cols.iter().map(|c| c.label.as_str()).collect()
}

fn find<'a>(cols: &'a [BoardColumn], label: &str) -> &'a BoardColumn {
    cols.iter().find(|c| c.label == label).expect(label)
}

fn arcs(tasks: Vec<Task>) -> Vec<Arc<Task>> {
    tasks.into_iter().map(Arc::new).collect()
}

fn ids(tasks: &[Arc<Task>]) -> Vec<&str> {
    tasks.iter().map(|t| t.id.as_str()).collect()
}

fn status_mark(category: C) -> Option<BoardMark> {
    Some(BoardMark::Status { category })
}

fn add(project: Option<&str>, seed: AddSeed) -> BoardAdd {
    BoardAdd::Add {
        project_id: project.map(Into::into),
        section_id: None,
        seed,
    }
}

fn seed(status: C, own: Option<(&str, &str)>) -> AddSeed {
    AddSeed {
        status: Some(status),
        status_id: own.map(|o| o.0.to_string()),
        status_name: own.map(|o| o.1.to_string()),
        ..AddSeed::default()
    }
}

// describe("one project's board by status (53a)")

#[test]
fn shows_the_projects_own_statuses_in_category_order_each_with_its_categorys_icon() {
    let cols = build_board_columns(
        &[with("a", |t| {
            t.status_id = Some("p1-review".into());
            t.status = TaskStatus::InProgress;
        })]
        .map(Arc::new),
        &ctx(),
    );
    assert_eq!(
        labels(&cols),
        ["Backlog", "Todo", "In progress", "In review", "Done"]
    );
    let marks: Vec<_> = cols.iter().map(|c| c.mark.clone()).collect();
    assert_eq!(
        marks,
        [
            status_mark(C::Backlog),
            status_mark(C::Todo),
            status_mark(C::InProgress),
            status_mark(C::InProgress),
            status_mark(C::Done),
        ]
    );
    assert_eq!(ids(&find(&cols, "In review").tasks), ["a"]);
    assert!(cols.iter().all(|c| c.persistent));
}

#[test]
fn backlog_is_always_there_folded_53b_wont_do_and_hidden_statuses_only_while_in_use() {
    let cols = build_board_columns(&[], &ctx());
    assert_eq!(cols[0].label, "Backlog");
    assert!(cols[0].starts_folded);
    assert!(!labels(&cols).contains(&"Canceled"));
    assert!(!labels(&cols).contains(&"Ready"));
    let cols = build_board_columns(
        &[
            with("w", |t| {
                t.status = TaskStatus::Archived;
                t.status_id = Some("p1-cancel".into());
            }),
            with("r", |t| t.status_id = Some("p1-hidden".into())),
        ]
        .map(Arc::new),
        &ctx(),
    );
    assert!(find(&cols, "Canceled").starts_folded);
    assert!(labels(&cols).contains(&"Ready"));
}

#[test]
fn a_task_whose_status_isnt_read_yet_goes_to_its_categorys_first() {
    let cols = build_board_columns(
        &[with("a", |t| {
            t.status = TaskStatus::InProgress;
            t.status_id = None;
        })]
        .map(Arc::new),
        &ctx(),
    );
    assert_eq!(ids(&find(&cols, "In progress").tasks), ["a"]);
}

#[test]
fn a_drop_writes_the_status_by_id_a_status_filter_shows_what_it_lets_through() {
    let mut c = ctx();
    c.status_filter = statuses_let_through(&in_progress("in_progress"), None);
    let cols = build_board_columns(&[], &c);
    assert_eq!(labels(&cols), ["In progress", "In review"]);
    assert_eq!(
        cols[1].target,
        Some(BoardTarget::Status {
            key: StatusKey::InProgress,
            status_id: Some("p1-review".into()),
            name: None,
        })
    );
}

#[test]
fn a_status_filter_naming_one_status_shows_its_column_alone_mod_240() {
    let mut c = ctx();
    c.status_filter = statuses_let_through(&in_progress("p1-review"), None);
    let cols = build_board_columns(&[], &c);
    assert_eq!(labels(&cols), ["In review"]);
}

#[test]
fn the_plus_adds_into_the_project_with_the_category_and_its_own_status_when_not_the_first() {
    let cols = build_board_columns(&[], &ctx());
    assert_eq!(
        find(&cols, "Todo").add,
        add(Some("p1"), seed(C::Todo, None))
    );
    assert_eq!(
        find(&cols, "In review").add,
        add(
            Some("p1"),
            seed(C::InProgress, Some(("p1-review", "In review")))
        )
    );
    // A new task is never made finished.
    assert_eq!(find(&cols, "Done").add, BoardAdd::None);
}

#[test]
fn the_inbox_uses_the_workspace_default_set() {
    let mut c = ctx();
    c.scope = "inbox".into();
    let cols = build_board_columns(
        &[with("i", |t| t.bucket_id = "inbox".into())].map(Arc::new),
        &c,
    );
    assert_eq!(labels(&cols), ["Backlog", "To do", "In progress", "Done"]);
    assert_eq!(cols[1].add, add(None, seed(C::Todo, None)));
}

// describe('the "+" files into the status it was clicked on')

fn review_default() -> ProjectStatus {
    status_at("d-review", None, C::InProgress, "In review", 1.0, false)
}

#[test]
fn the_inboxs_board_a_default_set_status_that_isnt_its_categorys_first() {
    let mut c = ctx();
    c.scope = "inbox".into();
    c.statuses = [dev(), defaults(), vec![review_default()]].concat();
    let cols = build_board_columns(
        &[with("i", |t| t.bucket_id = "inbox".into())].map(Arc::new),
        &c,
    );
    assert_eq!(
        find(&cols, "In review").add,
        add(None, seed(C::InProgress, Some(("d-review", "In review"))))
    );
}

#[test]
fn my_tasks_shared_names_your_inboxs_status_of_that_name() {
    let base = [defaults(), vec![review_default()]].concat();
    let p2: Vec<_> = base
        .iter()
        .map(|s| ProjectStatus {
            id: format!("p2-{}", s.id),
            project_id: Some("p2".into()),
            ..s.clone()
        })
        .collect();
    let mut c = ctx();
    c.scope = "mine".into();
    c.statuses = [base, p2].concat();
    let cols = build_board_columns(
        &[with("a", |t| {
            t.bucket_id = "p2".into();
            t.status_id = Some("p2-d-review".into());
            t.status = TaskStatus::InProgress;
        })]
        .map(Arc::new),
        &c,
    );
    assert_eq!(
        find(&cols, "In review").add,
        add(None, seed(C::InProgress, Some(("d-review", "In review"))))
    );
}

// describe("boards across projects (53a, research §5)")

#[test]
fn group_by_category_backlog_and_wont_do_only_when_present_folded() {
    let tasks = arcs(vec![
        task("a"),
        with("b", |t| {
            t.bucket_id = "p2".into();
            t.status = TaskStatus::InProgress;
        }),
    ]);
    let mut c = ctx();
    c.scope = "all".into();
    c.statuses = vec![];
    let cols = build_board_columns(&tasks, &c);
    assert_eq!(labels(&cols), ["To do", "In progress", "Done"]);
    let col_ids: Vec<_> = cols.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(
        col_ids,
        [
            "col:status:todo",
            "col:status:in_progress",
            "col:status:done"
        ]
    );
    let mut more = tasks.clone();
    more.push(Arc::new(with("x", |t| {
        t.status = TaskStatus::Todo;
        t.status_category = Some(C::Backlog);
    })));
    let cols = build_board_columns(&more, &c);
    assert_eq!(cols[0].label, "Backlog");
    assert!(cols[0].starts_folded);
    // All shows no Inbox: its "+" says why there's nowhere to add (U10-6).
    assert_eq!(
        cols[1].add,
        BoardAdd::Disabled {
            reason: "Pick a project first".into()
        }
    );
}

#[test]
fn use_the_shared_names_when_every_project_in_view_has_the_same_ones() {
    let p2: Vec<_> = dev()
        .into_iter()
        .map(|s| ProjectStatus {
            id: s.id.replace("p1", "p2"),
            project_id: Some("p2".into()),
            ..s
        })
        .collect();
    let statuses = [dev(), p2, defaults()].concat();
    let tasks = arcs(vec![
        with("a", |t| {
            t.status_id = Some("p1-review".into());
            t.status = TaskStatus::InProgress;
        }),
        with("b", |t| {
            t.bucket_id = "p2".into();
            t.status_id = Some("p2-review".into());
            t.status = TaskStatus::InProgress;
        }),
        with("c", |t| {
            t.bucket_id = "p2".into();
            t.status_id = Some("p2-doing".into());
            t.status = TaskStatus::InProgress;
        }),
    ]);
    let mut c = ctx();
    c.statuses = statuses;
    assert!(shared_status_names(&tasks, &c).is_some());
    c.scope = "all".into();
    let cols = build_board_columns(&tasks, &c);
    let review = find(&cols, "In review");
    assert_eq!(ids(&review.tasks), ["a", "b"]);
    assert_eq!(
        review.target,
        Some(BoardTarget::Status {
            key: StatusKey::InProgress,
            status_id: None,
            name: Some("in review".into()),
        })
    );
    // One project with other names: back to the categories.
    let mut other = ctx();
    other.statuses = [
        dev(),
        defaults(),
        vec![status("p2-x", Some("p2"), C::Todo, "Ideas")],
    ]
    .concat();
    assert!(shared_status_names(&tasks, &other).is_none());
}

#[test]
fn the_five_usual_names_are_just_the_categories() {
    let copy = |p: &str| -> Vec<ProjectStatus> {
        defaults()
            .into_iter()
            .map(|s| ProjectStatus {
                id: format!("{p}-{}", s.id),
                project_id: Some(p.into()),
                ..s
            })
            .collect()
    };
    let tasks = arcs(vec![
        with("a", |t| t.bucket_id = "p2".into()),
        with("b", |t| t.bucket_id = "p3".into()),
    ]);
    let mut c = ctx();
    c.statuses = [copy("p2"), copy("p3")].concat();
    c.buckets = vec![bucket("p2", false, None), bucket("p3", false, None)];
    assert!(shared_status_names(&tasks, &c).is_none());
}

// describe("other groupings (call 22, default o)")

#[test]
fn sections_no_section_first_then_the_projects_sections_in_order_they_always_show() {
    let mut c = ctx();
    c.group_by = BoardGroupBy::Section;
    let cols = build_board_columns(
        &[
            with("a", |t| t.section_id = Some(Some("s2".into()))),
            task("b"),
        ]
        .map(Arc::new),
        &c,
    );
    assert_eq!(labels(&cols), ["No section", "Week 1", "Week 2"]);
    assert!(cols.iter().all(|c| c.persistent));
    assert_eq!(cols[2].section_id.as_deref(), Some("s2"));
    assert_eq!(
        cols[2].target,
        Some(BoardTarget::Section {
            value: Some("s2".into())
        })
    );
    assert_eq!(cols[0].target, Some(BoardTarget::Section { value: None }));
    assert_eq!(
        cols[1].add,
        BoardAdd::Add {
            project_id: Some("p1".into()),
            section_id: Some("s1".into()),
            seed: AddSeed::default(),
        }
    );
}

#[test]
fn section_only_inside_a_project_project_and_area_only_across_else_status() {
    let of = |scope: &str, g: BoardGroupBy| {
        let mut c = ctx();
        c.scope = scope.into();
        c.group_by = g;
        effective_board_group(&c)
    };
    assert_eq!(of("all", BoardGroupBy::Section), BoardGroupBy::Status);
    assert_eq!(of("inbox", BoardGroupBy::Section), BoardGroupBy::Status);
    assert_eq!(of("p1", BoardGroupBy::Bucket), BoardGroupBy::Status);
    assert_eq!(of("mine", BoardGroupBy::Area), BoardGroupBy::Area);
}

#[test]
fn people_members_a_former_member_then_unassigned_empty_ones_hide_viewers_take_no_drops() {
    let mut c = ctx();
    c.group_by = BoardGroupBy::Assignee;
    let cols = build_board_columns(
        &[
            with("a", |t| t.assignee_id = Some("sam".into())),
            with("b", |t| t.assignee_id = Some("gone".into())),
            task("c"),
        ]
        .map(Arc::new),
        &c,
    );
    assert_eq!(
        labels(&cols),
        ["You", "Sam", "Vic", "Former member", "Unassigned"]
    );
    assert!(cols.iter().all(|c| !c.persistent));
    assert_eq!(find(&cols, "Vic").target, None);
    assert_eq!(find(&cols, "Former member").target, None);
    assert_eq!(
        find(&cols, "Sam").target,
        Some(BoardTarget::Assignee {
            value: Some("sam".into())
        })
    );
}

#[test]
fn priorities_always_show_high_to_unset() {
    let mut c = ctx();
    c.group_by = BoardGroupBy::Priority;
    let cols = build_board_columns(
        &[with("a", |t| t.priority = Some(PriorityLevel::Low))].map(Arc::new),
        &c,
    );
    assert_eq!(
        labels(&cols),
        ["High priority", "Medium priority", "Low priority", "Unset"]
    );
    assert!(cols.iter().all(|c| c.persistent));
    assert_eq!(cols[3].target, Some(BoardTarget::Priority { value: None }));
}

#[test]
fn teams_by_name_then_no_team() {
    let mut c = ctx();
    c.group_by = BoardGroupBy::Team;
    let cols = build_board_columns(
        &[with("a", |t| t.team_id = Some(Some("t2".into())))].map(Arc::new),
        &c,
    );
    assert_eq!(labels(&cols), ["Design", "Marketing", "No team"]);
}

#[test]
fn projects_the_inbox_first_then_the_rail_areas_take_no_drops() {
    let tasks = arcs(vec![task("a"), with("b", |t| t.bucket_id = "p2".into())]);
    let mut c = ctx();
    c.scope = "all".into();
    c.group_by = BoardGroupBy::Bucket;
    let projects = build_board_columns(&tasks, &c);
    assert_eq!(labels(&projects), ["Inbox", "Website", "Studio"]);
    assert_eq!(
        projects[1].target,
        Some(BoardTarget::Project { value: "p1".into() })
    );
    c.group_by = BoardGroupBy::Area;
    let areas = build_board_columns(&tasks, &c);
    assert_eq!(labels(&areas), ["Clients", "No area"]);
    let by_area: Vec<_> = areas.iter().map(|c| ids(&c.tasks)).collect();
    assert_eq!(by_area, [vec!["a"], vec!["b"]]);
    assert!(areas
        .iter()
        .all(|c| c.target.is_none() && c.add == BoardAdd::None));
}

// describe("lanes (call 85)")

#[test]
fn only_lanes_with_tasks_in_the_lists_order_each_writes_its_field() {
    let tasks = arcs(vec![
        with("a", |t| t.assignee_id = Some("sam".into())),
        task("b"),
    ]);
    let lanes = build_board_lanes(&tasks, BoardLanes::Assignee, &ctx());
    let names: Vec<_> = lanes.iter().map(|l| l.label.as_str()).collect();
    assert_eq!(names, ["Sam", "Unassigned"]);
    assert_eq!(
        lanes[0].target,
        Some(BoardTarget::Assignee {
            value: Some("sam".into())
        })
    );
    assert_eq!(lanes[1].target, Some(BoardTarget::Assignee { value: None }));
    let by_priority = build_board_lanes(
        &[with("c", |t| t.priority = Some(PriorityLevel::High))].map(Arc::new),
        BoardLanes::Priority,
        &ctx(),
    );
    assert_eq!(
        by_priority[0].target,
        Some(BoardTarget::Priority {
            value: Some(PriorityLevel::High)
        })
    );
}

#[test]
fn project_lanes_never_move_a_task_to_another_project_only_across_projects() {
    let lanes = build_board_lanes(
        &[task("a"), with("b", |t| t.bucket_id = "p2".into())].map(Arc::new),
        BoardLanes::Bucket,
        &ctx(),
    );
    assert!(lanes.iter().all(|l| l.target.is_none()));
    assert_eq!(effective_lanes(BoardLanes::Bucket, "p1"), BoardLanes::None);
    assert_eq!(
        effective_lanes(BoardLanes::Bucket, "all"),
        BoardLanes::Bucket
    );
}

// moveInGrid (ui/board-keys.ts)

fn grid() -> Vec<(String, Vec<String>)> {
    let col =
        |id: &str, ids: &[&str]| (id.to_string(), ids.iter().map(|s| s.to_string()).collect());
    vec![
        col("c1", &["a", "b", "c"]),
        col("c2", &[]),
        col("c3", &["d"]),
    ]
}

#[test]
fn move_in_grid_up_and_down_within_a_column_none_at_an_edge() {
    let g = grid();
    assert_eq!(
        move_in_grid(&g, Some("b"), GridDir::Down).as_deref(),
        Some("c")
    );
    assert_eq!(
        move_in_grid(&g, Some("b"), GridDir::Up).as_deref(),
        Some("a")
    );
    assert_eq!(move_in_grid(&g, Some("a"), GridDir::Up), None);
    assert_eq!(move_in_grid(&g, Some("c"), GridDir::Down), None);
}

#[test]
fn move_in_grid_sideways_to_the_nearest_card_of_the_next_column_with_cards() {
    let g = grid();
    assert_eq!(
        move_in_grid(&g, Some("c"), GridDir::Right).as_deref(),
        Some("d")
    );
    assert_eq!(
        move_in_grid(&g, Some("d"), GridDir::Left).as_deref(),
        Some("a")
    );
    assert_eq!(move_in_grid(&g, Some("d"), GridDir::Right), None);
    assert_eq!(move_in_grid(&g, Some("a"), GridDir::Left), None);
}

#[test]
fn move_in_grid_with_nothing_selected_starts_at_the_first_card() {
    let g = grid();
    assert_eq!(move_in_grid(&g, None, GridDir::Up).as_deref(), Some("a"));
    assert_eq!(
        move_in_grid(&g, Some("gone"), GridDir::Right).as_deref(),
        Some("a")
    );
    assert_eq!(move_in_grid(&[], None, GridDir::Down), None);
}
