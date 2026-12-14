//! NT-44: saved views' pure rules, ported one to one from `views.test.ts` (15 cases).

use moduo_contracts::vocab::{TaskViewScope, TaskViewWordDimension, TasksRole};
use moduo_tasks_core::display::*;
use moduo_tasks_core::views::*;
use moduo_tasks_core::GroupBy;
use serde_json::{json, Value};

fn row() -> Value {
    json!({
        "id": "11111111-1111-4111-8111-111111111111",
        "workspace_id": "w1",
        "owner_id": "u1",
        "name": "Due this week",
        "scope": "all",
        "project_id": null,
        "filters": [{ "dimension": "due", "operator": "is", "values": ["week"] }],
        "display": { "layout": "board", "rows": "detailed" },
        "shared": false,
        "position": 2,
        "seed": null,
        "created_at": "2026-10-13T09:00:00.000Z",
        "updated_at": "2026-10-13T09:00:00.000Z",
        "deleted_at": null,
    })
}

fn with(over: Value) -> Value {
    let mut r = row();
    for (k, v) in over.as_object().unwrap() {
        r[k] = v.clone();
    }
    r
}

fn view() -> TaskView {
    task_view_from_row(&row()).unwrap()
}

fn std_prefs(v: &TaskView) -> TasksViewPrefs {
    view_prefs_of(v, RowPreset::Standard)
}

// ── a view's row ──

#[test]
fn reads_into_the_model() {
    let v = task_view_from_row(&row()).unwrap();
    assert_eq!(v.id, "11111111-1111-4111-8111-111111111111");
    assert_eq!(v.owner_id, "u1");
    assert_eq!(v.scope, TaskViewScope::All);
    assert_eq!(v.project_id, None);
    assert!(!v.shared);
    assert_eq!(v.position, 2.0);
}

#[test]
fn drops_a_row_it_cant_read() {
    assert!(task_view_from_row(&with(json!({ "scope": "today" }))).is_none());
    assert!(task_view_from_row(&with(json!({ "scope": "project", "project_id": null }))).is_none());
    assert!(task_view_from_row(&with(json!({ "name": "" }))).is_none());
    assert!(task_view_from_row(&Value::Null).is_none());
    // Only a project view keeps a project.
    assert_eq!(
        task_view_from_row(&with(json!({ "project_id": "p1" })))
            .unwrap()
            .project_id,
        None
    );
}

// ── the selection and the place ──

#[test]
fn a_view_is_view_id_in_the_sidebar_and_in_pinned() {
    assert_eq!(view_selection("abc"), "view:abc");
    assert_eq!(view_id_of(Some("view:abc")).as_deref(), Some("abc"));
    assert_eq!(view_id_of(Some("abc")), None);
    assert_eq!(view_id_of(Some("view:")), None);
    assert_eq!(view_id_of(None), None);
}

#[test]
fn looks_at_all_my_tasks_upcoming_or_its_project() {
    assert_eq!(view_place(&view()), "all");
    let mine = TaskView {
        scope: TaskViewScope::Mine,
        ..view()
    };
    assert_eq!(view_place(&mine), "mine");
    let p = TaskView {
        scope: TaskViewScope::Project,
        project_id: Some("p1".into()),
        ..view()
    };
    assert_eq!(view_place(&p), "p1");
}

#[test]
fn is_saved_from_all_my_tasks_upcoming_and_a_project_nowhere_else() {
    let ids = vec!["p1".to_string()];
    assert_eq!(view_scope_of("all", &ids), Some((TaskViewScope::All, None)));
    assert_eq!(
        view_scope_of("upcoming", &ids),
        Some((TaskViewScope::Upcoming, None))
    );
    assert_eq!(
        view_scope_of("p1", &ids),
        Some((TaskViewScope::Project, Some("p1".into())))
    );
    for place in [
        "inbox",
        "today",
        "wontdo",
        "archived",
        "trash",
        "templates",
        "p2",
    ] {
        assert_eq!(view_scope_of(place, &ids), None, "{place}");
    }
}

// ── Filter and Display ──

#[test]
fn read_through_the_places_own_sanitiser() {
    let v = TaskView {
        display: json!({ "layout": "board", "group": "section", "rows": "nonsense", "properties": ["date"] }),
        filters: json!([
            { "dimension": "due", "operator": "is", "values": ["week"] },
            { "dimension": "gone", "operator": "is", "values": ["x"] },
        ]),
        ..view()
    };
    let prefs = std_prefs(&v);
    assert_eq!(prefs.display.layout, TaskLayout::Board);
    // Section grouping is a project's; All falls back to its own default.
    assert_eq!(
        prefs.display.group,
        tasks_view_defaults("all", None, None, None).display.group
    );
    assert_ne!(prefs.display.group, GroupBy::Section);
    assert_eq!(prefs.display.rows, RowPreset::Standard);
    assert_eq!(prefs.display.properties, vec![RowProperty::Date]);
    assert_eq!(
        prefs.filters,
        vec![json!({ "dimension": "due", "operator": "is", "values": ["week"] })]
    );
}

#[test]
fn a_new_view_starts_blank_over_all() {
    let blank = new_view_prefs(RowPreset::Standard);
    assert_eq!(blank, tasks_view_defaults("all", None, None, None));
    assert!(blank.filters.is_empty());
    assert_eq!(
        new_view_prefs(RowPreset::Detailed).display.rows,
        RowPreset::Detailed
    );
}

#[test]
fn a_view_that_remembers_no_rows_takes_the_roles() {
    let none = TaskView {
        display: json!({}),
        ..view()
    };
    assert_eq!(
        view_prefs_of(&none, RowPreset::Detailed).display.rows,
        RowPreset::Detailed
    );
    let std = TaskView {
        display: json!({ "rows": "standard" }),
        ..view()
    };
    assert_eq!(
        view_prefs_of(&std, RowPreset::Detailed).display.rows,
        RowPreset::Standard
    );
}

#[test]
fn save_changes_shows_only_for_a_real_difference() {
    let a = std_prefs(&view());
    // Key order: the payload round-trips through JSON and reads back the same.
    let (f, d) = view_payload(&a);
    let mut d = d.as_object().unwrap().clone();
    let reversed: serde_json::Map<String, Value> = d
        .iter()
        .rev()
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    d = reversed;
    let back = TaskView {
        display: Value::Object(d),
        filters: f,
        ..view()
    };
    assert!(same_prefs(&a, &std_prefs(&back)));
    let mut list = a.clone();
    list.display.layout = TaskLayout::List;
    assert!(!same_prefs(&a, &list));
    let mut nofilter = a.clone();
    nofilter.filters.clear();
    assert!(!same_prefs(&a, &nofilter));
}

#[test]
fn a_view_saved_before_columns_opens_with_its_places_columns() {
    use DetailedColumn::*;
    let all_view = TaskView {
        display: json!({ "rows": "detailed" }),
        ..view()
    };
    let all = std_prefs(&all_view);
    assert_eq!(
        all.display.detailed_columns,
        vec![Handle, Project, Status, Time, Waiting]
    );
    let pv = TaskView {
        scope: TaskViewScope::Project,
        project_id: Some("p1".into()),
        display: json!({ "rows": "detailed" }),
        ..view()
    };
    assert_eq!(
        std_prefs(&pv).display.detailed_columns,
        vec![Handle, Status, Time, Waiting]
    );
    assert!(same_prefs(&all, &std_prefs(&all_view)));
    let mut switched = all.clone();
    switched.display.detailed_columns.push(Updated);
    assert!(!same_prefs(&all, &switched));
    let saved = TaskView {
        display: json!({ "detailedColumns": ["updated", "project"] }),
        ..view()
    };
    assert_eq!(
        std_prefs(&saved).display.detailed_columns,
        vec![Project, Updated]
    );
}

// ── the Views group ──

fn named(id: &str, name: &str, owner: &str, position: f64) -> TaskView {
    TaskView {
        id: id.into(),
        name: name.into(),
        owner_id: owner.into(),
        position,
        shared: owner != "u1",
        ..view()
    }
}

#[test]
fn yours_in_your_order_then_shared_by_name_deleted_out() {
    let gone = TaskView {
        deleted_at: Some("2026-10-13T10:00:00.000Z".into()),
        ..named("x", "Gone", "u1", 0.0)
    };
    let list = sidebar_views(
        &[
            named("b", "Beta", "u1", 2.0),
            named("s2", "Zed", "u2", 2.0),
            named("a", "Alpha", "u1", 1.0),
            named("s1", "Ann", "u3", 2.0),
            gone,
        ],
        Some("u1"),
    );
    let ids: Vec<&str> = list.iter().map(|v| v.id.as_str()).collect();
    assert_eq!(ids, ["a", "b", "s1", "s2"]);
}

#[test]
fn a_new_views_name_never_repeats_one() {
    let views = [
        named("1", "Waiting", "u1", 0.0),
        named("2", "waiting 2", "u1", 0.0),
    ];
    assert_eq!(free_view_name("Waiting", &views), "Waiting 3");
    assert_eq!(free_view_name("Fresh", &views), "Fresh");
    assert_eq!(free_view_name("  ", &[]), "Untitled view");
}

// ── seeded views ──

fn names(role: Option<TasksRole>) -> Vec<String> {
    seed_views_for(role).into_iter().map(|s| s.name).collect()
}

#[test]
fn the_roles_views_then_done_last_week_for_everyone() {
    assert_eq!(
        names(Some(TasksRole::Creator)),
        ["Pipeline", "Publish dates", "Done last week"]
    );
    assert_eq!(
        names(Some(TasksRole::Personal)),
        ["Today", "Done last week"]
    );
    assert_eq!(names(None), ["Done last week"]);
    assert_eq!(names(Some(TasksRole::Student)), ["Today", "Done last week"]);
    assert_eq!(
        names(Some(TasksRole::Developer)),
        ["This week", "Done last week"]
    );
}

#[test]
fn done_last_week_lists_last_weeks_finished_tasks() {
    let done = &seed_views_for(None)[0];
    assert_eq!(
        done.filters,
        vec![
            json!({ "dimension": "status", "operator": "is", "values": ["done"] }),
            json!({ "dimension": "completed", "operator": "is", "values": ["last_week"] }),
        ]
    );
    assert_eq!(done.display["completed"], "all");
}

fn is_word(s: &str) -> bool {
    let b = s.as_bytes();
    !b.is_empty()
        && b.len() <= 24
        && b[0].is_ascii_lowercase()
        && b.iter().all(|c| c.is_ascii_lowercase() || *c == b'_')
}

#[test]
fn every_seed_is_a_shape_the_server_keeps_and_the_app_reads_back() {
    for role in TasksRole::ALL {
        for seed in seed_views_for(Some(*role)) {
            assert_eq!(
                sanitize_task_filters(Some(&Value::from(seed.filters.clone()))),
                seed.filters
            );
            for c in &seed.filters {
                assert!(TaskViewWordDimension::parse(c["dimension"].as_str().unwrap()).is_some());
                for v in c["values"].as_array().unwrap() {
                    assert!(is_word(v.as_str().unwrap()), "{v}");
                }
            }
            for v in seed.display.as_object().unwrap().values() {
                assert!(is_word(v.as_str().unwrap()), "{v}");
            }
            assert!(is_word(&seed.seed));
            assert_ne!(seed.scope, TaskViewScope::Project);
        }
    }
}

#[test]
fn once_per_person_and_workspace_after_prefs_and_server() {
    let ready = SeedGate {
        prefs_ready: true,
        reached_server: true,
        onboarding_decided: true,
        seeded_already: false,
    };
    assert!(should_seed_views(ready));
    assert!(!should_seed_views(SeedGate {
        prefs_ready: false,
        ..ready
    }));
    assert!(!should_seed_views(SeedGate {
        reached_server: false,
        ..ready
    }));
    assert!(!should_seed_views(SeedGate {
        onboarding_decided: false,
        ..ready
    }));
    assert!(!should_seed_views(SeedGate {
        seeded_already: true,
        ..ready
    }));
}
