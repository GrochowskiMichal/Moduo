//! NT-37 contract (AC15 its part): in the Inbox, 1 files the cursor's task into a project, 2
//! declines it (someone else's goes back with a note), 3 marks it a duplicate of another task, and
//! H snoozes it; each reports one triage (the owner's command offers the Undo), and the cursor moves
//! on to the next item. React: `inbox-view.tsx`, `inbox-triage.ts`.
//!
//! The trap: the keys work only in the Inbox.

use crate::list_support;

use jiff::civil::date;
use jiff::tz::TimeZone;
use list_support::*;
use moduo_contracts::model::Task;
use moduo_tasks_core::inbox::InboxSnooze;
use moduo_tasks_ui::intent::InboxIntent;
use moduo_tasks_ui::keys::TaskKey;
use moduo_tasks_ui::list::TriageMenu;
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{Reply, TasksIntent, TasksUi};
use moduo_ui::rune::TextEdit;

fn inbox_task(id: &str, creator: &str) -> Task {
    Task {
        creator_id: creator.into(),
        assignee_id: Some("u1".into()),
        ..named(id, &format!("Task {id}"), "inbox-b")
    }
}

fn mount() -> TasksUi {
    let mut t = ui(
        vec![
            inbox_task("t0", "u1"),
            inbox_task("t1", "mike"),
            inbox_task("t2", "u1"),
            inbox_task("t3", "u1"),
        ],
        "inbox",
    );
    t.set_clock(Clock {
        now: date(2026, 10, 14)
            .at(10, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    });
    t.take_intents();
    t
}

fn triages(t: &mut TasksUi) -> Vec<InboxIntent> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Inbox(i) => Some(i),
            _ => None,
        })
        .collect()
}

fn menu_pick(t: &mut TasksUi, id: &str) {
    let c = t
        .list
        .triage_choices(&t.ctx)
        .expect("a triage menu is open");
    run_choice(t, &c, id);
}

#[test]
fn file_decline_duplicate_and_snooze_each_act_and_offer_undo() {
    let mut t = mount();
    assert_eq!(rows(&t), ["t0", "t1", "t2", "t3"]);
    // 1: file into a project.
    cursor(&mut t, "t0");
    assert!(t.key(TaskKey::TriageAccept));
    assert_eq!(t.list.open_triage_menu(), Some((TriageMenu::File, "t0")));
    let files = t.list.triage_choices(&t.ctx).unwrap();
    assert_eq!(
        files.labels(),
        ["Acme rebrand", "Ops"],
        "projects, never the Inbox"
    );
    menu_pick(&mut t, "inbox-file-b2");
    assert_eq!(
        triages(&mut t),
        [InboxIntent::Accept {
            id: "t0".into(),
            project_id: "b2".into()
        }]
    );
    assert_eq!(t.list.open_triage_menu(), None, "the menu closes");

    // 2 on someone else's: a note, and back it goes.
    cursor(&mut t, "t1");
    t.key(TaskKey::TriageDecline);
    assert_eq!(t.take_focus().as_deref(), Some("list/decline-note"));
    t.list.decline_note.as_mut().expect("the note opens").1 = TextEdit::new("not mine ");
    t.act(|t| t.list.decline_commit(&mut t.out));
    assert_eq!(
        triages(&mut t),
        [InboxIntent::Decline {
            id: "t1".into(),
            note: "not mine".into(),
            hand_back: true
        }]
    );

    // 2 on your own: Won't do at once.
    cursor(&mut t, "t2");
    t.key(TaskKey::TriageDecline);
    assert!(t.list.decline_note.is_none());
    assert_eq!(
        triages(&mut t),
        [InboxIntent::Decline {
            id: "t2".into(),
            note: String::new(),
            hand_back: false
        }]
    );

    // 3: a duplicate of another task.
    cursor(&mut t, "t3");
    t.key(TaskKey::TriageDuplicate);
    menu_pick(&mut t, "inbox-dup-t0");
    assert_eq!(
        triages(&mut t),
        [InboxIntent::Duplicate {
            id: "t3".into(),
            original_id: "t0".into()
        }]
    );

    // H: snooze until tomorrow.
    cursor(&mut t, "t2");
    t.key(TaskKey::TriageSnooze);
    menu_pick(&mut t, "inbox-snooze-tomorrow");
    assert_eq!(
        triages(&mut t),
        [InboxIntent::Snooze {
            id: "t2".into(),
            until: "2026-10-15".into()
        }]
    );
}

#[test]
fn the_cursor_moves_to_the_next_item() {
    let mut t = mount();
    cursor(&mut t, "t2");
    t.key(TaskKey::TriageDecline);
    assert_eq!(t.cursor(), Some("t3"), "the next item takes the cursor");
    // The last one hands the cursor back up.
    t.key(TaskKey::TriageDecline);
    assert_eq!(t.cursor(), Some("t2"));
}

#[test]
fn the_keys_work_only_in_the_inbox() {
    let mut t = ui(vec![task(1)], "b1");
    cursor(&mut t, "t1");
    t.key(TaskKey::TriageAccept);
    t.key(TaskKey::TriageDecline);
    assert_eq!(t.list.open_triage_menu(), None);
    assert!(triages(&mut t).is_empty());
}

#[test]
fn a_snoozed_task_leaves_the_inbox_until_its_day() {
    let mut t = mount();
    t.reply(Reply::Snoozed(vec![(
        "t1".into(),
        InboxSnooze {
            until: "2026-10-16".into(),
            stamp: None,
        },
    )]));
    assert_eq!(rows(&t), ["t0", "t2", "t3"]);
    t.set_clock(Clock {
        now: date(2026, 10, 16)
            .at(9, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    });
    assert_eq!(rows(&t), ["t0", "t1", "t2", "t3"], "back on its day");
}
