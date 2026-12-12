//! NT-26: the activity trail's sentences, ported one to one from
//! `apps/app/src/features/tasks/activity.test.ts` (13 cases).

use jiff::tz::TimeZone;
use moduo_tasks_core::activity::{activity_actor_name, activity_line, is_trail_entry, ActorType};
use serde_json::{json, Value};

fn line(op: &str, payload: Value) -> String {
    activity_line(op, &payload, &TimeZone::UTC)
}

#[test]
fn says_you_for_the_current_user() {
    assert_eq!(
        activity_actor_name(ActorType::User, Some("u1"), Some("Maciej"), Some("u1")),
        "You"
    );
}

#[test]
fn uses_the_recorded_label_for_someone_else() {
    assert_eq!(
        activity_actor_name(ActorType::User, Some("u1"), Some("Maciej"), Some("u2")),
        "Maciej"
    );
}

#[test]
fn a_di_reads_as_its_name_never_you() {
    // Its id is the D.I.'s own; even one that matched the person would never read "You".
    assert_eq!(
        activity_actor_name(ActorType::Di, Some("u1"), Some("D.I. Mike"), Some("u1")),
        "D.I. Mike"
    );
    assert_eq!(
        activity_actor_name(ActorType::Di, Some("d1"), None, Some("u1")),
        "A D.I."
    );
    assert_eq!(ActorType::parse("di"), ActorType::Di);
}

#[test]
fn falls_back_quietly_per_actor_type() {
    assert_eq!(
        activity_actor_name(ActorType::User, None, None, Some("u1")),
        "Someone"
    );
    assert_eq!(
        activity_actor_name(ActorType::Agent, None, None, Some("u1")),
        "Moduo"
    );
    assert_eq!(
        activity_actor_name(ActorType::ApiKey, None, None, Some("u1")),
        "An API client"
    );
}

#[test]
fn renders_commit_with_the_queue_date_and_reorders_as_do_last() {
    assert!(
        line("tasks.commit", json!({"for": "2026-06-12", "order": 3}))
            .starts_with("committed this for ")
    );
    assert_eq!(
        line(
            "tasks.commit",
            json!({"for": "2026-06-12", "reordered": true})
        ),
        "sent this to the end of the queue"
    );
}

#[test]
fn maps_status_transitions_to_intent_verbs() {
    let s = |from: &str, to: &str| line("tasks.set_status", json!({"from": from, "to": to}));
    assert_eq!(s("todo", "done"), "completed this");
    assert_eq!(s("done", "todo"), "reopened this");
    assert_eq!(s("todo", "archived"), "marked this Won’t do");
    assert_eq!(s("archived", "todo"), "reopened this");
    assert_eq!(s("todo", "in_progress"), "started this");
}

#[test]
fn names_the_projects_own_status_by_its_category() {
    let s = |p: Value| line("tasks.set_status", p);
    assert_eq!(
        s(
            json!({"from": "todo", "to": "todo", "from_category": "todo", "to_category": "backlog", "to_name": "Backlog"})
        ),
        "set this to Backlog"
    );
    assert_eq!(
        s(
            json!({"from": "todo", "to": "in_progress", "to_category": "in_progress", "to_name": "In review"})
        ),
        "set this to In review"
    );
    assert_eq!(
        s(
            json!({"from": "todo", "to": "in_progress", "to_category": "in_progress", "to_name": "In progress"})
        ),
        "started this"
    );
    assert_eq!(
        s(json!({"to": "done", "to_category": "done", "to_name": "Published"})),
        "completed this"
    );
    assert_eq!(
        s(json!({"to": "archived", "to_category": "wont_do", "to_name": "Canceled"})),
        "marked this Won’t do"
    );
    assert_eq!(
        s(
            json!({"from": "done", "to": "todo", "from_category": "done", "to_category": "todo", "to_name": "Todo"})
        ),
        "reopened this"
    );
    assert_eq!(
        s(
            json!({"from": "todo", "to": "todo", "to_category": "todo", "to_name": "Todo", "reason": "scheduled"})
        ),
        "scheduled this, so it moved to Todo"
    );
}

#[test]
fn describes_personal_queue_adds_and_removals() {
    assert_eq!(line("tasks.queue_add", json!({"at": "end"})), "queued this");
    assert_eq!(
        line("tasks.queue_add", json!({"at": "top"})),
        "queued this first"
    );
    assert_eq!(line("tasks.queue_add", json!({})), "queued this");
    assert_eq!(
        line("tasks.queue_remove", json!({})),
        "removed this from the queue"
    );
    assert!(is_trail_entry("tasks.queue_add"));
}

#[test]
fn describes_the_recurrence_ops_factually() {
    assert!(line(
        "tasks.skip_occurrence",
        json!({"to": "2099-06-14T07:00:00Z"})
    )
    .starts_with("skipped an occurrence — next "));
    let r = line(
        "tasks.catch_up",
        json!({"kind": "reopen", "to": "2099-06-13T07:00:00Z"}),
    );
    assert!(
        r.starts_with("reopened this for ") && r.contains("recurrence"),
        "{r}"
    );
    assert_eq!(
        line("tasks.skip_today", json!({})),
        "skipped this for the day"
    );
    assert_eq!(
        line("tasks.unschedule", json!({})),
        "cleared the scheduled time"
    );
}

#[test]
fn describes_creates_and_field_edits() {
    assert_eq!(
        line("tasks.create", json!({"title": "Logo", "number": 3})),
        "created this"
    );
    assert_eq!(line("tasks.delete", json!({})), "deleted this");
    assert_eq!(line("tasks.restore", json!({})), "restored this");
    assert_eq!(
        line(
            "tasks.update",
            json!({"fields": ["title"], "title": {"from": "Logo", "to": "Logo v2"}})
        ),
        "renamed this to “Logo v2”"
    );
    assert_eq!(
        line("tasks.update", json!({"fields": ["description"]})),
        "edited the description"
    );
    assert_eq!(
        line(
            "tasks.update",
            json!({"fields": ["due_date"], "due_date": {"from": null, "to": null}})
        ),
        "cleared the due date"
    );
    let due = line(
        "tasks.update",
        json!({"fields": ["due_date"], "due_date": {"from": null, "to": "2099-03-04T00:00:00Z"}}),
    );
    assert!(due.starts_with("set the due date to Mar "), "{due}");
    assert_eq!(
        line(
            "tasks.update",
            json!({"fields": ["bucket_id"], "bucket_id": {"from": "b1", "to": "b2"}, "subtasks_moved": 2})
        ),
        "moved this and its 2 subtasks to another project"
    );
    assert_eq!(
        line(
            "tasks.update",
            json!({"fields": ["bucket_id"], "bucket_id": {"from": "b1", "to": "inbox"}, "reason": "project_deleted", "subtasks_moved": 0})
        ),
        "deleted this task's project · it moved to an Inbox"
    );
    assert_eq!(
        line(
            "tasks.update",
            json!({"fields": ["priority"], "priority": {"to": "high"}})
        ),
        "set high priority"
    );
    assert_eq!(
        line(
            "tasks.update",
            json!({"fields": ["title", "due_date", "priority"]})
        ),
        "changed the title, the due date and the priority"
    );
    assert_eq!(line("tasks.update", json!({})), "edited this");
}

#[test]
fn renders_spine_notifications_in_a_neutral_voice() {
    assert_eq!(line("tasks.assigned", json!({})), "assigned this");
    assert_eq!(
        line("tasks.assigned", json!({"to": "u2", "self": false})),
        "assigned this"
    );
    assert_eq!(
        line(
            "tasks.assigned",
            json!({"from": "u2", "to": null, "self": false})
        ),
        "unassigned this"
    );
    assert_eq!(
        line("tasks.assigned", json!({"to": "u1", "self": true})),
        "took this"
    );
    assert_eq!(
        line("tasks.unblocked", json!({"blocker_title": "Ship the API"})),
        "finished “Ship the API”, unblocking this"
    );
    assert_eq!(line("tasks.unblocked", json!({})), "unblocked this");
}

#[test]
fn keeps_the_completed_notification_out_of_the_trail() {
    assert!(!is_trail_entry("tasks.completed"));
    assert!(is_trail_entry("tasks.set_status"));
    assert!(is_trail_entry("tasks.assigned"));
    assert_eq!(line("tasks.completed", json!({})), "completed this");
}

#[test]
fn names_sections_teams_sessions_and_waiting_on() {
    let update = |field: &str, to: Value| {
        line(
            "tasks.update",
            json!({"fields": [field], field: {"from": null, "to": to}}),
        )
    };
    assert_eq!(update("section_id", json!("s1")), "moved this to a section");
    assert_eq!(
        update("section_id", Value::Null),
        "moved this to No section"
    );
    assert_eq!(update("team_id", json!("tm1")), "routed this to a team");
    assert_eq!(
        update("estimate_minutes", json!(90)),
        "changed the estimate"
    );
    assert_eq!(
        line("tasks.session_add", json!({"starts_at": null})),
        "scheduled a session"
    );
    assert_eq!(line("tasks.session_remove", json!({})), "removed a session");
    assert_eq!(
        line(
            "tasks.waiting_add",
            json!({"kind": "text", "label": "Client feedback"})
        ),
        "is waiting on “Client feedback”"
    );
    assert_eq!(
        line("tasks.waiting_add", json!({"kind": "email", "ref": "e1"})),
        "is waiting on an email"
    );
    assert_eq!(
        line(
            "tasks.waiting_remove",
            json!({"kind": "person", "ref": "u2"})
        ),
        "stopped waiting on someone"
    );
}

#[test]
fn never_lies_by_omission() {
    assert_eq!(line("tasks.future_op", json!({})), "tasks.future_op");
}
