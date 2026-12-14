//! NT-14 contract: the Tasks sidebar's project rules, ported one to one from
//! `apps/app/src/features/tasks/sidebar.test.ts` (23 cases): colours, areas and their projects,
//! each person's own order (MOD-38), what a delete or an archive will do (REPLAN 78), archive
//! filtering (`lib/bucket-rows.ts` `splitArchived`), and remembered collapse
//! (`bucket-rail.tsx` `parseCollapsedSections`).
//!
//! The trap: the rail's rows are worked out here, without GPUI, so the rail only draws them.

use std::sync::Arc;

use moduo_contracts::model::{Area, Bucket, Task};
use moduo_contracts::vocab::{LabelColor, TaskStatus};
use moduo_tasks_core::order::project::ProjectDrop;
use moduo_tasks_core::sidebar::{
    area_move_after, bucket_color_options, bucket_dot_color, order_projects,
    parse_collapsed_sections, project_delete_plan, project_delete_summary, project_open_work,
    project_order_drop, sidebar_groups, sidebar_projects, split_archived, stored_bucket_color,
    AreaMove, ProjectDeleteSummary,
};
use moduo_tasks_core::table::rows_of;

const NOW: &str = "2026-10-01T00:00:00.000Z";

fn bucket(id: &str, position: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u".into(),
        name: id.into(),
        is_system: false,
        group: None,
        position: position.into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: NOW.into(),
        updated_at: NOW.into(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn in_area(mut b: Bucket, area: &str) -> Bucket {
    b.area_id = Some(Some(area.into()));
    b
}

fn system(mut b: Bucket) -> Bucket {
    b.is_system = true;
    b
}

fn archived(mut b: Bucket) -> Bucket {
    b.archived_at = Some(NOW.into());
    b
}

fn task(id: &str, bucket_id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        creator_id: "u".into(),
        assignee_id: Some("u".into()),
        bucket_id: bucket_id.into(),
        title: id.into(),
        position: id.into(),
        created_at: NOW.into(),
        updated_at: NOW.into(),
        ..Task::default()
    }
}

fn assigned(mut t: Task, who: Option<&str>) -> Task {
    t.assignee_id = who.map(str::to_string);
    t
}

fn status(mut t: Task, s: TaskStatus) -> Task {
    t.status = s;
    t
}

fn child_of(mut t: Task, parent: &str) -> Task {
    t.parent_id = Some(parent.into());
    t
}

fn area(id: &str, position: f64) -> Area {
    Area {
        id: id.into(),
        workspace_id: "w".into(),
        name: id.into(),
        color: None,
        position,
        shared: true,
        created_by: Some("u".into()),
        created_at: NOW.into(),
        updated_at: NOW.into(),
    }
}

fn ids(projects: &[Bucket]) -> Vec<&str> {
    projects.iter().map(|p| p.id.as_str()).collect()
}

fn arcs(tasks: Vec<Task>) -> Vec<Arc<Task>> {
    tasks.into_iter().map(Arc::new).collect()
}

fn task_ids(tasks: &[Arc<Task>]) -> Vec<&str> {
    tasks.iter().map(|t| t.id.as_str()).collect()
}

fn order(ids: &[&str]) -> Vec<String> {
    ids.iter().map(|s| s.to_string()).collect()
}

// ── colours (U6-1) ──────────────────────────────────────────────────────────

#[test]
fn shows_a_projects_hue_and_neutral_gray_for_none_or_an_unknown_name() {
    assert_eq!(bucket_dot_color(Some("teal")), LabelColor::Teal);
    assert_eq!(bucket_dot_color(None), LabelColor::Gray);
    assert_eq!(bucket_dot_color(Some("chartreuse")), LabelColor::Gray);
}

#[test]
fn stores_neutral_as_no_colour_so_it_follows_the_default() {
    assert_eq!(stored_bucket_color(LabelColor::Gray), None);
    assert_eq!(stored_bucket_color(LabelColor::Violet), Some("violet"));
}

#[test]
fn offers_the_label_hues_neutral_first() {
    let options = bucket_color_options();
    assert_eq!(options[0].value, LabelColor::Gray);
    assert_eq!(options[0].label, "Neutral");
    assert!(options.iter().any(|o| o.value == LabelColor::Blue));
    assert_eq!(options[1].label, "Blue");
}

// ── areas and their projects (REPLAN 14) ────────────────────────────────────

fn areas_fixture() -> (Area, Area, [Bucket; 5]) {
    let product = area("product", 1.0);
    let clients = area("clients", 2.0);
    let a = bucket("a", "0000000100");
    let x = in_area(bucket("x", "0000000150"), "clients");
    let b = in_area(bucket("b", "0000000200"), "product");
    let lost = in_area(bucket("lost", "0000000250"), "deleted-area");
    let inbox = system(bucket("inbox", "a0"));
    (product, clients, [inbox, a, x, b, lost])
}

#[test]
fn projects_without_an_area_first_then_each_area_in_order_with_its_projects() {
    let (product, clients, projects) = areas_fixture();
    let g = sidebar_groups(&projects, &[clients, product], &[]);
    assert_eq!(ids(&g.loose), ["a", "lost"]);
    let shown: Vec<(&str, Vec<&str>)> = g
        .areas
        .iter()
        .map(|e| (e.area.id.as_str(), ids(&e.projects)))
        .collect();
    assert_eq!(shown, [("product", vec!["b"]), ("clients", vec!["x"])]);
}

#[test]
fn an_empty_area_still_shows() {
    let (product, _, _) = areas_fixture();
    assert_eq!(sidebar_groups(&[], &[product], &[]).areas.len(), 1);
}

#[test]
fn moves_an_area_one_place_up_or_down() {
    let (product, clients, _) = areas_fixture();
    let school = area("school", 3.0);
    let list = [product, clients, school];
    assert_eq!(area_move_after(&list, "clients", AreaMove::Up), Some(None));
    assert_eq!(
        area_move_after(&list, "school", AreaMove::Up),
        Some(Some("product".into()))
    );
    assert_eq!(
        area_move_after(&list, "product", AreaMove::Down),
        Some(Some("clients".into()))
    );
    assert_eq!(area_move_after(&list, "product", AreaMove::Up), None);
    assert_eq!(area_move_after(&list, "school", AreaMove::Down), None);
}

// ── each person's own project order (MOD-38) ────────────────────────────────

fn order_fixture() -> (Vec<Area>, Vec<Bucket>) {
    let a = bucket("a", "0000000100");
    let b = bucket("b", "0000000200");
    let c = bucket("c", "0000000300");
    let x = in_area(bucket("x", "0000000150"), "clients");
    let y = in_area(bucket("y", "0000000250"), "clients");
    (vec![area("clients", 1.0)], vec![a, x, b, y, c])
}

/// The sidebar as one person sees it with this order: (loose, clients).
fn shown(list: &[Bucket], areas: &[Area], order: &[String]) -> (Vec<String>, Vec<String>) {
    let g = sidebar_groups(list, areas, order);
    let own = |p: &[Bucket]| p.iter().map(|b| b.id.clone()).collect::<Vec<_>>();
    (
        own(&g.loose),
        g.areas
            .first()
            .map(|e| own(&e.projects))
            .unwrap_or_default(),
    )
}

fn pair(loose: &[&str], clients: &[&str]) -> (Vec<String>, Vec<String>) {
    (order(loose), order(clients))
}

#[test]
fn without_an_order_of_your_own_the_workspaces() {
    let (areas, list) = order_fixture();
    assert_eq!(
        shown(&list, &areas, &[]),
        pair(&["a", "b", "c"], &["x", "y"])
    );
}

#[test]
fn your_placed_projects_in_your_order_then_the_rest_in_the_workspaces() {
    let (areas, list) = order_fixture();
    let abc = [list[0].clone(), list[2].clone(), list[4].clone()];
    assert_eq!(
        ids(&order_projects(&abc, &order(&["c", "a"]))),
        ["c", "a", "b"]
    );
    // A project made since you last dragged lands at the end of its area.
    assert_eq!(
        shown(&list, &areas, &order(&["c", "b", "y", "x"])),
        pair(&["c", "b", "a"], &["y", "x"])
    );
}

#[test]
fn top_to_bottom_as_the_sidebar_lists_them_for_filter_project() {
    let (areas, list) = order_fixture();
    // Your order ranks y before a, yet the area-less projects still lead.
    assert_eq!(
        ids(&sidebar_projects(&list, &areas, &order(&["y", "a"]))),
        ["a", "b", "c", "y", "x"]
    );
}

#[test]
fn moving_down_places_it_after_the_target_in_your_order_only() {
    let (areas, list) = order_fixture();
    let drop = project_order_drop(&list, &areas, &[], "a", "b", true);
    assert_eq!(
        drop,
        Some(ProjectDrop {
            order: order(&["b", "a", "c", "x", "y"]),
            area_id: None,
            area_changed: false,
        })
    );
    assert_eq!(
        shown(&list, &areas, &drop.unwrap().order).0,
        order(&["b", "a", "c"])
    );
}

#[test]
fn moving_up_places_it_before_the_target() {
    let (areas, list) = order_fixture();
    let drop = project_order_drop(&list, &areas, &[], "c", "a", true).unwrap();
    assert_eq!(shown(&list, &areas, &drop.order).0, order(&["c", "a", "b"]));
}

#[test]
fn works_from_the_order_you_already_have() {
    let (areas, list) = order_fixture();
    let drop = project_order_drop(
        &list,
        &areas,
        &order(&["c", "b", "a", "y", "x"]),
        "a",
        "c",
        true,
    )
    .unwrap();
    assert_eq!(
        shown(&list, &areas, &drop.order),
        pair(&["a", "c", "b"], &["y", "x"])
    );
}

#[test]
fn a_drop_on_a_project_in_another_area_lands_before_it_and_names_that_area() {
    let (areas, list) = order_fixture();
    let drop = project_order_drop(&list, &areas, &[], "b", "y", true).unwrap();
    assert_eq!(drop.area_id.as_deref(), Some("clients"));
    assert!(drop.area_changed);
    // Once the project is filed there, it sits where it was dropped.
    let filed: Vec<Bucket> = list
        .iter()
        .map(|p| {
            if p.id == "b" {
                in_area(p.clone(), "clients")
            } else {
                p.clone()
            }
        })
        .collect();
    let g = sidebar_groups(&filed, &areas, &drop.order);
    assert_eq!(ids(&g.areas[0].projects), ["x", "b", "y"]);
}

#[test]
fn someone_who_cant_edit_reorders_inside_an_area_never_into_another_one() {
    let (areas, list) = order_fixture();
    assert_eq!(
        project_order_drop(&list, &areas, &[], "y", "x", false).map(|d| d.order),
        Some(order(&["a", "b", "c", "y", "x"]))
    );
    assert_eq!(
        project_order_drop(&list, &areas, &[], "b", "y", false),
        None
    );
}

#[test]
fn dropping_on_itself_or_an_unknown_project_changes_nothing() {
    let (areas, list) = order_fixture();
    assert_eq!(project_order_drop(&list, &areas, &[], "a", "a", true), None);
    assert_eq!(
        project_order_drop(&list, &areas, &[], "a", "nope", true),
        None
    );
}

// ── what deleting or archiving a project does (REPLAN 78) ───────────────────

fn delete_fixture() -> Vec<Arc<Task>> {
    arcs(vec![
        assigned(task("open-mine", "p"), Some("me")),
        assigned(task("open-free", "p"), None),
        assigned(task("open-anna", "p"), Some("anna")),
        status(
            child_of(assigned(task("step-done", "p"), Some("bob")), "open-anna"),
            TaskStatus::Done,
        ),
        status(task("done", "p"), TaskStatus::Done),
        status(task("wont", "p"), TaskStatus::Archived),
        status(
            assigned(task("done-parent", "p"), Some("anna")),
            TaskStatus::Done,
        ),
        child_of(task("open-step", "p"), "done-parent"),
        task("elsewhere", "q"),
    ])
}

#[test]
fn counts_the_open_trees_with_their_steps_and_the_finished_ones() {
    assert_eq!(
        project_delete_summary(&delete_fixture(), "p", Some("me")),
        ProjectDeleteSummary {
            moving: 6,
            to_you: 2,
            finished: 2,
        }
    );
}

#[test]
fn an_empty_project_has_nothing_to_move_or_delete() {
    assert_eq!(
        project_delete_summary(&delete_fixture(), "empty", Some("me")),
        ProjectDeleteSummary {
            moving: 0,
            to_you: 0,
            finished: 0,
        }
    );
}

#[test]
fn the_archive_prompt_counts_every_unfinished_task_and_moves_only_the_tops() {
    let work = project_open_work(&delete_fixture(), "p");
    let mut open = task_ids(&work.open);
    open.sort_unstable();
    assert_eq!(open, ["open-anna", "open-free", "open-mine", "open-step"]);
    // open-step's parent is finished, so it moves on its own.
    let mut tops = task_ids(&work.tops);
    tops.sort_unstable();
    assert_eq!(tops, ["open-anna", "open-free", "open-mine", "open-step"]);
    let nested = project_open_work(
        &[task("top", "p"), child_of(task("sub", "p"), "top")].map(Arc::new),
        "p",
    );
    assert_eq!(task_ids(&nested.tops), ["top"]);
}

// ── archive filtering (U6-4) ────────────────────────────────────────────────

#[test]
fn sets_archived_projects_and_their_tasks_apart_never_the_inbox() {
    let inbox = archived(system(bucket("inbox", "a0")));
    let live = bucket("live", "1");
    let arch = archived(bucket("arch", "2"));
    let tasks = rows_of(vec![
        task("t-live", "live"),
        task("t-arch", "arch"),
        task("t-inbox", "inbox"),
    ]);
    let split = split_archived(&Arc::new(vec![inbox, live, arch]), &tasks);
    assert_eq!(ids(&split.buckets), ["inbox", "live"]);
    assert_eq!(ids(&split.archived_buckets), ["arch"]);
    assert_eq!(task_ids(&split.tasks), ["t-live", "t-inbox"]);
    assert_eq!(task_ids(&split.archived_tasks), ["t-arch"]);
}

#[test]
fn keeps_the_same_lists_when_nothing_is_archived() {
    let buckets = Arc::new(vec![
        archived(system(bucket("inbox", "a0"))),
        bucket("live", "1"),
    ]);
    let tasks = rows_of(vec![task("t-live", "live")]);
    let split = split_archived(&buckets, &tasks);
    assert!(Arc::ptr_eq(&split.buckets, &buckets));
    assert!(Arc::ptr_eq(&split.tasks, &tasks));
}

// ── a delete, as shown before the server answers (REPLAN 78) ────────────────

#[test]
fn lands_the_open_work_youll_own_in_your_inbox_everything_else_leaves() {
    let mut mine = assigned(task("mine", "d"), Some("me"));
    mine.section_id = Some(Some("s1".into()));
    let mut deleted = task("t-deleted", "d");
    deleted.deleted_at = Some(NOW.into());
    let tasks = arcs(vec![
        task("t-live", "live"),
        mine,
        assigned(task("free", "d"), None),
        assigned(task("annas", "d"), Some("anna")),
        child_of(assigned(task("annas-step", "d"), Some("me")), "annas"),
        status(
            assigned(task("finished", "d"), Some("me")),
            TaskStatus::Done,
        ),
        deleted,
    ]);
    let plan = project_delete_plan(&tasks, "d", Some("inbox"), Some("me"));
    assert_eq!(plan.to_inbox, order(&["mine", "free"]));
    // A step goes with its top task (Anna's Inbox); finished work to Recently deleted.
    assert_eq!(plan.gone, order(&["annas", "annas-step", "finished"]));
}

#[test]
fn without_an_inbox_to_show_nothing_lands_anywhere_yet() {
    let plan = project_delete_plan(
        &[assigned(task("mine", "d"), Some("me"))].map(Arc::new),
        "d",
        None,
        Some("me"),
    );
    assert!(plan.to_inbox.is_empty());
    assert_eq!(plan.gone, order(&["mine"]));
}

// ── collapse persistence (REPLAN 29e) ───────────────────────────────────────

#[test]
fn reads_the_remembered_collapsed_groups_and_anything_unreadable_as_none() {
    assert_eq!(
        parse_collapsed_sections(Some(r#"["area:a1","pinned"]"#)),
        order(&["area:a1", "pinned"])
    );
    assert!(parse_collapsed_sections(Some("{")).is_empty());
    assert!(parse_collapsed_sections(None).is_empty());
}
