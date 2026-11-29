//! NT-32 contract: the List's drop planner and a drop's write, one to one from
//! `apps/app/src/features/tasks/dnd/drop-mode.test.ts` (all 43 cases) and `drop-write.test.ts` (all 7),
//! against `drop-mode.ts` and `drop-write.ts`: reorder vs nest from the pointer, the order rule (manual
//! inside one project, sorted asks, none across projects), cross-group drops that rewrite the group's
//! field, a drop's one write shape, its Undo and its toast.
//!
//! Where a TS case has several `expect`s each is kept; `toMatchObject` checks the fields it names.
//!
//! The trap: the hover is resolved from the raw pointer and the row's rect measured now, so what the
//! line shows is what the drop does.

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{PriorityLevel, TaskStatus};
use moduo_tasks_core::drops::{
    can_move_into, drop_label, group_accepts, group_field_patch, plan_list_drop, position_next_to,
    resolve_list_hover, undo_write, write_from_plan, DropLine, DropNames, DropRef, Edge,
    GroupFieldPatch, HoverInput, LineEdge, ListDropHover, ListDropPlan, ListPointerTarget,
    PlanInput, Point, RowRect, NEST_INDENT_PX,
};
use moduo_tasks_core::order::DragOrder;
use moduo_tasks_core::statuses::StatusKey;
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_core::GroupBy;

fn task(id: &str, position: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "b1".into(),
        title: id.into(),
        position: position.into(),
        ..Task::default()
    }
}

fn sub(id: &str, position: &str, parent: &str) -> Task {
    Task {
        parent_id: Some(parent.into()),
        ..task(id, position)
    }
}

fn in_bucket(t: Task, bucket: &str) -> Task {
    Task {
        bucket_id: bucket.into(),
        ..t
    }
}

// a, b, c top level in bucket b1; s1 a subtask of c.
fn a() -> Task {
    task("a", "0000000010")
}
fn b() -> Task {
    task("b", "0000000020")
}
fn c() -> Task {
    task("c", "0000000030")
}
fn s1() -> Task {
    sub("s1", "0000000040", "c")
}
fn all() -> Vec<Task> {
    vec![a(), b(), c(), s1()]
}

fn no_children(id: &str) -> bool {
    id == "c"
}

const ROW: RowRect = RowRect {
    left: 100.0,
    top: 200.0,
    height: 32.0,
};
const LEFT: f32 = ROW.left + NEST_INDENT_PX - 1.0;
const RIGHT: f32 = ROW.left + NEST_INDENT_PX + 1.0;
const UPPER: f32 = ROW.top + 4.0;
const LOWER: f32 = ROW.top + ROW.height - 4.0;

fn at(x: f32, y: f32) -> Point {
    Point { x, y }
}

fn row_over(t: Task) -> ListPointerTarget {
    ListPointerTarget::Row {
        task: t,
        depth: 0,
        group_key: "all".into(),
        rect: ROW,
        last_child_id: None,
    }
}

fn row_with(
    t: Task,
    f: impl FnOnce(&mut u8, &mut String, &mut RowRect, &mut Option<String>),
) -> ListPointerTarget {
    let (mut depth, mut group, mut rect, mut last) = (0u8, "all".to_string(), ROW, None);
    f(&mut depth, &mut group, &mut rect, &mut last);
    ListPointerTarget::Row {
        task: t,
        depth,
        group_key: group,
        rect,
        last_child_id: last,
    }
}

fn group(key: &str) -> ListPointerTarget {
    ListPointerTarget::Group {
        group_key: key.into(),
    }
}

struct Opts {
    order: DragOrder,
    active_nested: bool,
    active_group_key: &'static str,
    accepts: bool,
    can_nest_into: bool,
}

impl Default for Opts {
    fn default() -> Self {
        Self {
            order: DragOrder::Manual,
            active_nested: false,
            active_group_key: "all",
            accepts: true,
            can_nest_into: true,
        }
    }
}

fn hover_with(
    active: &Task,
    over: Option<&ListPointerTarget>,
    p: Point,
    o: Opts,
) -> Option<ListDropHover> {
    let accepts = move |_: &str| o.accepts;
    let nest = move |_: &Task| o.can_nest_into;
    resolve_list_hover(&HoverInput {
        active,
        active_nested: o.active_nested,
        active_group_key: o.active_group_key,
        has_children: &no_children,
        pointer: p,
        over,
        order: o.order,
        accepts: &accepts,
        can_nest_into: &nest,
    })
}

fn hover(active: &Task, over: &ListPointerTarget, p: Point) -> Option<ListDropHover> {
    hover_with(active, Some(over), p, Opts::default())
}

fn kind(h: &Option<ListDropHover>) -> &'static str {
    match h {
        None => "none",
        Some(ListDropHover::Reorder { .. }) => "reorder",
        Some(ListDropHover::Sorted { .. }) => "sorted",
        Some(ListDropHover::Nest { .. }) => "nest",
        Some(ListDropHover::Group { .. }) => "group",
    }
}

fn r(id: &str, edge: Edge) -> DropRef {
    DropRef {
        id: id.into(),
        edge,
    }
}

fn l(id: &str, edge: LineEdge) -> DropLine {
    DropLine {
        id: id.into(),
        edge,
    }
}

fn nest(id: &str) -> Option<ListDropHover> {
    Some(ListDropHover::Nest {
        target_id: id.into(),
    })
}

fn into_group(key: &str, parent: Option<&str>, place: bool) -> Option<ListDropHover> {
    Some(ListDropHover::Group {
        group_key: key.into(),
        parent_id: parent.map(Into::into),
        place,
    })
}

/// The reorder's (ref, line, depth, parent) for `toMatchObject`.
fn reorder_of(
    h: &Option<ListDropHover>,
) -> (DropRef, DropLine, u8, Option<String>, Option<String>) {
    match h {
        Some(ListDropHover::Reorder {
            reference,
            line,
            depth,
            parent_id,
            group_key,
        }) => (
            reference.clone(),
            line.clone(),
            *depth,
            parent_id.clone(),
            group_key.clone(),
        ),
        other => panic!("expected a reorder, got {other:?}"),
    }
}

fn parent_of(h: &Option<ListDropHover>) -> Option<String> {
    match h {
        Some(ListDropHover::Reorder { parent_id, .. })
        | Some(ListDropHover::Group { parent_id, .. }) => parent_id.clone(),
        other => panic!("expected a parent, got {other:?}"),
    }
}

// ── resolveListHover — reorder vs nest (manual order) ───────────────────────

#[test]
fn left_of_the_indent_reorders_with_the_line_on_the_hovered_rows_edge() {
    let (rf, line, depth, ..) = reorder_of(&hover(&a(), &row_over(b()), at(LEFT, UPPER)));
    assert_eq!(
        (rf, line, depth),
        (r("b", Edge::Before), l("b", LineEdge::Top), 0)
    );
    let (rf, line, ..) = reorder_of(&hover(&a(), &row_over(b()), at(LEFT, LOWER)));
    assert_eq!((rf, line), (r("b", Edge::After), l("b", LineEdge::Bottom)));
}

#[test]
fn right_of_the_indent_makes_a_subtask() {
    assert_eq!(hover(&a(), &row_over(b()), at(RIGHT, UPPER)), nest("b"));
}

#[test]
fn the_indent_edge_is_the_rows_own_left_plus_the_indent_wherever_the_row_sits() {
    let shifted = row_with(b(), |_, _, rect, _| rect.left = 300.0);
    assert_eq!(
        kind(&hover(
            &a(),
            &shifted,
            at(300.0 + NEST_INDENT_PX - 1.0, UPPER)
        )),
        "reorder"
    );
    assert_eq!(
        kind(&hover(&a(), &shifted, at(300.0 + NEST_INDENT_PX, UPPER))),
        "nest"
    );
}

#[test]
fn falls_back_to_reorder_where_the_one_level_rule_forbids_nesting() {
    assert_eq!(
        kind(&hover(&c(), &row_over(a()), at(RIGHT, UPPER))),
        "reorder"
    );
    let orphan = sub("o", "0000000050", "elsewhere");
    assert_eq!(
        kind(&hover(&a(), &row_over(orphan), at(RIGHT, UPPER))),
        "reorder"
    );
}

#[test]
fn falls_back_to_reorder_where_the_parents_project_wont_take_it() {
    let o = Opts {
        can_nest_into: false,
        ..Opts::default()
    };
    assert_eq!(
        kind(&hover_with(&a(), Some(&row_over(b())), at(RIGHT, UPPER), o)),
        "reorder"
    );
}

#[test]
fn a_row_over_itself_or_nothing_under_the_pointer_is_no_drop() {
    assert_eq!(hover(&a(), &row_over(a()), at(LEFT, UPPER)), None);
    assert_eq!(
        hover_with(&a(), None, at(LEFT, UPPER), Opts::default()),
        None
    );
}

#[test]
fn below_an_expanded_parent_the_line_sits_under_its_last_subtask_placed_after_the_parent() {
    let over = row_with(c(), |_, _, _, last| *last = Some("s1".into()));
    let (rf, line, depth, ..) = reorder_of(&hover(&a(), &over, at(LEFT, LOWER)));
    assert_eq!(
        (rf, line, depth),
        (r("c", Edge::After), l("s1", LineEdge::Bottom), 0)
    );
}

#[test]
fn over_a_nested_subtask_it_becomes_a_sibling_subtask_never_nests_deeper() {
    let over = row_with(s1(), |d, _, rect, _| {
        *d = 1;
        rect.left = ROW.left + 40.0;
    });
    let (rf, _, depth, parent, _) = reorder_of(&hover(&a(), &over, at(9999.0, UPPER)));
    assert_eq!(
        (rf, depth, parent.as_deref()),
        (r("s1", Edge::Before), 1, Some("c"))
    );
    // a parent can't become a subtask
    assert_eq!(hover(&c(), &over, at(LEFT, UPPER)), None);
}

#[test]
fn a_nested_subtask_reorders_among_its_siblings_in_any_view_order() {
    let s2 = sub("s2", "0000000050", "c");
    let over = row_with(s1(), |d, _, rect, _| {
        *d = 1;
        rect.left = ROW.left + 40.0;
    });
    for order in [DragOrder::Sorted, DragOrder::None] {
        let o = Opts {
            order,
            active_nested: true,
            ..Opts::default()
        };
        let (rf, _, depth, parent, _) =
            reorder_of(&hover_with(&s2, Some(&over), at(LEFT + 40.0, UPPER), o));
        assert_eq!(
            (rf, depth, parent.as_deref()),
            (r("s1", Edge::Before), 1, Some("c"))
        );
    }
    let o = Opts {
        order: DragOrder::Sorted,
        ..Opts::default()
    };
    assert_eq!(
        hover_with(&a(), Some(&over), at(LEFT + 40.0, UPPER), o),
        nest("c")
    );
}

#[test]
fn a_subtask_listed_top_level_keeps_its_parent_when_reordered_a_nested_one_comes_out() {
    let orphan = sub("o", "0000000050", "elsewhere");
    assert_eq!(
        parent_of(&hover(&orphan, &row_over(a()), at(LEFT, UPPER))).as_deref(),
        Some("elsewhere")
    );
    let o = Opts {
        active_nested: true,
        ..Opts::default()
    };
    assert_eq!(
        parent_of(&hover_with(&s1(), Some(&row_over(a())), at(LEFT, UPPER), o)),
        None
    );
}

#[test]
fn its_own_groups_header_puts_it_first_there() {
    assert_eq!(
        hover(&a(), &group("all"), at(0.0, 0.0)),
        into_group("all", None, true)
    );
}

// ── resolveListHover — sorted: a reorder asks to switch back ────────────────

fn sorted() -> Opts {
    Opts {
        order: DragOrder::Sorted,
        ..Opts::default()
    }
}

#[test]
fn replaces_the_line_with_the_sorted_note_within_the_same_group() {
    assert_eq!(
        hover_with(&a(), Some(&row_over(b())), at(LEFT, UPPER), sorted()),
        Some(ListDropHover::Sorted {
            line: l("b", LineEdge::Top)
        })
    );
    let sibling = sub("s2", "0000000045", "c");
    let over = row_with(sibling, |d, _, _, _| *d = 1);
    let o = Opts {
        active_nested: true,
        ..sorted()
    };
    assert_eq!(
        kind(&hover_with(&s1(), Some(&over), at(LEFT, UPPER), o)),
        "reorder"
    );
}

#[test]
fn sorted_still_nests() {
    assert_eq!(
        kind(&hover_with(
            &a(),
            Some(&row_over(b())),
            at(RIGHT, UPPER),
            sorted()
        )),
        "nest"
    );
}

#[test]
fn among_another_parents_subtasks_it_nests_under_that_parent() {
    let over = row_with(s1(), |d, _, _, _| *d = 1);
    assert_eq!(
        hover_with(&a(), Some(&over), at(LEFT, UPPER), sorted()),
        nest("c")
    );
}

#[test]
fn sorted_still_lands_a_drop_into_another_group_without_a_place() {
    let over = row_with(b(), |_, g, _, _| *g = "high".into());
    let o = Opts {
        active_group_key: "low",
        ..sorted()
    };
    assert_eq!(
        hover_with(&a(), Some(&over), at(LEFT, UPPER), o),
        into_group("high", None, false)
    );
}

#[test]
fn sorted_its_own_groups_header_is_no_drop_another_groups_header_is() {
    let o = || Opts {
        active_group_key: "low",
        ..sorted()
    };
    assert_eq!(
        hover_with(&a(), Some(&group("low")), at(0.0, 0.0), o()),
        None
    );
    let h = hover_with(&a(), Some(&group("high")), at(0.0, 0.0), o());
    assert!(
        matches!(h, Some(ListDropHover::Group { place: false, .. })),
        "{h:?}"
    );
}

// ── resolveListHover — across projects: no reorder, the group's field only ──

fn none() -> Opts {
    Opts {
        order: DragOrder::None,
        ..Opts::default()
    }
}

#[test]
fn across_projects_a_slot_in_its_own_group_is_no_drop() {
    assert_eq!(
        hover_with(&a(), Some(&row_over(b())), at(LEFT, UPPER), none()),
        None
    );
    assert_eq!(
        hover_with(&a(), Some(&group("all")), at(0.0, 0.0), none()),
        None
    );
}

#[test]
fn across_projects_another_group_takes_it_as_a_whole_keeping_its_place() {
    let over = row_with(b(), |_, g, _, _| *g = "done".into());
    let o = || Opts {
        active_group_key: "todo",
        ..none()
    };
    assert_eq!(
        hover_with(&a(), Some(&over), at(LEFT, LOWER), o()),
        into_group("done", None, false)
    );
    let h = hover_with(&a(), Some(&group("done")), at(0.0, 0.0), o());
    assert!(
        matches!(h, Some(ListDropHover::Group { place: false, .. })),
        "{h:?}"
    );
}

#[test]
fn across_projects_a_nested_subtask_dragged_out_comes_out_to_the_top_level() {
    let o = || Opts {
        active_nested: true,
        ..none()
    };
    assert_eq!(
        hover_with(&s1(), Some(&row_over(a())), at(LEFT, UPPER), o()),
        into_group("all", None, false)
    );
    assert_eq!(
        hover_with(&s1(), Some(&group("all")), at(0.0, 0.0), o()),
        into_group("all", None, false)
    );
}

#[test]
fn across_projects_nesting_still_works() {
    assert_eq!(
        hover_with(&a(), Some(&row_over(b())), at(RIGHT, UPPER), none()),
        nest("b")
    );
}

// ── resolveListHover — a group that won't take it ───────────────────────────

#[test]
fn a_refusing_group_is_no_drop_on_its_rows_or_its_header_in_any_order() {
    let over = row_with(b(), |_, g, _, _| *g = "high".into());
    for order in [DragOrder::Manual, DragOrder::Sorted, DragOrder::None] {
        let o = || Opts {
            order,
            accepts: false,
            active_group_key: "low",
            ..Opts::default()
        };
        assert_eq!(hover_with(&a(), Some(&over), at(LEFT, UPPER), o()), None);
        assert_eq!(
            hover_with(&a(), Some(&group("high")), at(0.0, 0.0), o()),
            None
        );
    }
}

// ── groupFieldPatch ──────────────────────────────────────────────────────────

#[test]
fn writes_status_priority_and_assignee_unset_clears() {
    let gp = |by, key| group_field_patch(by, key, &[]);
    assert_eq!(
        gp(GroupBy::Status, "in_progress"),
        Some(GroupFieldPatch {
            status: Some(StatusKey::InProgress),
            ..Default::default()
        })
    );
    assert_eq!(
        gp(GroupBy::Status, "archived"),
        Some(GroupFieldPatch {
            status: Some(StatusKey::Archived),
            ..Default::default()
        })
    );
    assert_eq!(
        gp(GroupBy::Priority, "high"),
        Some(GroupFieldPatch {
            priority: Some(Some(PriorityLevel::High)),
            ..Default::default()
        })
    );
    assert_eq!(
        gp(GroupBy::Priority, "unset"),
        Some(GroupFieldPatch {
            priority: Some(None),
            ..Default::default()
        })
    );
    assert_eq!(
        gp(GroupBy::Assignee, "u1"),
        Some(GroupFieldPatch {
            assignee_id: Some(Some("u1".into())),
            ..Default::default()
        })
    );
    assert_eq!(
        gp(GroupBy::Assignee, "none"),
        Some(GroupFieldPatch {
            assignee_id: Some(None),
            ..Default::default()
        })
    );
}

#[test]
fn has_nothing_to_write_for_no_grouping_dates_or_projects() {
    assert_eq!(group_field_patch(GroupBy::None, "all", &[]), None);
    assert_eq!(group_field_patch(GroupBy::Date, "today", &[]), None);
    assert_eq!(group_field_patch(GroupBy::Bucket, "b2", &[]), None);
}

// ── groupAccepts ─────────────────────────────────────────────────────────────

fn accepts(by: GroupBy, key: &str) -> bool {
    group_accepts(by, key, &a(), Some("inbox"), &["u1".to_string()])
}

#[test]
fn statuses_and_priorities_always_a_date_group_never() {
    assert!(accepts(GroupBy::Status, "done"));
    assert!(accepts(GroupBy::Priority, "unset"));
    assert!(!accepts(GroupBy::Date, "tomorrow"));
}

#[test]
fn a_person_who_can_take_tasks_or_nobody_never_a_former_member() {
    assert!(accepts(GroupBy::Assignee, "u1"));
    assert!(accepts(GroupBy::Assignee, "none"));
    assert!(!accepts(GroupBy::Assignee, "gone"));
}

#[test]
fn a_project_the_inbox_only_for_a_task_already_there() {
    assert!(accepts(GroupBy::Bucket, "b2"));
    assert!(!accepts(GroupBy::Bucket, "inbox"));
    let inboxed = in_bucket(a(), "inbox");
    assert!(can_move_into("inbox", &inboxed, Some("inbox")));
    assert!(can_move_into("b2", &inboxed, Some("inbox")));
}

// ── planListDrop ─────────────────────────────────────────────────────────────

fn position_of(p: &Option<ListDropPlan>) -> String {
    p.as_ref()
        .and_then(|p| p.position.clone())
        .expect("expected a position")
}

fn groups_default(k: &str) -> Vec<String> {
    if k == "all" {
        vec!["a".into(), "b".into(), "c".into()]
    } else {
        Vec::new()
    }
}

fn plan_full(
    h: &ListDropHover,
    active: &Task,
    group_key: &str,
    by: GroupBy,
    all_by_position: &[Task],
    groups: &dyn Fn(&str) -> Vec<String>,
) -> Option<ListDropPlan> {
    plan_list_drop(&PlanInput {
        hover: h,
        active,
        active_group_key: group_key,
        group_by: by,
        all_by_position,
        group_tasks: groups,
        statuses: &[],
    })
}

fn plan(h: &ListDropHover, active: &Task) -> Option<ListDropPlan> {
    plan_full(h, active, "all", GroupBy::None, &all(), &groups_default)
}

fn bare(id: &str) -> ListDropPlan {
    ListDropPlan {
        task_id: id.into(),
        ..ListDropPlan::default()
    }
}

#[test]
fn a_reorder_writes_a_position_right_next_to_the_hovered_row() {
    let h = hover(&a(), &row_over(c()), at(LEFT, LOWER)).unwrap();
    let p = plan(&h, &a());
    assert_eq!(p.as_ref().unwrap().parent_id, None);
    assert!(position_of(&p) > c().position);
    assert!(position_of(&p) < s1().position);
}

#[test]
fn a_nest_in_the_same_project_writes_the_parent_only() {
    let p = plan(
        &ListDropHover::Nest {
            target_id: "b".into(),
        },
        &a(),
    );
    assert_eq!(
        p,
        Some(ListDropPlan {
            parent_id: Some(Some("b".into())),
            ..bare("a")
        })
    );
}

#[test]
fn a_nest_under_a_task_in_another_project_moves_it_there() {
    let other = in_bucket(task("x", "0000000025"), "b2");
    let p = plan_full(
        &ListDropHover::Nest {
            target_id: "x".into(),
        },
        &a(),
        "b1",
        GroupBy::Bucket,
        &[a(), b(), other, c(), s1()],
        &|_| Vec::new(),
    );
    assert_eq!(
        p,
        Some(ListDropPlan {
            parent_id: Some(Some("x".into())),
            bucket_id: Some("b2".into()),
            ..bare("a")
        })
    );
}

#[test]
fn dropping_where_it_already_is_writes_nothing() {
    let h = hover(&a(), &row_over(b()), at(LEFT, UPPER)).unwrap();
    assert_eq!(plan(&h, &a()), None);
    assert_eq!(
        plan(
            &ListDropHover::Sorted {
                line: l("b", LineEdge::Top)
            },
            &a()
        ),
        None
    );
}

#[test]
fn into_another_priority_group_rewrites_priority_and_places_it() {
    let over = row_with(b(), |_, g, _, _| *g = "high".into());
    let o = Opts {
        active_group_key: "unset",
        ..Opts::default()
    };
    let h = hover_with(&a(), Some(&over), at(LEFT, LOWER), o).unwrap();
    let p = plan_full(
        &h,
        &a(),
        "unset",
        GroupBy::Priority,
        &all(),
        &groups_default,
    );
    assert_eq!(
        p.as_ref().unwrap().fields,
        Some(GroupFieldPatch {
            priority: Some(Some(PriorityLevel::High)),
            ..Default::default()
        })
    );
    assert!(position_of(&p) > b().position && position_of(&p) < c().position);
}

#[test]
fn into_another_persons_group_assigns_it_to_them() {
    let h = into_group("u1", None, false).unwrap();
    let p = plan_full(&h, &a(), "none", GroupBy::Assignee, &all(), &groups_default);
    assert_eq!(
        p,
        Some(ListDropPlan {
            fields: Some(GroupFieldPatch {
                assignee_id: Some(Some("u1".into())),
                ..Default::default()
            }),
            ..bare("a")
        })
    );
}

#[test]
fn into_another_projects_group_moves_it_no_field_patch() {
    let over = row_with(c(), |_, g, _, _| *g = "b2".into());
    let o = Opts {
        active_group_key: "b1",
        ..Opts::default()
    };
    let h = hover_with(&a(), Some(&over), at(LEFT, LOWER), o).unwrap();
    let p = plan_full(&h, &a(), "b1", GroupBy::Bucket, &all(), &groups_default).unwrap();
    assert_eq!(p.bucket_id.as_deref(), Some("b2"));
    assert_eq!(p.fields, None);
}

#[test]
fn a_placed_move_into_another_project_keeps_its_place_when_its_already_there() {
    let b2 = in_bucket(b(), "b2");
    let h = ListDropHover::Reorder {
        reference: r("b", Edge::Before),
        line: l("b", LineEdge::Top),
        depth: 0,
        parent_id: None,
        group_key: Some("b2".into()),
    };
    let p = plan_full(
        &h,
        &a(),
        "b1",
        GroupBy::Bucket,
        &[a(), b2, c(), s1()],
        &|_| vec!["b".into()],
    );
    assert_eq!(
        p,
        Some(ListDropPlan {
            bucket_id: Some("b2".into()),
            position: Some(a().position),
            ..bare("a")
        })
    );
}

#[test]
fn a_header_drop_into_another_project_goes_first_there_even_when_adjacent() {
    let b2 = in_bucket(b(), "b2");
    let h = into_group("b2", None, true).unwrap();
    let p = plan_full(
        &h,
        &a(),
        "b1",
        GroupBy::Bucket,
        &[a(), b2, c(), s1()],
        &|_| vec!["b".into()],
    );
    assert_eq!(
        p,
        Some(ListDropPlan {
            bucket_id: Some("b2".into()),
            position: Some(a().position),
            ..bare("a")
        })
    );
}

#[test]
fn a_subtask_moved_to_another_project_on_its_own_comes_out_of_its_parent() {
    let orphan = sub("o", "0000000050", "c");
    let mut every = all();
    every.push(orphan.clone());
    let h = into_group("b2", Some("c"), false).unwrap();
    let p = plan_full(&h, &orphan, "b1", GroupBy::Bucket, &every, &groups_default);
    assert_eq!(
        p,
        Some(ListDropPlan {
            bucket_id: Some("b2".into()),
            parent_id: Some(None),
            ..bare("o")
        })
    );
}

#[test]
fn a_header_drop_under_a_sort_rewrites_the_field_only() {
    let h = into_group("done", None, false).unwrap();
    let p = plan_full(&h, &a(), "todo", GroupBy::Status, &all(), &groups_default);
    assert_eq!(
        p,
        Some(ListDropPlan {
            fields: Some(GroupFieldPatch {
                status: Some(StatusKey::Done),
                ..Default::default()
            }),
            ..bare("a")
        })
    );
}

#[test]
fn a_header_drop_in_manual_goes_first_in_the_group() {
    let h = into_group("all", None, true).unwrap();
    assert!(position_of(&plan(&h, &c())) < a().position);
}

#[test]
fn pulling_a_subtask_out_to_the_top_level_clears_its_parent() {
    let o = Opts {
        active_nested: true,
        ..Opts::default()
    };
    let h = hover_with(&s1(), Some(&row_over(a())), at(LEFT, UPPER), o).unwrap();
    let p = plan(&h, &s1());
    assert_eq!(p.as_ref().unwrap().parent_id, Some(None));
    assert!(position_of(&p) < a().position);
}

#[test]
fn into_another_parents_subtasks_sets_that_parent() {
    let over = row_with(s1(), |d, _, _, _| *d = 1);
    let h = hover(&a(), &over, at(LEFT, LOWER)).unwrap();
    assert_eq!(plan(&h, &a()).unwrap().parent_id, Some(Some("c".into())));
}

// ── positionNextTo ───────────────────────────────────────────────────────────

#[test]
fn never_collides_with_a_task_thats_hidden_from_the_view() {
    let pos = position_next_to(&all(), &r("a", Edge::After), "c").unwrap();
    assert!(pos > a().position && pos < b().position);
}

#[test]
fn is_none_for_an_unknown_anchor() {
    assert_eq!(position_next_to(&all(), &r("zz", Edge::After), "a"), None);
}

#[test]
fn lands_on_the_right_side_of_a_ref_whose_key_another_projects_task_shares() {
    let x = in_bucket(task("x", &b().position), "b2");
    let every = vec![a(), x.clone(), b(), c()];
    let before = position_next_to(&every, &r("b", Edge::Before), "c").unwrap();
    assert!(before > a().position && before < b().position);
    let tied = vec![a(), b(), x, c()];
    let after = position_next_to(&tied, &r("b", Edge::After), "a").unwrap();
    assert!(after > b().position && after < c().position);
}

// ── drop-write.test.ts ───────────────────────────────────────────────────────

fn base() -> Task {
    Task {
        title: "Write the brief".into(),
        ..task("t", "0000000010")
    }
}

fn names() -> DropNames {
    DropNames {
        bucket_name: Box::new(|id| {
            if id == "b2" {
                "Website".into()
            } else {
                "Inbox".into()
            }
        }),
        assignee_name: Box::new(|id| {
            if id == "u1" {
                "Sam".into()
            } else {
                "you".into()
            }
        }),
        task_title: Box::new(|id| {
            if id == "p" {
                "Plan launch".into()
            } else {
                "Untitled".into()
            }
        }),
        status_name: Box::new(|_| None),
    }
}

fn w(id: &str) -> BulkWrite {
    BulkWrite {
        task_id: id.into(),
        ..BulkWrite::default()
    }
}

#[test]
fn flattens_a_plan_into_the_one_write_shape() {
    let p = ListDropPlan {
        parent_id: Some(None),
        position: Some("0000000015".into()),
        fields: Some(GroupFieldPatch {
            status: Some(StatusKey::Done),
            ..Default::default()
        }),
        ..bare("t")
    };
    assert_eq!(
        write_from_plan(&p),
        BulkWrite {
            parent_id: Some(None),
            position: Some("0000000015".into()),
            status: Some(StatusKey::Done),
            ..w("t")
        }
    );
    let p = ListDropPlan {
        bucket_id: Some("b2".into()),
        fields: Some(GroupFieldPatch {
            assignee_id: Some(None),
            ..Default::default()
        }),
        ..bare("t")
    };
    assert_eq!(
        write_from_plan(&p),
        BulkWrite {
            bucket_id: Some("b2".into()),
            assignee_id: Some(None),
            ..w("t")
        }
    );
}

fn moved_write() -> BulkWrite {
    BulkWrite {
        bucket_id: Some("b2".into()),
        position: Some("0000000099".into()),
        status: Some(StatusKey::Done),
        ..w("t")
    }
}

fn moved_after() -> Task {
    Task {
        bucket_id: "b2".into(),
        position: "0000000099".into(),
        status: TaskStatus::Done,
        ..base()
    }
}

#[test]
fn undo_puts_back_every_field_the_drop_changed() {
    let u = undo_write(&moved_write(), &base(), &moved_after(), &moved_after());
    assert_eq!(
        u.write,
        Some(BulkWrite {
            bucket_id: Some("b1".into()),
            position: Some("0000000010".into()),
            status: Some(StatusKey::Todo),
            ..w("t")
        })
    );
    assert!(u.kept.is_empty());
}

#[test]
fn undo_leaves_a_field_someone_changed_since_and_says_which() {
    let current = Task {
        status: TaskStatus::InProgress,
        ..moved_after()
    };
    let u = undo_write(&moved_write(), &base(), &moved_after(), &current);
    assert_eq!(
        u.write,
        Some(BulkWrite {
            bucket_id: Some("b1".into()),
            position: Some("0000000010".into()),
            ..w("t")
        })
    );
    assert_eq!(u.kept, vec!["status"]);
}

#[test]
fn undo_has_nothing_to_write_when_everything_changed_since() {
    let current = Task {
        bucket_id: "b3".into(),
        position: "0000000001".into(),
        status: TaskStatus::Todo,
        ..moved_after()
    };
    let u = undo_write(&moved_write(), &base(), &moved_after(), &current);
    assert_eq!(u.write, None);
    assert_eq!(u.kept, vec!["bucket_id", "position", "status"]);
}

#[test]
fn undo_puts_a_status_back_by_id_even_within_one_category() {
    let before = Task {
        status: TaskStatus::InProgress,
        status_id: Some("s-doing".into()),
        ..base()
    };
    let write = BulkWrite {
        status: Some(StatusKey::InProgress),
        status_id: Some("s-review".into()),
        ..w("t")
    };
    let saved = Task {
        status_id: Some("s-review".into()),
        ..before.clone()
    };
    let u = undo_write(&write, &before, &saved, &saved);
    assert_eq!(
        u.write,
        Some(BulkWrite {
            status: Some(StatusKey::InProgress),
            status_id: Some("s-doing".into()),
            ..w("t")
        })
    );
    assert!(u.kept.is_empty());
}

#[test]
fn undo_restores_a_cleared_parent_and_an_assignee() {
    let before = Task {
        parent_id: Some("p".into()),
        assignee_id: Some("u1".into()),
        ..base()
    };
    let write = BulkWrite {
        parent_id: Some(None),
        assignee_id: Some(None),
        ..w("t")
    };
    let saved = Task {
        parent_id: None,
        assignee_id: None,
        ..base()
    };
    assert_eq!(
        undo_write(&write, &before, &saved, &saved).write,
        Some(BulkWrite {
            parent_id: Some(Some("p".into())),
            assignee_id: Some(Some("u1".into())),
            ..w("t")
        })
    );
}

#[test]
fn drop_label_names_the_most_telling_change() {
    let n = names();
    let lbl = |write: BulkWrite| drop_label(&write, &n, None);
    assert_eq!(
        lbl(BulkWrite {
            bucket_id: Some("b2".into()),
            parent_id: Some(None),
            ..w("t")
        }),
        "Moved to Website"
    );
    assert_eq!(
        lbl(BulkWrite {
            status: Some(StatusKey::InProgress),
            position: Some("x".into()),
            ..w("t")
        }),
        "Moved to In progress"
    );
    assert_eq!(
        lbl(BulkWrite {
            status: Some(StatusKey::Archived),
            ..w("t")
        }),
        "Moved to Won’t do"
    );
    assert_eq!(
        lbl(BulkWrite {
            assignee_id: Some(Some("u1".into())),
            ..w("t")
        }),
        "Assigned to Sam"
    );
    assert_eq!(
        lbl(BulkWrite {
            assignee_id: Some(None),
            ..w("t")
        }),
        "Unassigned"
    );
    assert_eq!(
        lbl(BulkWrite {
            priority: Some(Some(PriorityLevel::High)),
            ..w("t")
        }),
        "Set to High priority"
    );
    assert_eq!(
        lbl(BulkWrite {
            priority: Some(None),
            ..w("t")
        }),
        "Priority cleared"
    );
    assert_eq!(
        lbl(BulkWrite {
            parent_id: Some(Some("p".into())),
            ..w("t")
        }),
        "Moved under “Plan launch”"
    );
    assert_eq!(
        lbl(BulkWrite {
            parent_id: Some(Some("p".into())),
            bucket_id: Some("b2".into()),
            ..w("t")
        }),
        "Moved under “Plan launch”"
    );
    assert_eq!(
        drop_label(
            &BulkWrite {
                parent_id: Some(None),
                ..w("t")
            },
            &n,
            Some("p")
        ),
        "Moved out of “Plan launch”"
    );
    assert_eq!(
        lbl(BulkWrite {
            position: Some("x".into()),
            ..w("t")
        }),
        "Moved"
    );
}
