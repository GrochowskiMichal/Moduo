//! NT-46: the Timeline's rows, ported one to one from `timeline-rows.test.ts` (19 cases). None
//! skipped. The JS device-local dates are read in Europe/Warsaw.

use std::collections::HashSet;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use jiff::Timestamp;
use moduo_contracts::model::{Area, Bucket, Section, Task, TaskSession};
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_core::timeline::*;

fn tz() -> TimeZone {
    TimeZone::get("Europe/Warsaw").expect("tzdb")
}
fn local(m0: i8, d: i8, h: i8) -> Timestamp {
    date(2026, m0 + 1, d)
        .at(h, 0, 0, 0)
        .to_zoned_datetime(tz())
        .unwrap()
        .timestamp()
}
fn iso(m0: i8, d: i8, h: i8) -> String {
    local(m0, d, h).to_string()
}
fn today() -> Day {
    day_num_of(2026, 9, 13)
}
fn d(date: i64) -> Day {
    day_num_of(2026, 9, date)
}
fn dm(date: i64, month: i64) -> Day {
    day_num_of(2026, month, date)
}
/// `key(date, month = 10)`: a 1-based month.
fn key(date: u32) -> Option<String> {
    keym(date, 10)
}
fn keym(date: u32, month: u32) -> Option<String> {
    Some(format!("2026-{month:02}-{date:02}"))
}

fn project(id: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w1".into(),
        owner_id: "me".into(),
        name: id.into(),
        is_system: false,
        group: None,
        position: id.into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn section(
    id: &str,
    project_id: &str,
    position: f64,
    starts: Option<String>,
    ends: Option<String>,
) -> Section {
    Section {
        id: id.into(),
        workspace_id: "w1".into(),
        project_id: project_id.into(),
        name: id.into(),
        position,
        starts_on: starts,
        ends_on: ends,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

fn task(id: &str, bucket: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: bucket.into(),
        title: id.into(),
        position: id.into(),
        status_category: Some(TaskStatusCategory::Todo),
        ..Task::default()
    }
}
fn due(mut t: Task, on: Option<String>) -> Task {
    t.due_on = on;
    t
}
fn in_section(t: Task, s: &str, on: Option<String>, pos: Option<&str>) -> Task {
    let mut t = due(t, on);
    t.section_id = Some(Some(s.into()));
    if let Some(p) = pos {
        t.position = p.into();
    }
    t
}
fn done(mut t: Task) -> Task {
    t.status = TaskStatus::Done;
    t.status_category = Some(TaskStatusCategory::Done);
    t
}
fn child(mut t: Task, parent: &str) -> Task {
    t.parent_id = Some(parent.into());
    t
}

fn area() -> Area {
    Area {
        id: "clients".into(),
        workspace_id: "w1".into(),
        name: "Clients".into(),
        color: None,
        position: 0.0,
        shared: true,
        created_by: None,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

fn acme() -> Bucket {
    Bucket {
        area_id: Some(Some("clients".into())),
        starts_on: Some(key(1)),
        target_on: Some(keym(7, 11)),
        ..project("acme")
    }
}
fn north() -> Bucket {
    Bucket {
        area_id: Some(Some("clients".into())),
        ..project("north")
    }
}
fn loose() -> Bucket {
    project("loose")
}
fn inbox() -> Bucket {
    Bucket {
        is_system: true,
        ..project("inbox")
    }
}

fn sections() -> Vec<Section> {
    vec![
        section("design", "acme", 1.0, key(13), key(24)),
        section("build", "acme", 2.0, None, keym(7, 11)),
    ]
}

fn arcs(tasks: Vec<Task>) -> Vec<Arc<Task>> {
    tasks.into_iter().map(Arc::new).collect()
}

fn tasks() -> Vec<Arc<Task>> {
    arcs(vec![
        in_section(task("logo", "acme"), "design", key(14), Some("a1")),
        in_section(task("late", "acme"), "design", key(9), Some("a2")),
        in_section(task("moodboard", "acme"), "design", None, Some("a3")),
        in_section(task("pdf", "acme"), "build", keym(7, 11), None),
        done(in_section(
            task("shipped", "acme"),
            "build",
            keym(5, 11),
            None,
        )),
        due(task("north-1", "north"), key(20)),
        due(task("north-2", "north"), key(30)),
        task("undated", "north"),
    ])
}

fn session(id: &str, task_id: &str, m0: i8, day: i8, h: i8) -> TaskSession {
    TaskSession {
        id: id.into(),
        workspace_id: "w1".into(),
        task_id: task_id.into(),
        user_id: Some("me".into()),
        starts_at: iso(m0, day, h),
        ends_at: iso(m0, day, h + 1),
        updated_at: String::new(),
    }
}
fn sessions() -> Vec<TaskSession> {
    vec![session("s1", "moodboard", 9, 15, 14)]
}

/// The fixture's owned data; `input()` borrows it as the TS `input(over)` does.
struct Fx {
    tasks: Vec<Arc<Task>>,
    all_tasks: Option<Vec<Arc<Task>>>,
    projects: Vec<Bucket>,
    areas: Vec<Area>,
    sections: Vec<Section>,
    sessions: Vec<TaskSession>,
    expanded: HashSet<String>,
    folded: HashSet<String>,
    tz: TimeZone,
    scope: TimelineScope,
    group: TimelineGroup,
    subtasks: TimelineSubtasks,
    show_undated: bool,
    show_sessions: bool,
    filtering: bool,
    hide_done: bool,
}

fn fx() -> Fx {
    Fx {
        tasks: tasks(),
        all_tasks: None,
        projects: vec![acme(), north(), loose()],
        areas: vec![area()],
        sections: sections(),
        sessions: sessions(),
        expanded: HashSet::new(),
        folded: HashSet::new(),
        tz: tz(),
        scope: TimelineScope::Workspace,
        group: TimelineGroup::Area,
        subtasks: TimelineSubtasks::Hidden,
        show_undated: false,
        show_sessions: false,
        filtering: false,
        hide_done: true,
    }
}

fn in_project(id: &str) -> Fx {
    Fx {
        scope: TimelineScope::Project(id.into()),
        ..fx()
    }
}

fn hide_done(t: &Task) -> bool {
    t.status == TaskStatus::Done
}
fn hide_none(_: &Task) -> bool {
    false
}
fn person(id: &str) -> String {
    id.to_string()
}

fn build(f: &Fx) -> TimelineRowsResult<'_> {
    let input = TimelineRowsInput {
        scope: f.scope.clone(),
        tasks: &f.tasks,
        all_tasks: f.all_tasks.as_deref(),
        projects: &f.projects,
        areas: &f.areas,
        sections: &f.sections,
        sessions: &f.sessions,
        group: f.group,
        subtasks: f.subtasks,
        show_undated: f.show_undated,
        show_sessions: f.show_sessions,
        is_hidden: if f.hide_done { &hide_done } else { &hide_none },
        expanded: &f.expanded,
        folded: &f.folded,
        today: today(),
        now: local(9, 13, 10),
        filtering: f.filtering,
        inbox_id: Some("inbox"),
        person_name: &person,
        tz: &f.tz,
    };
    build_timeline_rows(&input)
}

fn shape(rows: &[TimelineRow]) -> Vec<String> {
    rows.iter()
        .map(|r| match r {
            TimelineRow::Task { task, .. } => format!("task:{}", task.id),
            TimelineRow::Project {
                project, expanded, ..
            } => {
                format!("project:{}{}", project.id, if *expanded { "+" } else { "" })
            }
            TimelineRow::Section { section, .. } => {
                format!("section:{}", section.map_or("none", |s| s.id.as_str()))
            }
            TimelineRow::Area { label, .. } => format!("area:{label}"),
            TimelineRow::Group { label, .. } => format!("group:{label}"),
        })
        .collect()
}

struct TaskRowView {
    depth: usize,
    point: Option<TimelinePoint>,
    band: Option<DaySpan>,
    session_days: Vec<Day>,
}

fn task_row(rows: &[TimelineRow], id: &str) -> TaskRowView {
    for r in rows {
        if let TimelineRow::Task {
            task,
            depth,
            point,
            band,
            session_days,
            ..
        } = r
        {
            if task.id == id {
                return TaskRowView {
                    depth: *depth,
                    point: *point,
                    band: *band,
                    session_days: session_days.clone(),
                };
            }
        }
    }
    panic!("no row for {id}")
}

fn section_row<'r, 'a>(rows: &'r [TimelineRow<'a>], id: &str) -> &'r TimelineRow<'a> {
    rows.iter()
        .find(|r| matches!(r, TimelineRow::Section { section: Some(s), .. } if s.id == id))
        .expect("section row")
}

fn s(v: &[&str]) -> Vec<String> {
    v.iter().map(|x| x.to_string()).collect()
}

// ── rows follow the scope (AC9.1) ───────────────────────────────────────────

#[test]
fn all_loose_projects_first_then_each_areas_projects_no_inbox_no_tasks() {
    let f = Fx {
        projects: vec![acme(), north(), loose(), inbox()],
        ..fx()
    };
    assert_eq!(
        shape(&build(&f).rows),
        s(&[
            "project:loose",
            "area:Clients",
            "project:acme",
            "project:north"
        ])
    );
}

#[test]
fn all_a_project_expands_into_its_sections_and_their_tasks() {
    let f = Fx {
        expanded: ["acme".to_string()].into(),
        ..fx()
    };
    let rows = build(&f).rows;
    assert_eq!(
        shape(&rows),
        s(&[
            "project:loose",
            "area:Clients",
            "project:acme+",
            "section:design",
            "task:logo",
            "task:late",
            "task:moodboard",
            "section:build",
            "task:pdf",
            "project:north"
        ])
    );
    let first = rows
        .iter()
        .find(|r| matches!(r, TimelineRow::Section { .. }))
        .unwrap();
    assert!(matches!(first, TimelineRow::Section { depth: 1, .. }));
    assert_eq!(task_row(&rows, "logo").depth, 2);
}

#[test]
fn all_with_a_filter_lists_only_projects_with_a_match() {
    let f = Fx {
        filtering: true,
        tasks: tasks()
            .into_iter()
            .filter(|t| t.bucket_id == "north")
            .collect(),
        ..fx()
    };
    assert_eq!(
        shape(&build(&f).rows),
        s(&["area:Clients", "project:north"])
    );
}

#[test]
fn a_filter_lists_only_matching_sections_the_bar_and_progress_stay_whole() {
    let f = Fx {
        filtering: true,
        tasks: tasks().into_iter().filter(|t| t.id == "pdf").collect(),
        all_tasks: Some(tasks()),
        ..in_project("acme")
    };
    let rows = build(&f).rows;
    assert_eq!(
        shape(&rows),
        s(&["project:acme", "section:build", "task:pdf"])
    );
    assert!(matches!(
        rows[0],
        TimelineRow::Project {
            progress: Progress { done: 1, total: 5 },
            ..
        }
    ));
}

#[test]
fn inside_a_project_the_project_row_then_sections_with_their_tasks() {
    let f = in_project("acme");
    assert_eq!(
        shape(&build(&f).rows),
        s(&[
            "project:acme",
            "section:design",
            "task:logo",
            "task:late",
            "task:moodboard",
            "section:build",
            "task:pdf"
        ])
    );
}

#[test]
fn a_folded_section_keeps_its_row_and_hides_its_tasks() {
    let f = Fx {
        folded: [section_row_key("acme", Some("design"))].into(),
        ..in_project("acme")
    };
    assert_eq!(
        shape(&build(&f).rows),
        s(&[
            "project:acme",
            "section:design",
            "section:build",
            "task:pdf"
        ])
    );
}

#[test]
fn everywhere_else_tasks_by_project_inbox_first_or_by_assignee() {
    let mut all = vec![Arc::new(due(task("mine", "inbox"), key(16)))];
    all.extend(tasks());
    let f = Fx {
        scope: TimelineScope::Tasks,
        group: TimelineGroup::Project,
        tasks: all,
        ..fx()
    };
    let groups: Vec<String> = shape(&build(&f).rows)
        .into_iter()
        .filter(|x| x.starts_with("group"))
        .collect();
    assert_eq!(groups, s(&["group:Inbox", "group:acme", "group:north"]));
    let mut a = due(task("a", "acme"), key(20));
    a.assignee_id = Some("zoe".into());
    let b = due(task("b", "acme"), key(18));
    let mut c = due(task("c", "north"), key(22));
    c.assignee_id = Some("ann".into());
    let f = Fx {
        scope: TimelineScope::Tasks,
        group: TimelineGroup::Assignee,
        tasks: arcs(vec![a, b, c]),
        ..fx()
    };
    assert_eq!(
        shape(&build(&f).rows),
        s(&[
            "group:ann",
            "task:c",
            "group:zoe",
            "task:a",
            "group:Unassigned",
            "task:b"
        ])
    );
}

// ── tasks are points (AC9.2, AC2.3) ─────────────────────────────────────────

fn acme_all_shown() -> Fx {
    Fx {
        hide_done: false,
        ..in_project("acme")
    }
}

#[test]
fn a_due_date_is_a_point_on_its_day_a_late_one_is_muted_never_moved() {
    let f = acme_all_shown();
    let rows = build(&f).rows;
    let logo = task_row(&rows, "logo").point.unwrap();
    assert_eq!(
        (logo.day, logo.kind, logo.late),
        (d(14), PointKind::Due, false)
    );
    let late = task_row(&rows, "late").point.unwrap();
    assert_eq!(
        (late.day, late.kind, late.late),
        (d(9), PointKind::Due, true)
    );
}

#[test]
fn sessions_only_a_hollow_point_on_the_next_session() {
    let f = acme_all_shown();
    let p = task_row(&build(&f).rows, "moodboard").point.unwrap();
    assert_eq!((p.day, p.kind), (d(15), PointKind::Session));
}

#[test]
fn done_is_hidden_unless_display_shows_done_then_closed_never_late() {
    let f = acme_all_shown();
    let p = task_row(&build(&f).rows, "shipped").point.unwrap();
    assert!(p.closed && !p.late);
    let hidden = in_project("acme");
    assert!(!shape(&build(&hidden).rows).contains(&"task:shipped".to_string()));
}

#[test]
fn undated_tasks_get_rows_only_with_show_undated_and_are_counted_for_no_date() {
    let off_fx = in_project("north");
    let off = build(&off_fx);
    assert!(!shape(&off.rows).contains(&"task:undated".to_string()));
    assert_eq!(off.undated, 1);
    let on_fx = Fx {
        show_undated: true,
        ..in_project("north")
    };
    assert_eq!(task_row(&build(&on_fx).rows, "undated").point, None);
}

#[test]
fn subtasks_are_hidden_by_default_nested_under_their_parent_when_shown() {
    let pair = || {
        arcs(vec![
            due(task("parent", "north"), key(20)),
            child(due(task("kid", "north"), key(21)), "parent"),
        ])
    };
    let hidden = Fx {
        tasks: pair(),
        ..in_project("north")
    };
    assert_eq!(
        shape(&build(&hidden).rows),
        s(&["project:north", "task:parent"])
    );
    let nested = Fx {
        tasks: pair(),
        subtasks: TimelineSubtasks::Nested,
        ..in_project("north")
    };
    let rows = build(&nested).rows;
    assert_eq!(
        shape(&rows),
        s(&["project:north", "task:parent", "task:kid"])
    );
    assert_eq!(task_row(&rows, "parent").depth, 1);
    assert_eq!(task_row(&rows, "kid").depth, 2);
    let mut before = due(task("before", "north"), key(19));
    before.position = "a".into();
    let mut parent = task("parent", "north");
    parent.position = "b".into();
    let orphan = Fx {
        tasks: arcs(vec![
            before,
            parent,
            child(due(task("kid", "north"), key(21)), "parent"),
        ]),
        subtasks: TimelineSubtasks::Nested,
        ..in_project("north")
    };
    let rows = build(&orphan).rows;
    assert_eq!(
        shape(&rows),
        s(&["project:north", "task:before", "task:kid"])
    );
    assert_eq!(task_row(&rows, "kid").depth, 1);
}

#[test]
fn show_sessions_lists_a_tasks_other_sessions_as_ticks() {
    let mut all = sessions();
    all.push(session("s2", "moodboard", 9, 19, 9));
    let f = Fx {
        sessions: all,
        show_sessions: true,
        ..in_project("acme")
    };
    assert_eq!(
        task_row(&build(&f).rows, "moodboard").session_days,
        vec![d(19)]
    );
}

#[test]
fn collects_the_open_due_days_and_the_extent() {
    let acme_tasks = || {
        tasks()
            .into_iter()
            .filter(|t| t.bucket_id == "acme")
            .collect::<Vec<_>>()
    };
    let f = Fx {
        tasks: acme_tasks(),
        ..in_project("acme")
    };
    let result = build(&f);
    let mut days = result.due_days.clone();
    days.sort();
    let mut want = vec![d(9), d(14), dm(7, 10)];
    want.sort();
    assert_eq!(days, want);
    assert_eq!(result.extent.map(|e| e.min), Some(d(1)));
    assert!(result.has_marks);
    let folded_fx = Fx {
        tasks: acme_tasks(),
        folded: [
            section_row_key("acme", Some("design")),
            section_row_key("acme", Some("build")),
        ]
        .into(),
        ..in_project("acme")
    };
    let mut folded = build(&folded_fx).due_days;
    folded.sort();
    assert_eq!(folded, want);
}

// ── sections and projects are spans (AC9.3, AC9.4, 68a) ─────────────────────

#[test]
fn a_range_is_a_band_on_the_sections_row_and_behind_its_tasks() {
    let f = in_project("acme");
    let rows = build(&f).rows;
    let band = Some(DaySpan {
        start: d(13),
        end: d(24),
    });
    assert!(
        matches!(section_row(&rows, "design"), TimelineRow::Section { band: b, milestone: None, .. } if *b == band)
    );
    assert_eq!(task_row(&rows, "logo").band, band);
}

#[test]
fn an_end_date_only_is_a_diamond_on_the_sections_own_row() {
    let f = in_project("acme");
    let rows = build(&f).rows;
    assert!(matches!(
        section_row(&rows, "build"),
        TimelineRow::Section { band: None, milestone: Some(m), done: 1, total: 2, .. } if *m == dm(7, 10)
    ));
}

#[test]
fn a_project_with_both_dates_has_a_solid_bar_with_its_sections_on_it() {
    let f = in_project("acme");
    let rows = build(&f).rows;
    let TimelineRow::Project {
        bar: Some(bar),
        progress,
        ..
    } = &rows[0]
    else {
        panic!("no bar")
    };
    assert_eq!((bar.start, bar.end, bar.solid), (d(1), dm(7, 10), true));
    assert_eq!(*progress, Progress { done: 1, total: 5 });
    let segs: Vec<&str> = bar.segments.iter().map(|s| s.section_id.as_str()).collect();
    assert_eq!(segs, vec!["design"]);
    let ms: Vec<&str> = bar
        .milestones
        .iter()
        .map(|m| m.section_id.as_str())
        .collect();
    assert_eq!(ms, vec!["build"]);
}

#[test]
fn a_project_without_dates_has_an_outline_over_its_dated_work_or_no_bar() {
    let bar = project_bar_of(None, None, &[], &[d(20), d(30)]).unwrap();
    assert_eq!((bar.start, bar.end, bar.solid), (d(20), d(30), false));
    let target = keym(5, 11);
    let bar = project_bar_of(None, target.as_deref(), &[], &[d(20)]).unwrap();
    assert_eq!((bar.start, bar.end, bar.solid), (d(20), dm(5, 10), false));
    assert_eq!(project_bar_of(None, None, &[], &[]), None);
}

// ── No date (TV-TL2) ────────────────────────────────────────────────────────

#[test]
fn lists_open_tasks_with_no_date_and_no_session_a_subtask_going_with_its_parent() {
    let list = arcs(vec![
        due(task("dated", "acme"), key(20)),
        task("loose", "acme"),
        task("booked", "acme"),
        done(task("finished", "acme")),
        task("parent", "acme"),
        child(task("child", "acme"), "parent"),
        child(task("orphan", "acme"), "elsewhere"),
    ]);
    let booked = vec![session("s9", "booked", 9, 15, 9)];
    let ids: Vec<String> = undated_tasks(&list, &booked, today(), local(9, 13, 10), &tz())
        .into_iter()
        .map(|t| t.id.clone())
        .collect();
    assert_eq!(ids, s(&["loose", "parent", "orphan"]));
    let f = Fx {
        tasks: list,
        sessions: booked,
        ..fx()
    };
    assert_eq!(build(&f).undated, ids.len());
}
