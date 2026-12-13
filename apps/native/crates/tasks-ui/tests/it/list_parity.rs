//! NV-10 contract (specs/native-visual-parity.md, AC8): what `task-row.tsx`, `task-row-cells.tsx`,
//! `task-meta.tsx` and `task-list-parts.tsx` show. My tasks groups by status with each header's
//! status mark and "+"; Display hides completed tasks behind one "N completed · Show" line at the
//! list's end; a project ends with "+ Add section"; the Inbox says who sees it and where each task
//! came from; the project's name shows only where the scope doesn't imply it; the counts and the
//! assignee sit at the row's end; a scope that nests subtasks reserves the expand gutter.
//!
//! Waiting for drawing: the marks' and lines' order on screen (Add section above the completed
//! line; counts, avatar, then the Focus mark "Add to Focus"), and the glyphs lining up in the gutter.

use crate::list_support;

use std::collections::HashMap;
use std::sync::Arc;

use list_support::*;
use moduo_contracts::model::{Tag, TagLink, Task};
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_core::table::Table;
use moduo_tasks_ui::facts::Glyph;
use moduo_tasks_ui::layout::Item;
use moduo_tasks_ui::list::{completed_words, HeaderAction, HeaderMark, INBOX_NOTE};
use moduo_tasks_ui::row::row_marks;
use moduo_tasks_ui::TasksUi;

fn mk(id: &str, bucket: &str, status: TaskStatus) -> Task {
    Task {
        creator_id: "u1".into(),
        status,
        assignee_id: Some("u1".into()),
        ..named(id, &format!("Task {id}"), bucket)
    }
}

fn mount(place: &str) -> TasksUi {
    let mut sub = mk("sub", "b1", TaskStatus::Todo);
    sub.parent_id = Some("open".into());
    let mut ana = mk("ana", "b1", TaskStatus::Todo);
    ana.assignee_id = Some("u2".into());
    let mut from_ben = mk("triage", "inbox-b", TaskStatus::Todo);
    from_ben.creator_id = "u3".into();
    let tasks = vec![
        mk("open", "b1", TaskStatus::Todo),
        mk("going", "b1", TaskStatus::InProgress),
        mk("done1", "b1", TaskStatus::Done),
        mk("done2", "b1", TaskStatus::Done),
        sub,
        ana,
        from_ben,
    ];
    let mut snap = snapshot(tasks);
    snap.tags = Table::from(vec![Tag {
        id: "g1".into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: "design".into(),
        color: None,
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
    }]);
    snap.tag_links = Arc::new(vec![TagLink {
        id: "l1".into(),
        workspace_id: "w".into(),
        tag_id: "g1".into(),
        entity_type: "task".into(),
        entity_id: "open".into(),
        created_at: String::new(),
    }]);
    let mut t = ui_with(snap, place);
    t.set_people(HashMap::from([
        ("u1".to_string(), "Pat Morgan".to_string()),
        ("u2".to_string(), "Ana Kowalska".to_string()),
        ("u3".to_string(), "Ben Ortiz".to_string()),
    ]));
    t
}

#[test]
fn my_tasks_groups_by_status_with_each_headers_mark_and_add() {
    let t = mount("mine");
    assert_eq!(
        t.list.group_folded("In progress"),
        Some(false),
        "My tasks groups by status by default"
    );
    assert_eq!(
        t.list.header_mark("in_progress"),
        Some(HeaderMark::Status(Glyph::InProgress)),
        "the status mark"
    );
    assert_eq!(
        t.list
            .header_action("in_progress", 1, "In progress", &t.ctx),
        HeaderAction::Add {
            label: "Add a task to In progress".into()
        }
    );
}

#[test]
fn completed_tasks_wait_behind_one_line_at_the_end() {
    let mut t = mount("b1");
    assert!(
        !rows(&t).contains(&"done1".to_string()),
        "Display hides completed tasks"
    );
    let tail: Vec<&Item> = t.list.items().iter().rev().take(2).collect();
    assert!(
        matches!(
            tail[0],
            Item::Completed {
                count: 2,
                shown: false
            }
        ),
        "the completed line ends the list"
    );
    assert!(
        matches!(tail[1], Item::AddSection),
        "a project ends with + Add section, then the completed line"
    );
    assert_eq!(
        completed_words(2, false),
        (
            "2 completed · Show".to_string(),
            "2 completed, show".to_string()
        )
    );
    t.act(|t| t.list.toggle_done_shown(&t.ctx));
    assert!(rows(&t).contains(&"done1".to_string()), "Show lists them");
}

#[test]
fn the_project_shows_only_where_the_scope_does_not_imply_it() {
    let t = mount("b1");
    assert_eq!(
        t.list.facts_of("open").unwrap().project,
        None,
        "a project's own rows"
    );
    let t = mount("mine");
    assert_eq!(
        t.list.facts_of("open").unwrap().project.as_deref(),
        Some("Acme rebrand")
    );
}

#[test]
fn the_inbox_says_who_sees_it_and_where_a_task_came_from() {
    let t = mount("inbox");
    assert_eq!(t.list.note(), Some(INBOX_NOTE));
    assert_eq!(
        INBOX_NOTE,
        "Only you see your Inbox. File a task into a project or assign it, and it moves."
    );
    let f = t.list.facts_of("triage").expect("the Inbox's row");
    assert_eq!(f.source.as_deref(), Some("from Ben"));
    assert_eq!(f.project, None, "the Inbox is implied");
}

#[test]
fn the_row_ends_with_counts_and_the_assignee() {
    let t = mount("b1");
    let open = t.list.facts_of("open").unwrap();
    assert_eq!(row_marks(&open)[0].label, "1 tag: design");
    let ana = t.list.facts_of("ana").unwrap();
    assert_eq!(
        ana.assignee,
        Some(("u2".to_string(), "Ana Kowalska".to_string()))
    );
}

#[test]
fn a_scope_that_nests_subtasks_reserves_the_expand_gutter() {
    let t = mount("b1");
    assert!(
        t.list.expand_slot(),
        "every top-level row keeps the chevron's gutter"
    );
    let t = mount("inbox");
    assert!(!t.list.expand_slot());
}
