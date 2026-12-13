//! NT-9: position keys and the orders built on them, ported one to one from
//! `apps/app/src/features/tasks/` `helpers.test.ts` (6), `reorder.test.ts` (21), `order.test.ts`
//! (5), `subtask-order.test.ts` (2) and `project-order.test.ts` (5).
//!
//! The trap: both apps write the same `position` column, so every key minted here must be
//! byte-identical to TypeScript's. Not ported, from `order.test.ts`: "sorting keeps the manual
//! order untouched underneath" (`display.ts` `orderTasks`), "dragging while sorted asks first" and
//! "a cross-project view never writes positions" (`dnd/drop-mode.ts` `resolveListHover` and
//! `planListDrop`): those modules are later blocks'.

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_tasks_core::order::positions::{
    between_positions, end_position, positions_after, positions_before, Placed,
};
use moduo_tasks_core::order::project::{
    begin_project_drop, settle_project_drop, ProjectDrop, ProjectDropStep, ProjectOrders,
};
use moduo_tasks_core::order::reorder::{board_drop_position, move_item, position_for_reorder};
use moduo_tasks_core::order::subtask::subtask_position_at;
use moduo_tasks_core::order::{
    drag_order_for, has_manual_order, shows_sorted_note, sorted_by_label, DragOrder, TaskOrder,
    BACK_TO_MANUAL_ORDER,
};
use moduo_tasks_core::{due_on_to_local_instant, make_task, show_bucket_pill, GroupBy, NewTask};

// ── helpers.test.ts ─────────────────────────────────────────────────────────

const GROUPINGS: [GroupBy; 6] = [
    GroupBy::None,
    GroupBy::Status,
    GroupBy::Bucket,
    GroupBy::Assignee,
    GroupBy::Priority,
    GroupBy::Date,
];

#[test]
fn bucket_pill_implied_never_in_a_single_bucket_scope() {
    for g in GROUPINGS {
        assert!(!show_bucket_pill("inbox", g));
        assert!(!show_bucket_pill("6f1c9a52-bucket", g));
    }
}

#[test]
fn bucket_pill_implied_never_when_grouped_by_bucket() {
    assert!(!show_bucket_pill("all", GroupBy::Bucket));
    assert!(!show_bucket_pill("today", GroupBy::Bucket));
}

#[test]
fn shows_across_buckets_when_nothing_else_names_the_bucket() {
    for g in [
        GroupBy::None,
        GroupBy::Status,
        GroupBy::Assignee,
        GroupBy::Priority,
        GroupBy::Date,
    ] {
        assert!(show_bucket_pill("all", g));
    }
    assert!(show_bucket_pill("today", GroupBy::None));
}

fn la() -> TimeZone {
    TimeZone::get("America/Los_Angeles").expect("tzdb has Los Angeles")
}

fn base() -> NewTask {
    NewTask {
        workspace_id: "w".into(),
        bucket_id: "b".into(),
        title: "t".into(),
        position: "a".into(),
        ..NewTask::default()
    }
}

/// Nov 10's local wall clock at h:m, as an instant.
fn nov10_at(tz: &TimeZone, h: i8, m: i8) -> String {
    let ts = tz
        .to_timestamp(date(2026, 11, 10).at(h, m, 0, 0))
        .expect("a local time");
    moduo_contracts::task_rows::iso_string(ts)
}

#[test]
fn the_due_instants_local_day_at_local_midnight_0030_and_2330() {
    let tz = la();
    let at = [
        due_on_to_local_instant(Some("2026-11-10"), &tz).expect("an instant"),
        nov10_at(&tz, 0, 30),
        nov10_at(&tz, 23, 30),
    ];
    for due in at {
        let t = make_task(
            NewTask {
                due_date: Some(due),
                ..base()
            },
            &tz,
        );
        assert_eq!(t.due_on.as_deref(), Some("2026-11-10"));
    }
}

#[test]
fn a_bare_due_day_is_that_day() {
    let t = make_task(
        NewTask {
            due_date: Some("2026-11-10".into()),
            ..base()
        },
        &la(),
    );
    assert_eq!(t.due_on.as_deref(), Some("2026-11-10"));
}

#[test]
fn no_due_date_no_due_day() {
    assert_eq!(make_task(base(), &la()).due_on, None);
    assert_eq!(
        make_task(
            NewTask {
                due_date: None,
                ..base()
            },
            &la()
        )
        .due_on,
        None
    );
}

// ── reorder.test.ts: positionForReorder ─────────────────────────────────────

fn ladder() -> (String, String, String) {
    let p0 = end_position([]);
    let p1 = end_position([p0.as_str()]);
    let p2 = end_position([p0.as_str(), p1.as_str()]);
    (p0, p1, p2)
}

#[test]
fn slots_strictly_between_the_new_neighbours_middle() {
    let (p0, p1, p2) = ladder();
    let ordered = [p0.as_str(), p1.as_str(), p2.as_str()];
    let pos = position_for_reorder(&ordered, 1);
    assert!(pos > p0);
    assert!(pos < p2);
}

#[test]
fn sorts_before_everything_at_the_head() {
    let (p0, p1, p2) = ladder();
    let ordered = [p0.as_str(), p1.as_str(), p2.as_str()];
    assert!(position_for_reorder(&ordered, 0) < p1);
}

#[test]
fn sorts_after_everything_at_the_tail() {
    let (p0, p1, p2) = ladder();
    let dragged_to_end = [p1.as_str(), p2.as_str(), p0.as_str()];
    let pos = position_for_reorder(&dragged_to_end, 2);
    assert!(pos > p2);
    assert!(pos > p1);
}

#[test]
fn matches_between_positions_for_the_interior_case() {
    let (p0, p1, p2) = ladder();
    let ordered = [p0.as_str(), p1.as_str(), p2.as_str()];
    assert_eq!(
        position_for_reorder(&ordered, 1),
        between_positions(Some(&p0), Some(&p2))
    );
}

// ── reorder.test.ts: betweenPositions ───────────────────────────────────────

#[test]
fn subdivides_instead_of_colliding_when_the_integer_gap_is_exhausted() {
    let lo = end_position([]);
    let mut hi = end_position([lo.as_str()]);
    let mut subdivided = false;
    for _ in 0..60 {
        let mid = between_positions(Some(&lo), Some(&hi));
        assert!(mid > lo);
        assert!(mid < hi);
        if mid.len() > lo.len() {
            subdivided = true;
        }
        hi = mid;
    }
    assert!(subdivided);
}

#[test]
fn subdivides_between_two_adjacent_fixed_width_keys() {
    let lo = end_position([]);
    let mut hi = end_position([lo.as_str()]);
    let mut prev = hi.clone();
    let mut i = 0;
    while i < 40 && hi.len() == lo.len() {
        prev = hi.clone();
        hi = between_positions(Some(&lo), Some(&hi));
        i += 1;
    }
    assert!(hi.len() > lo.len());
    assert!(hi > lo);
    assert!(hi < prev);
}

#[test]
fn recovers_deterministically_from_an_equal_legacy_tie_bound() {
    let k = end_position([]);
    let out = between_positions(Some(&k), Some(&k));
    assert!(out > k);
    assert_eq!(between_positions(Some(&k), Some(&k)), out);
}

#[test]
fn legacy_over_width_keys_never_collide() {
    let legacy = "5000000000000000";
    let after = end_position([legacy]);
    assert_ne!(after, legacy);
    assert!(after.as_str() > legacy);
    let stepped = between_positions(Some(legacy), None);
    assert!(stepped.as_str() > legacy);
    let between = between_positions(Some(legacy), Some(&after));
    assert!(between.as_str() > legacy && between < after);
}

#[test]
fn keeps_open_ends_consistent_with_end_position() {
    let a = end_position([]);
    assert_eq!(
        between_positions(Some(&a), None),
        end_position([a.as_str()])
    );
    assert!(between_positions(None, Some(&a)) < a);
}

// ── reorder.test.ts: moveItem ───────────────────────────────────────────────

#[test]
fn moves_an_item_forward() {
    assert_eq!(move_item(&["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
}

#[test]
fn moves_an_item_backward() {
    assert_eq!(move_item(&["a", "b", "c", "d"], 3, 1), ["a", "d", "b", "c"]);
}

#[test]
fn is_a_no_op_when_from_equals_to() {
    assert_eq!(move_item(&["a", "b", "c"], 1, 1), ["a", "b", "c"]);
}

#[test]
fn does_not_mutate_the_input() {
    let input = ["a", "b", "c"];
    let _ = move_item(&input, 0, 2);
    assert_eq!(input, ["a", "b", "c"]);
}

// ── reorder.test.ts: positionsAfter ─────────────────────────────────────────

fn sorted(v: &[String]) -> Vec<String> {
    let mut s = v.to_vec();
    s.sort();
    s
}

fn unique(v: &[String]) -> usize {
    v.iter().collect::<std::collections::HashSet<_>>().len()
}

#[test]
fn returns_ascending_unique_non_empty_keys() {
    let out = positions_after(4, &[]);
    assert_eq!(out.len(), 4);
    assert!(out.iter().all(|p| !p.is_empty()));
    assert_eq!(sorted(&out), out);
    assert_eq!(unique(&out), out.len());
}

#[test]
fn sorts_every_new_key_after_every_existing_sibling() {
    let first = end_position([]);
    let existing = [first.clone(), end_position([first.as_str()])];
    let refs: Vec<&str> = existing.iter().map(String::as_str).collect();
    let out = positions_after(3, &refs);
    let max_existing = existing.iter().max().expect("two keys");
    assert!(out.iter().all(|p| p > max_existing));
    assert_eq!(sorted(&out), out);
}

#[test]
fn appends_past_a_subdivided_variable_width_key_without_collapsing() {
    let existing = ["5000000000000000"];
    let out = positions_after(3, &existing);
    assert!(out.iter().all(|p| p.as_str() > existing[0]));
    assert_eq!(unique(&out), 3);
    assert_eq!(sorted(&out), out);
}

#[test]
fn is_empty_for_a_zero_or_negative_count() {
    assert!(positions_after(0, &[]).is_empty());
    assert!(positions_after(-3, &[]).is_empty());
}

// ── reorder.test.ts: boardDropPosition ──────────────────────────────────────

fn four() -> [String; 4] {
    let v = positions_after(4, &[]);
    [v[0].clone(), v[1].clone(), v[2].clone(), v[3].clone()]
}

fn column(a: &str, hidden_done: &str, b: &str) -> Vec<Placed> {
    vec![
        Placed::new("a", a),
        Placed::new("done", hidden_done), // hidden by Display, still in the column
        Placed::new("b", b),
    ]
}

#[test]
fn a_reorder_never_lands_on_a_hidden_tasks_key() {
    let [a, hidden, b, _] = four();
    let col = column(&a, &hidden, &b);
    let pos = board_drop_position("b", Some("a"), &col, &col).expect("a move");
    assert!(pos < a);
}

#[test]
fn dropping_into_a_column_whose_cards_are_all_hidden_goes_after_them() {
    let [a, _, b, c] = four();
    let done_column = vec![Placed::new("d1", &a), Placed::new("d2", &b)];
    let source = vec![Placed::new("x", &c)];
    let pos = board_drop_position("x", None, &source, &done_column).expect("a move");
    assert!(pos > b);
    assert_ne!(pos, between_positions(None, None));
}

#[test]
fn dropping_on_a_card_inserts_before_it() {
    let [a, hidden, b, c] = four();
    let col = column(&a, &hidden, &b);
    let source = vec![Placed::new("x", &c)];
    let pos = board_drop_position("x", Some("b"), &source, &col).expect("a move");
    assert!(pos > hidden && pos < b);
}

#[test]
fn is_no_move_on_its_own_columns_gutter_or_onto_itself() {
    let [a, hidden, b, _] = four();
    let col = column(&a, &hidden, &b);
    assert_eq!(board_drop_position("a", None, &col, &col), None);
    assert_eq!(board_drop_position("a", Some("a"), &col, &col), None);
}

// ── order.test.ts ───────────────────────────────────────────────────────────

#[test]
fn lives_in_a_project_and_the_inbox() {
    assert!(has_manual_order("p1"));
    assert!(has_manual_order("inbox"));
    assert!(!has_manual_order("all"));
    assert!(!has_manual_order("mine"));
    assert!(!has_manual_order("today"));
}

#[test]
fn sorting_a_project_view_shows_the_sorted_note_with_its_action() {
    assert_eq!(drag_order_for("p1", TaskOrder::Manual), DragOrder::Manual);
    assert_eq!(drag_order_for("p1", TaskOrder::Due), DragOrder::Sorted);
    assert!(shows_sorted_note("p1", TaskOrder::Due));
    assert!(!shows_sorted_note("p1", TaskOrder::Manual));
    assert_eq!(
        format!(
            "{} · {}",
            sorted_by_label(TaskOrder::Due).expect("a sort"),
            BACK_TO_MANUAL_ORDER
        ),
        "Sorted by due date · Back to manual order"
    );
    assert_eq!(
        sorted_by_label(TaskOrder::Id).as_deref(),
        Some("Sorted by ID")
    );
    assert!(!shows_sorted_note("all", TaskOrder::Due));
    assert!(!shows_sorted_note("mine", TaskOrder::Priority));
}

// ── subtask-order.test.ts ───────────────────────────────────────────────────

fn all() -> Vec<Placed> {
    vec![
        Placed::new("p", "0000000010"),
        Placed::new("s1", "0000000020"),
        Placed::new("x", "0000000025"), // another project's task, between them
        Placed::new("s2", "0000000030"),
        Placed::new("s3", "0000000040"),
    ]
}

const SIBLINGS: [&str; 3] = ["s1", "s2", "s3"];

fn order_with(moving: &str, position: &str) -> Vec<String> {
    let mut rows: Vec<(String, String)> = all()
        .into_iter()
        .map(|t| {
            let p = if t.id == moving {
                position.to_string()
            } else {
                t.position
            };
            (t.id, p)
        })
        .filter(|(id, _)| id != "p" && id != "x")
        .collect();
    rows.sort_by(|a, b| a.1.cmp(&b.1));
    rows.into_iter().map(|(id, _)| id).collect()
}

#[test]
fn moves_up_and_down_among_the_parents_subtasks() {
    let up = subtask_position_at(&all(), &SIBLINGS, "s3", 0).expect("a move");
    assert_eq!(order_with("s3", &up), ["s3", "s1", "s2"]);
    let down = subtask_position_at(&all(), &SIBLINGS, "s1", 2).expect("a move");
    assert_eq!(order_with("s1", &down), ["s2", "s3", "s1"]);
    let one_up = subtask_position_at(&all(), &SIBLINGS, "s2", 0).expect("a move");
    assert_eq!(order_with("s2", &one_up), ["s2", "s1", "s3"]);
}

#[test]
fn nothing_to_write_at_its_own_place_or_past_either_end() {
    assert_eq!(subtask_position_at(&all(), &SIBLINGS, "s2", 1), None);
    assert_eq!(subtask_position_at(&all(), &SIBLINGS, "s1", -1), None);
    assert_eq!(subtask_position_at(&all(), &SIBLINGS, "s3", 3), None);
    assert_eq!(subtask_position_at(&all(), &SIBLINGS, "nope", 0), None);
}

// ── project-order.test.ts ───────────────────────────────────────────────────
// TypeScript writes synced preferences and awaits the area move; here the drop is two steps,
// `begin_project_drop` (written at once) and `settle_project_drop` (the move's answer), over the
// orders map the preferences hold, so a newer drop can land in between.

const WS: &str = "w1";

fn ids(v: &[&str]) -> Vec<String> {
    v.iter().map(|s| s.to_string()).collect()
}

fn orders() -> ProjectOrders {
    let mut o = ProjectOrders::new();
    o.insert(WS.into(), ids(&["a", "b", "c"]));
    o
}

fn drop(order: &[&str], area: Option<&str>, changed: bool) -> ProjectDrop {
    ProjectDrop {
        order: ids(order),
        area_id: area.map(str::to_string),
        area_changed: changed,
    }
}

#[test]
fn a_drop_inside_an_area_writes_the_new_order_and_moves_nothing() {
    let mut o = orders();
    let step = begin_project_drop(&mut o, WS, &drop(&["b", "a", "c"], None, false));
    assert!(matches!(step, ProjectDropStep::Stood));
    assert_eq!(o[WS], ids(&["b", "a", "c"]));
}

#[test]
fn a_drop_into_another_area_shows_at_once_and_stays_once_the_move_lands() {
    let mut o = orders();
    let step = begin_project_drop(&mut o, WS, &drop(&["c", "a", "b"], Some("area-1"), true));
    assert_eq!(o[WS], ids(&["c", "a", "b"]));
    let ProjectDropStep::Pending(p) = step else {
        panic!("a move to wait for")
    };
    assert_eq!(p.area_id.as_deref(), Some("area-1"));
    assert!(settle_project_drop(&mut o, p, true));
    assert_eq!(o[WS], ids(&["c", "a", "b"]));
}

#[test]
fn a_refused_move_puts_the_order_from_before_back() {
    let mut o = orders();
    let ProjectDropStep::Pending(p) =
        begin_project_drop(&mut o, WS, &drop(&["c", "a", "b"], Some("area-1"), true))
    else {
        panic!("a move to wait for")
    };
    assert!(!settle_project_drop(&mut o, p, false));
    assert_eq!(o[WS], ids(&["a", "b", "c"]));
}

#[test]
fn and_with_no_order_of_your_own_before_none_again() {
    let mut o = ProjectOrders::new();
    let ProjectDropStep::Pending(p) =
        begin_project_drop(&mut o, WS, &drop(&["c", "a", "b"], Some("area-1"), true))
    else {
        panic!("a move to wait for")
    };
    // The move failed (offline): a failure reads as refused.
    assert!(!settle_project_drop(&mut o, p, false));
    assert!(!o.contains_key(WS));
}

#[test]
fn a_newer_drop_made_while_the_move_was_pending_is_kept() {
    let mut o = orders();
    let ProjectDropStep::Pending(first) =
        begin_project_drop(&mut o, WS, &drop(&["c", "a", "b"], Some("area-1"), true))
    else {
        panic!("a move to wait for")
    };
    let second = begin_project_drop(&mut o, WS, &drop(&["a", "c", "b"], None, false));
    assert!(matches!(second, ProjectDropStep::Stood));
    settle_project_drop(&mut o, first, false);
    assert_eq!(o[WS], ids(&["a", "c", "b"]));
}

#[test]
fn positions_before_goes_on_top() {
    // Not a TypeScript case: the brief names `positionsBefore` and no test file covers it.
    let first = end_position([]);
    let out = positions_before(3, Some(&first));
    assert_eq!(out.len(), 3);
    assert_eq!(sorted(&out), out);
    assert!(out.iter().all(|p| *p < first));
}
