//! NT-39 contract: what a Board drop does, one to one from `dnd/board-drop.test.ts` (all 14).
//!
//! A reorder only in one project's manual order, a sorted board asks to switch back, a board across
//! projects never writes a position; another column writes its field, another lane the lane's.
//! `toMatchObject` checks only the named fields here. The TS `{ bucketId: "inbox" }` partial is a
//! whole task in the Inbox.
//!
//! The trap: a project task never goes into the Inbox column, and project lanes never move a task to
//! another project.

use std::sync::Arc;

use moduo_contracts::model::{ProjectStatus, Task};
use moduo_contracts::vocab::{PriorityLevel, TaskStatusCategory, TaskWaitingKind};
use moduo_tasks_core::board::BoardTarget;
use moduo_tasks_core::drops::{
    plan_board_drop, target_accepts, target_label, target_name, BoardCellColumn, BoardCellLane,
    BoardCellRef, BoardDropContext, BoardDropDecision, BoardDropInput,
};
use moduo_tasks_core::order::DragOrder;
use moduo_tasks_core::statuses::StatusKey;
use moduo_tasks_core::write_plan::BulkWrite;

fn task(id: &str, position: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: id.into(),
        position: position.into(),
        ..Task::default()
    }
}
fn a() -> Task {
    task("a", "0000000010")
}
fn b() -> Task {
    task("b", "0000000020")
}
fn c() -> Task {
    task("c", "0000000030")
}

fn cell(id: &str, label: &str, target: Option<BoardTarget>, all: Vec<Task>) -> BoardCellRef {
    lane_cell(id, label, target, all, None)
}
fn lane_cell(
    id: &str,
    label: &str,
    target: Option<BoardTarget>,
    all: Vec<Task>,
    lane: Option<BoardCellLane>,
) -> BoardCellRef {
    BoardCellRef {
        id: id.into(),
        column: BoardCellColumn {
            id: id.split('|').next().unwrap_or(id).into(),
            label: label.into(),
            target,
        },
        lane,
        all: all.into_iter().map(Arc::new).collect(),
    }
}
fn status(key: StatusKey, id: Option<&str>) -> Option<BoardTarget> {
    Some(BoardTarget::Status {
        key,
        status_id: id.map(Into::into),
        name: None,
    })
}
fn todo() -> BoardCellRef {
    cell(
        "col:status:todo",
        "To do",
        status(StatusKey::Todo, None),
        vec![a(), b()],
    )
}
fn doing() -> BoardCellRef {
    cell(
        "col:status:in_progress",
        "In progress",
        status(StatusKey::InProgress, None),
        vec![c()],
    )
}
fn statuses_for(bucket: &str) -> Vec<ProjectStatus> {
    let s = ProjectStatus {
        id: "s-review-p2".into(),
        workspace_id: "w".into(),
        project_id: Some("p2".into()),
        name: "In review".into(),
        category: TaskStatusCategory::InProgress,
        position: 2.0,
        hidden: false,
        created_at: "2026-10-01T00:00:00Z".into(),
        updated_at: "2026-10-01T00:00:00Z".into(),
    };
    [s].into_iter()
        .filter(|s| s.project_id.as_deref() == Some(bucket))
        .collect()
}
fn ctx<'a>(parent: Option<&'a Task>, self_id: Option<&'a str>) -> BoardDropContext<'a> {
    BoardDropContext {
        inbox_id: Some("inbox"),
        statuses_for: &statuses_for,
        parent,
        self_id,
    }
}

struct P {
    task: Task,
    source: BoardCellRef,
    dest: BoardCellRef,
    over: Option<&'static str>,
    order: DragOrder,
}
fn p() -> P {
    P {
        task: b(),
        source: todo(),
        dest: todo(),
        over: Some("a"),
        order: DragOrder::Manual,
    }
}
fn run(p: P, ctx: &BoardDropContext<'_>) -> BoardDropDecision {
    // The same cell is one slice, as in the app.
    let dest = if p.source.id == p.dest.id {
        &p.source
    } else {
        &p.dest
    };
    plan_board_drop(&BoardDropInput {
        task: &p.task,
        source: &p.source,
        dest,
        over_id: p.over,
        order: p.order,
        ctx,
    })
}
fn plan(p: P) -> BoardDropDecision {
    run(p, &ctx(None, None))
}
fn to(dest: BoardCellRef) -> P {
    P {
        dest,
        over: None,
        order: DragOrder::None,
        ..p()
    }
}
fn wr(d: BoardDropDecision) -> (BulkWrite, String) {
    match d {
        BoardDropDecision::Write { write, label } => (write, label),
        other => panic!("expected a write, got {other:?}"),
    }
}
fn write(d: BulkWrite, label: &str) -> BoardDropDecision {
    BoardDropDecision::Write {
        write: d,
        label: label.into(),
    }
}
fn bw(id: &str) -> BulkWrite {
    BulkWrite {
        task_id: id.into(),
        ..BulkWrite::default()
    }
}

#[test]
fn reorders_inside_a_column_of_one_projects_manual_order() {
    let (w, label) = wr(plan(p()));
    assert_eq!(label, "Moved");
    assert_eq!(w.task_id, "b");
    assert!(w.position.unwrap() < a().position);
}

#[test]
fn a_sorted_board_asks_to_switch_back_and_writes_nothing() {
    let d = plan(P {
        order: DragOrder::Sorted,
        ..p()
    });
    assert_eq!(d, BoardDropDecision::AskManual);
}

#[test]
fn a_board_across_projects_has_no_reorder() {
    assert_eq!(
        plan(P {
            order: DragOrder::None,
            ..p()
        }),
        BoardDropDecision::None
    );
}

#[test]
fn another_status_column_changes_the_status_the_place_only_in_manual_order() {
    let (w, label) = wr(plan(P {
        dest: doing(),
        over: Some("c"),
        ..p()
    }));
    assert_eq!(w.status, Some(StatusKey::InProgress));
    assert!(w.position.is_some());
    assert_eq!(label, "Moved to In progress");
    for order in [DragOrder::Sorted, DragOrder::None] {
        let d = plan(P {
            dest: doing(),
            over: Some("c"),
            order,
            ..p()
        });
        let expected = BulkWrite {
            status: Some(StatusKey::InProgress),
            ..bw("b")
        };
        assert_eq!(d, write(expected, "Moved to In progress"));
    }
}

#[test]
fn one_projects_own_status_goes_by_id_with_its_own_name_in_the_toast() {
    let review = cell(
        "col:status:s-r",
        "In review",
        status(StatusKey::InProgress, Some("s-r")),
        vec![],
    );
    let expected = BulkWrite {
        status: Some(StatusKey::InProgress),
        status_id: Some("s-r".into()),
        ..bw("b")
    };
    assert_eq!(plan(to(review)), write(expected, "Moved to In review"));
}

#[test]
fn a_shared_name_across_projects_takes_each_tasks_own_projects_status_of_that_name() {
    let named = || {
        cell(
            "col:status:name:in review",
            "In review",
            Some(BoardTarget::Status {
                key: StatusKey::InProgress,
                status_id: None,
                name: Some("in review".into()),
            }),
            vec![],
        )
    };
    let in_p2 = Task {
        bucket_id: "p2".into(),
        ..task("x", "0000000050")
    };
    let (w, _) = wr(plan(P {
        task: in_p2,
        ..to(named())
    }));
    assert_eq!(w.task_id, "x");
    assert_eq!(w.status, Some(StatusKey::InProgress));
    assert_eq!(w.status_id.as_deref(), Some("s-review-p2"));
    // A project without that name: the category's first.
    let (w, _) = wr(plan(to(named())));
    assert_eq!(w.task_id, "b");
    assert_eq!(w.status, Some(StatusKey::InProgress));
}

#[test]
fn wont_do_is_a_status_column_like_the_others() {
    let wont = cell(
        "col:status:archived",
        "Won’t do",
        status(StatusKey::Archived, None),
        vec![],
    );
    let expected = BulkWrite {
        status: Some(StatusKey::Archived),
        ..bw("b")
    };
    assert_eq!(plan(to(wont)), write(expected, "Moved to Won’t do"));
}

#[test]
fn sections_people_priorities_and_teams_write_their_field() {
    let go = |t: BoardTarget, label: &str| wr(plan(to(cell("col:x:y", label, Some(t), vec![]))));
    let section = plan(to(cell(
        "col:x:y",
        "Week 1",
        Some(BoardTarget::Section {
            value: Some("s1".into()),
        }),
        vec![],
    )));
    let expected = BulkWrite {
        section_id: Some(Some("s1".into())),
        ..bw("b")
    };
    assert_eq!(section, write(expected, "Moved to Week 1"));
    let (w, l) = go(
        BoardTarget::Assignee {
            value: Some("u2".into()),
        },
        "Sam",
    );
    assert_eq!(
        (w.assignee_id, l.as_str()),
        (Some(Some("u2".into())), "Assigned to Sam")
    );
    let (w, l) = go(BoardTarget::Assignee { value: None }, "Unassigned");
    assert_eq!((w.assignee_id, l.as_str()), (Some(None), "Unassigned"));
    let (w, l) = go(
        BoardTarget::Priority {
            value: Some(PriorityLevel::High),
        },
        "High",
    );
    assert_eq!(
        (w.priority, l.as_str()),
        (Some(Some(PriorityLevel::High)), "Set to High")
    );
    let (w, l) = go(
        BoardTarget::Team {
            value: Some("t1".into()),
        },
        "Design",
    );
    assert_eq!(
        (w.team_id, l.as_str()),
        (Some(Some("t1".into())), "Routed to Design")
    );
}

#[test]
fn a_column_without_a_field_takes_nothing() {
    let area = cell("col:area:a1", "Clients", None, vec![]);
    assert_eq!(
        plan(P {
            dest: area,
            over: None,
            ..p()
        }),
        BoardDropDecision::None
    );
}

fn project(id: &str, label: &str, value: &str, all: Vec<Task>) -> BoardCellRef {
    cell(
        id,
        label,
        Some(BoardTarget::Project {
            value: value.into(),
        }),
        all,
    )
}

#[test]
fn a_project_column_moves_it_to_the_projects_end() {
    let p1 = || project("col:bucket:p1", "Work", "p1", vec![a(), b()]);
    let p2 = || project("col:bucket:p2", "Website", "p2", vec![]);
    let expected = BulkWrite {
        bucket_id: Some("p2".into()),
        ..bw("b")
    };
    assert_eq!(
        plan(P {
            source: p1(),
            ..to(p2())
        }),
        write(expected, "Moved to Website")
    );
    // A subtask moved on its own comes out of its parent.
    let sub = Task {
        parent_id: Some("a".into()),
        ..task("s", "0000000040")
    };
    let parent = a();
    let (w, _) = wr(run(
        P {
            task: sub,
            source: p1(),
            ..to(p2())
        },
        &ctx(Some(&parent), None),
    ));
    assert_eq!(w.task_id, "s");
    assert_eq!(w.bucket_id.as_deref(), Some("p2"));
    assert_eq!(w.parent_id, Some(None));
}

#[test]
fn never_into_the_inbox_from_a_project_the_column_doesnt_light_up() {
    let p1 = project("col:bucket:p1", "Work", "p1", vec![a(), b()]);
    let inbox = project("col:bucket:inbox", "Inbox", "inbox", vec![]);
    assert_eq!(
        plan(P {
            source: p1,
            ..to(inbox.clone())
        }),
        BoardDropDecision::None
    );
    let target = inbox.column.target.as_ref();
    assert!(!target_accepts(target, &b(), Some("inbox")));
    let in_inbox = Task {
        bucket_id: "inbox".into(),
        ..b()
    };
    assert!(target_accepts(target, &in_inbox, Some("inbox")));
    assert!(target_accepts(
        todo().column.target.as_ref(),
        &b(),
        Some("inbox")
    ));
    assert!(!target_accepts(None, &b(), Some("inbox")));
}

#[test]
fn another_lane_writes_the_lanes_field_both_when_the_column_changes_too() {
    let lane = |key: &str, label: &str, value: &str| {
        Some(BoardCellLane {
            key: key.into(),
            label: label.into(),
            target: Some(BoardTarget::Assignee {
                value: Some(value.into()),
            }),
        })
    };
    let mine = || {
        lane_cell(
            "col:status:todo|lane:u1",
            "To do",
            status(StatusKey::Todo, None),
            vec![a(), b()],
            lane("u1", "You", "u1"),
        )
    };
    let sams = lane_cell(
        "col:status:todo|lane:u2",
        "To do",
        status(StatusKey::Todo, None),
        vec![],
        lane("u2", "Sam", "u2"),
    );
    let sams_doing = lane_cell(
        "col:status:in_progress|lane:u2",
        "In progress",
        status(StatusKey::InProgress, None),
        vec![],
        lane("u2", "Sam", "u2"),
    );
    let expected = BulkWrite {
        assignee_id: Some(Some("u2".into())),
        ..bw("b")
    };
    assert_eq!(
        plan(P {
            source: mine(),
            ..to(sams)
        }),
        write(expected, "Assigned to Sam")
    );
    let expected = BulkWrite {
        status: Some(StatusKey::InProgress),
        assignee_id: Some(Some("u2".into())),
        ..bw("b")
    };
    assert_eq!(
        plan(P {
            source: mine(),
            ..to(sams_doing)
        }),
        write(expected, "Moved to In progress")
    );
    // Project lanes never move a task to another project (a deliberate Move).
    let project_lane = |key: &str| {
        Some(BoardCellLane {
            key: key.into(),
            label: key.into(),
            target: None,
        })
    };
    let p1 = lane_cell(
        "col:status:todo|lane:p1",
        "To do",
        status(StatusKey::Todo, None),
        vec![a(), b()],
        project_lane("p1"),
    );
    let p2 = lane_cell(
        "col:status:todo|lane:p2",
        "To do",
        status(StatusKey::Todo, None),
        vec![],
        project_lane("p2"),
    );
    assert_eq!(
        plan(P {
            source: p1,
            ..to(p2)
        }),
        BoardDropDecision::None
    );
}

#[test]
fn the_toast_says_what_changed_in_the_one_grammar() {
    let done = BoardTarget::Status {
        key: StatusKey::Done,
        status_id: None,
        name: None,
    };
    assert_eq!(target_label(&done, "Done"), "Moved to Done");
    assert_eq!(
        target_label(&BoardTarget::Team { value: None }, "No team"),
        "Team cleared"
    );
    assert_eq!(
        target_label(&BoardTarget::Priority { value: None }, "Unset"),
        "Priority cleared"
    );
}

#[test]
fn names_you_you_in_the_toast_though_your_column_reads_you() {
    let yours = cell(
        "col:assignee:u1",
        "You",
        Some(BoardTarget::Assignee {
            value: Some("u1".into()),
        }),
        vec![],
    );
    let waits_on_you = cell(
        "col:waiting:person:u1",
        "You",
        Some(BoardTarget::Waiting {
            kind: TaskWaitingKind::Person,
            reference: Some("u1".into()),
            label: None,
        }),
        vec![],
    );
    let me = ctx(None, Some("u1"));
    let (w, l) = wr(run(to(yours), &me));
    assert_eq!(
        (w.assignee_id, l.as_str()),
        (Some(Some("u1".into())), "Assigned to you")
    );
    match run(to(waits_on_you), &me) {
        BoardDropDecision::Waiting { label, .. } => assert_eq!(label, "Waiting on you"),
        other => panic!("expected waiting, got {other:?}"),
    }
    // Someone else's column keeps its name; no reader leaves the label alone.
    let sam = BoardTarget::Assignee {
        value: Some("u2".into()),
    };
    assert_eq!(target_name(Some(&sam), "Sam", Some("u1")), "Sam");
    let you = BoardTarget::Assignee {
        value: Some("u1".into()),
    };
    assert_eq!(target_name(Some(&you), "You", None), "You");
}
