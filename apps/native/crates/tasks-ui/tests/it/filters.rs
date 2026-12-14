//! NT-30 contract (AC12 its part): / focuses search and F opens the filter menu; a filter or search
//! that hides every task says "No tasks match" with "Clear filters"; search asks the server when the
//! device copy doesn't hold everything. React: `use-tasks-filters.tsx`, `task-search-field.tsx`,
//! `task-view-states.tsx` (`TasksNoMatch`).

use crate::list_support;

use list_support::*;
use moduo_tasks_ui::keys::TaskKey;
use moduo_tasks_ui::list::{ListBody, SEARCH_KEY};
use moduo_tasks_ui::{Reply, TasksIntent};

#[test]
fn slash_focuses_search_f_opens_the_filter_menu() {
    let mut t = ui((0..3).map(task).collect(), "all");
    cursor(&mut t, "t1");
    assert!(t.key(TaskKey::FocusSearch));
    assert!(t.list.search_open);
    assert_eq!(
        t.take_focus().as_deref(),
        Some(SEARCH_KEY),
        "/ focuses the search field"
    );
    list(&mut t, |l, _, out| l.search_cancel(out));
    assert!(!t.list.search_open, "Esc on an empty field closes it");
    cursor(&mut t, "t1");
    assert!(t.key(TaskKey::OpenFilter));
    assert!(t.list.filter_open, "F opens the filter menu");
    let dims: Vec<String> = t
        .list
        .filter_dimensions(&t.ctx)
        .into_iter()
        .map(|d| d.id)
        .collect();
    assert!(
        dims.iter().any(|d| d == "priority"),
        "on its dimensions (NV-16: `FilterMenu`): {dims:?}"
    );
}

#[test]
fn no_match_offers_to_clear() {
    let mut t = ui((0..3).map(task).collect(), "all");
    list(&mut t, |l, ctx, out| l.set_query("zebra", ctx, out));
    assert!(rows(&t).is_empty());
    assert!(
        matches!(t.list.body(&t.ctx), ListBody::NoMatch { .. }),
        "No tasks match, never \"No tasks\""
    );
    list(&mut t, |l, ctx, _| l.clear_filters(ctx));
    assert_eq!(t.list.body(&t.ctx), ListBody::Rows);
    assert_eq!(rows(&t), ["t0", "t1", "t2"], "the rows are back");
}

#[test]
fn a_filter_hiding_everything_counts_what_it_hides() {
    let mut t = ui((0..3).map(task).collect(), "all");
    list(&mut t, |l, ctx, _| l.toggle_filter("priority", "high", ctx));
    assert_eq!(t.list.filter_name(), "Filter, 1 active");
    match t.list.body(&t.ctx) {
        ListBody::NoMatch { hidden, filters } => assert_eq!((hidden, filters), (3, 1)),
        b => panic!("expected no match, got {b:?}"),
    }
    assert_eq!(
        moduo_tasks_ui::states::no_match_description(3, 1).as_deref(),
        Some("3 hidden by the filter")
    );
}

#[test]
fn search_asks_the_server_when_the_copy_is_truncated() {
    let mut s = snapshot((0..3).map(task).collect());
    s.rest_loaded = false;
    let mut t = ui_with(s, "all");
    list(&mut t, |l, ctx, out| l.set_query("quokka", ctx, out));
    assert_eq!(
        t.take_intents()
            .into_iter()
            .filter(|i| matches!(i, TasksIntent::ServerSearch(_)))
            .collect::<Vec<_>>(),
        vec![TasksIntent::ServerSearch("quokka".into())]
    );
    // Server matches show even when the device copy's title doesn't say so.
    t.reply(Reply::ServerMatches {
        query: "quokka".into(),
        ids: vec!["t1".into()],
    });
    assert_eq!(rows(&t), ["t1"], "the server's match is listed");
}

#[test]
fn a_full_copy_searches_on_the_device_alone() {
    let mut t = ui((0..3).map(task).collect(), "all");
    list(&mut t, |l, ctx, out| l.set_query("number 2", ctx, out));
    assert!(!t
        .take_intents()
        .iter()
        .any(|i| matches!(i, TasksIntent::ServerSearch(_))));
    assert_eq!(rows(&t), ["t2"]);
}
