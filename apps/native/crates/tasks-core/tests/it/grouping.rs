//! NT-18: the List's groups, ported from `display.test.ts` "Group by" (10 cases; "sorting first
//! keeps the order" is covered by the order tests of NT-9 and is not repeated), the grouping cases
//! of `status-groups.test.ts` (3) and `model.test.ts` (Backlog is its own group, last).

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use jiff::ZonedDateTime;
use moduo_contracts::model::{ProjectStatus, Task};
use moduo_contracts::vocab::{PriorityLevel, TaskStatus, TaskStatusCategory};
use moduo_tasks_core::grouping::{date_group_of, group_key_for, group_tasks, GroupContext};
use moduo_tasks_core::GroupBy;

fn now() -> ZonedDateTime {
    // Thursday 8 Oct 2026, 10:00.
    date(2026, 10, 8)
        .at(10, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
}

fn day(offset: i64, hour: i8) -> Option<String> {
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

fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: id.into(),
        position: id.into(),
        ..Task::default()
    }
}

fn ctx() -> GroupContext {
    GroupContext {
        now: Some(now()),
        ..GroupContext::default()
    }
}

fn arcs(tasks: Vec<Task>) -> Vec<Arc<Task>> {
    tasks.into_iter().map(Arc::new).collect()
}

fn groups_of(tasks: Vec<Task>, by: GroupBy, ctx: &GroupContext) -> Vec<(String, Vec<String>)> {
    group_tasks(&arcs(tasks), by, ctx)
        .into_iter()
        .map(|g| (g.label, g.tasks.into_iter().map(|t| t.id.clone()).collect()))
        .collect()
}

fn pairs(v: &[(&str, &[&str])]) -> Vec<(String, Vec<String>)> {
    v.iter()
        .map(|(l, ids)| (l.to_string(), ids.iter().map(|s| s.to_string()).collect()))
        .collect()
}

#[test]
fn date_earlier_today_tomorrow_five_names_later_no_date() {
    let mut t = vec![
        task("none"),
        Task {
            due_date: day(7, 0),
            ..task("later")
        },
        Task {
            scheduled_at: day(6, 9),
            ..task("wed")
        },
        Task {
            due_date: day(2, 0),
            ..task("sat")
        },
        Task {
            due_date: day(4, 0),
            ..task("mon")
        },
        Task {
            due_date: day(1, 0),
            ..task("tomorrow")
        },
        Task {
            scheduled_at: day(0, 8),
            ..task("today")
        },
        Task {
            due_date: day(-2, 0),
            ..task("earlier")
        },
    ];
    t.push(Task {
        due_date: day(9, 0),
        scheduled_at: day(1, 9),
        ..task("both")
    });
    assert_eq!(
        groups_of(t, GroupBy::Date, &ctx()),
        pairs(&[
            ("Earlier", &["earlier"]),
            ("Today", &["today"]),
            ("Tomorrow", &["tomorrow", "both"]),
            ("Saturday", &["sat"]),
            ("Monday", &["mon"]),
            ("Wednesday", &["wed"]),
            ("Later", &["later"]),
            ("No date", &["none"]),
        ])
    );
}

#[test]
fn date_is_rolling_the_same_five_names_on_any_weekday() {
    let saturday = date(2026, 10, 10)
        .at(10, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap();
    let at = |o: i64| day(2 + o, 9);
    let groups: Vec<&str> = (1..=7)
        .map(|o| {
            date_group_of(
                &Task {
                    due_date: at(o),
                    ..task("x")
                },
                &saturday,
            )
        })
        .collect();
    assert_eq!(
        groups,
        ["tomorrow", "day2", "day3", "day4", "day5", "day6", "later"]
    );
    let tasks: Vec<Task> = (2..=6)
        .map(|o| Task {
            due_date: at(o),
            ..task(&format!("d{o}"))
        })
        .collect();
    let c = GroupContext {
        now: Some(saturday),
        ..GroupContext::default()
    };
    let labels: Vec<String> = group_tasks(&arcs(tasks), GroupBy::Date, &c)
        .into_iter()
        .map(|g| g.label)
        .collect();
    assert_eq!(
        labels,
        ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
    );
}

#[test]
fn status_in_progress_first_then_to_do_done_wont_do() {
    let t = vec![
        Task {
            status: TaskStatus::Archived,
            ..task("w")
        },
        Task {
            status: TaskStatus::Done,
            ..task("d")
        },
        task("t"),
        Task {
            status: TaskStatus::InProgress,
            ..task("p")
        },
    ];
    assert_eq!(
        groups_of(t, GroupBy::Status, &ctx()),
        pairs(&[
            ("In progress", &["p"]),
            ("To do", &["t"]),
            ("Done", &["d"]),
            ("Won’t do", &["w"])
        ])
    );
}

#[test]
fn priority_high_medium_low_then_unset() {
    let t = vec![
        task("u"),
        Task {
            priority: Some(PriorityLevel::Low),
            ..task("l")
        },
        Task {
            priority: Some(PriorityLevel::High),
            ..task("h")
        },
        Task {
            priority: Some(PriorityLevel::Medium),
            ..task("m")
        },
    ];
    assert_eq!(
        groups_of(t, GroupBy::Priority, &ctx()),
        pairs(&[
            ("High priority", &["h"]),
            ("Medium priority", &["m"]),
            ("Low priority", &["l"]),
            ("Unset", &["u"])
        ])
    );
}

#[test]
fn assignee_members_in_picker_order_former_then_unassigned() {
    let t = vec![
        task("u"),
        Task {
            assignee_id: Some("gone".into()),
            ..task("x")
        },
        Task {
            assignee_id: Some("u2".into()),
            ..task("mike")
        },
        Task {
            assignee_id: Some("u1".into()),
            ..task("me")
        },
    ];
    let c = GroupContext {
        assignees: vec![("u1".into(), "You".into()), ("u2".into(), "Mike".into())],
        ..ctx()
    };
    assert_eq!(
        groups_of(t, GroupBy::Assignee, &c),
        pairs(&[
            ("You", &["me"]),
            ("Mike", &["mike"]),
            ("Former member", &["x"]),
            ("Unassigned", &["u"])
        ])
    );
}

#[test]
fn project_groups_follow_the_rail() {
    let t = vec![
        Task {
            bucket_id: "b2".into(),
            ..task("x")
        },
        Task {
            bucket_id: "inbox".into(),
            ..task("y")
        },
    ];
    let names = [("inbox", "INBOX"), ("b1", "B1"), ("b2", "B2")]
        .iter()
        .map(|(a, b)| (a.to_string(), b.to_string()))
        .collect();
    let c = GroupContext {
        bucket_names: names,
        bucket_order: vec!["inbox".into(), "b1".into(), "b2".into()],
        ..ctx()
    };
    assert_eq!(
        groups_of(t, GroupBy::Bucket, &c),
        pairs(&[("INBOX", &["y"]), ("B2", &["x"])])
    );
}

fn sections() -> Vec<(String, String, f64)> {
    vec![
        ("s2".into(), "Build".into(), 2.0),
        ("s1".into(), "Design".into(), 1.0),
    ]
}

#[test]
fn section_no_section_first_then_sections_in_order() {
    let t = vec![
        Task {
            section_id: Some(Some("s2".into())),
            ..task("a")
        },
        Task {
            section_id: Some(None),
            ..task("b")
        },
        Task {
            section_id: Some(Some("s1".into())),
            ..task("c")
        },
    ];
    let c = GroupContext {
        sections: sections(),
        ..ctx()
    };
    assert_eq!(
        groups_of(t, GroupBy::Section, &c),
        pairs(&[
            ("No section", &["b"]),
            ("Design", &["c"]),
            ("Build", &["a"])
        ])
    );
}

#[test]
fn section_with_no_sections_yet_is_the_plain_list() {
    let rows = arcs(vec![task("a"), task("b")]);
    let g = group_tasks(&rows, GroupBy::Section, &ctx());
    assert_eq!(g.len(), 1);
    assert_eq!((g[0].key.as_str(), g[0].label.as_str()), ("all", ""));
    assert_eq!(g[0].tasks, rows);
}

#[test]
fn team_by_name_a_team_gone_then_no_team() {
    let t = vec![
        Task {
            team_id: Some(Some("t1".into())),
            ..task("a")
        },
        Task {
            team_id: Some(None),
            ..task("b")
        },
        Task {
            team_id: Some(Some("t2".into())),
            ..task("c")
        },
        Task {
            team_id: Some(Some("gone".into())),
            ..task("d")
        },
    ];
    let c = GroupContext {
        teams: vec![
            ("t1".into(), "Sales".into()),
            ("t2".into(), "Design".into()),
        ],
        ..ctx()
    };
    assert_eq!(
        groups_of(t, GroupBy::Team, &c),
        pairs(&[
            ("Design", &["c"]),
            ("Sales", &["a"]),
            ("Former team", &["d"]),
            ("No team", &["b"])
        ])
    );
}

#[test]
fn no_grouping_is_one_group_called_all() {
    let rows = arcs(vec![task("a")]);
    let g = group_tasks(&rows, GroupBy::None, &ctx());
    assert_eq!(g[0].key, "all");
}

fn status(id: &str, category: TaskStatusCategory, name: &str, position: f64) -> ProjectStatus {
    ProjectStatus {
        id: id.into(),
        workspace_id: "w".into(),
        project_id: Some("p1".into()),
        category,
        name: name.into(),
        position,
        hidden: false,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

fn set() -> Vec<ProjectStatus> {
    use TaskStatusCategory as C;
    vec![
        status("later", C::Backlog, "Later", 0.0),
        status("todo", C::Todo, "To do", 0.0),
        status("building", C::InProgress, "Building", 0.0),
        status("review", C::InProgress, "In review", 1.0),
        status("shipped", C::Done, "Shipped", 0.0),
        status("wontdo", C::WontDo, "Won't do", 0.0),
    ]
}

fn st(id: &str, s: TaskStatus, c: TaskStatusCategory, sid: Option<&str>) -> Task {
    Task {
        status: s,
        status_category: Some(c),
        status_id: sid.map(String::from),
        ..task(id)
    }
}

#[test]
fn a_tasks_status_group_is_its_own_status_else_its_categorys_first() {
    use TaskStatusCategory as C;
    let review = st("b", TaskStatus::InProgress, C::InProgress, Some("review"));
    assert_eq!(
        group_key_for(&review, GroupBy::Status, &now(), &[]),
        "in_progress"
    );
    assert_eq!(
        group_key_for(&review, GroupBy::Status, &now(), &set()),
        "review"
    );
}

#[test]
fn one_group_per_project_status_in_flight_first() {
    use TaskStatusCategory as C;
    let t = vec![
        st("d", TaskStatus::Todo, C::Todo, Some("todo")),
        st("b", TaskStatus::InProgress, C::InProgress, Some("review")),
        st("a", TaskStatus::InProgress, C::InProgress, Some("building")),
        st("c", TaskStatus::InProgress, C::InProgress, None),
    ];
    let c = GroupContext {
        statuses: set(),
        ..ctx()
    };
    let g = group_tasks(&arcs(t), GroupBy::Status, &c);
    assert_eq!(
        g.iter().map(|g| g.label.as_str()).collect::<Vec<_>>(),
        ["Building", "In review", "To do"]
    );
    assert_eq!(
        g[0].tasks.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
        ["a", "c"]
    );
}

#[test]
fn across_projects_the_groups_stay_the_status_keys() {
    use TaskStatusCategory as C;
    let t = vec![
        st("d", TaskStatus::Todo, C::Todo, Some("todo")),
        st("b", TaskStatus::InProgress, C::InProgress, Some("review")),
    ];
    let g = group_tasks(&arcs(t), GroupBy::Status, &ctx());
    assert_eq!(
        g.iter()
            .map(|g| (g.key.as_str(), g.label.as_str()))
            .collect::<Vec<_>>(),
        [("in_progress", "In progress"), ("todo", "To do")]
    );
}

#[test]
fn backlog_is_its_own_group_last() {
    use TaskStatusCategory as C;
    let t = vec![
        st("parked", TaskStatus::Todo, C::Backlog, None),
        task("open"),
        st("doing", TaskStatus::InProgress, C::InProgress, None),
    ];
    let labels: Vec<String> = group_tasks(&arcs(t), GroupBy::Status, &ctx())
        .into_iter()
        .map(|g| g.label)
        .collect();
    assert_eq!(labels, ["In progress", "To do", "Backlog"]);
}
