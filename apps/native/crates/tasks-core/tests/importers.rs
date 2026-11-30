//! NT-50: each service's export file → a plan (`importers/readers.test.ts`, one case per TS case),
//! from the fixtures in e2e/tests/fixtures/importers (written from each service's documented format).

use std::collections::HashMap;

use jiff::civil::date;
use jiff::ZonedDateTime;
use moduo_contracts::vocab::{PriorityLevel, TaskStatusCategory as Cat};
use moduo_tasks_core::importers::csv::parse_csv;
use moduo_tasks_core::importers::dates::{jira_due, words_due, DueParts, WordsDue};
use moduo_tasks_core::importers::plan::{
    choose_plan, describe_notes, describe_skips, empty_plan, plan_task, plan_tasks, ImportPlan,
    NoteKind, PlanChoice, PlanComment, PlanPerson, PlanProject, PlanStatus, PlanTask, SkipReason,
    IMPORT_MAX_TASKS,
};
use moduo_tasks_core::importers::read::{read_import_text, size_problem};
use moduo_tasks_core::importers::sources::ImportSource;

fn fixture(name: &str) -> String {
    let path = format!(
        "{}/../../../../e2e/tests/fixtures/importers/{name}",
        env!("CARGO_MANIFEST_DIR")
    );
    std::fs::read_to_string(path).expect("fixture")
}

fn now() -> ZonedDateTime {
    date(2026, 10, 14)
        .at(10, 0, 0, 0)
        .in_tz("Europe/Warsaw")
        .unwrap()
}

fn read_in(name: &str, zone: &str) -> ImportPlan {
    read_import_text(name, &fixture(name), zone, Some(&now())).expect("a plan")
}

fn read(name: &str) -> ImportPlan {
    read_in(name, "Europe/Warsaw")
}

fn task<'a>(plan: &'a ImportPlan, title: &str) -> &'a PlanTask {
    plan_tasks(plan)
        .into_iter()
        .find(|t| t.title == title)
        .unwrap_or_else(|| panic!("no task {title}"))
}

fn person(name: Option<&str>, email: Option<&str>) -> Option<PlanPerson> {
    Some(PlanPerson {
        name: name.map(Into::into),
        email: email.map(Into::into),
    })
}

fn strs(v: &[&str]) -> Vec<String> {
    v.iter().map(|s| s.to_string()).collect()
}

// ── csv ──

#[test]
fn csv_reads_quotes_doubled_quotes_line_breaks_a_bom_and_repeated_headers() {
    let t = parse_csv("\u{feff}a,b,b\r\n\"x, y\",\"say \"\"hi\"\"\nthere\",z\n\n1,2\n");
    assert_eq!(t.header, strs(&["a", "b", "b"]));
    assert_eq!(
        t.rows,
        vec![
            strs(&["x, y", "say \"hi\"\nthere", "z"]),
            strs(&["1", "2", ""])
        ]
    );
}

// ── Todoist ──

#[test]
fn todoist_is_one_project_named_after_the_file_with_its_sections() {
    let plan = read("todoist-cs201.csv");
    assert_eq!(plan.source, ImportSource::Todoist);
    let names: Vec<_> = plan.projects.iter().map(|p| p.name.as_str()).collect();
    assert_eq!(names, ["todoist-cs201"]);
    assert_eq!(plan.projects[0].sections, strs(&["Week 1", "Week 2"]));
    assert_eq!(
        plan.projects[0].description,
        "Syllabus is on the course site"
    );
}

#[test]
fn todoist_takes_labels_out_of_the_title_priority_1_as_high_the_duration_as_the_estimate() {
    let plan = read("todoist-cs201.csv");
    let t = task(&plan, "Read chapter 1");
    assert_eq!(t.tags, strs(&["reading"]));
    assert_eq!(t.priority, Some(PriorityLevel::Medium));
    assert_eq!(t.estimate_minutes, Some(45));
    assert_eq!(t.due_on.as_deref(), Some("2026-10-20"));
    assert_eq!(t.section.as_deref(), Some("Week 1"));
    assert_eq!(
        t.comments,
        vec![PlanComment {
            author: Some("Sam Student".into()),
            on: None,
            text: "Focus on 1.3 — it's on the quiz".into()
        }]
    );
    assert_eq!(
        task(&plan, "Problem set 1").priority,
        Some(PriorityLevel::High)
    );
    assert_eq!(
        task(&plan, "Problem set 1").tags,
        strs(&["homework", "graded"])
    );
}

#[test]
fn todoist_keeps_a_repeat_moduo_can_follow_and_a_dated_time() {
    let plan = read("todoist-cs201.csv");
    let ps = task(&plan, "Problem set 1");
    assert!(ps.recurrence.as_ref().unwrap().rrule.contains("BYDAY=MO"));
    assert_eq!(ps.due_on.as_deref(), Some("2026-10-19"));
    let lab = task(&plan, "Lab report draft");
    assert_eq!(lab.due_on.as_deref(), Some("2026-10-27"));
    assert_eq!(lab.due_time.as_deref(), Some("17:00"));
    assert_eq!(
        lab.description,
        "Template in the shared drive.\nUse the \"results\" table."
    );
    assert_eq!(lab.assignee, person(Some("Alex Kim"), None));
}

#[test]
fn todoist_keeps_a_repeat_it_cant_follow_as_text_and_says_so() {
    let plan = read("todoist-cs201.csv");
    let oh = task(&plan, "Office hours");
    assert!(oh.recurrence.is_none());
    assert!(oh.due_on.is_none());
    assert_eq!(oh.description, "Repeats in Todoist: every 3rd workday");
    assert_eq!(plan.notes.get(&NoteKind::RepeatAsText), Some(&1));
}

#[test]
fn todoist_uses_a_deadline_as_the_due_date_when_theres_no_date() {
    let plan = read("todoist-cs201.csv");
    assert_eq!(
        task(&plan, "Midterm prep").due_on.as_deref(),
        Some("2026-11-03")
    );
}

#[test]
fn todoist_flattens_deeper_subtasks_and_keeps_keys_stable_across_reads() {
    let plan = read("todoist-cs201.csv");
    let parent = task(&plan, "Problem set 1");
    assert_eq!(
        task(&plan, "Question 1").parent_key.as_ref(),
        Some(&parent.key)
    );
    assert_eq!(
        task(&plan, "Question 2 (part b)").parent_key.as_ref(),
        Some(&parent.key)
    );
    assert_eq!(plan.notes.get(&NoteKind::Flattened), Some(&1));
    let again = read("todoist-cs201.csv");
    let keys = |p: &ImportPlan| {
        plan_tasks(p)
            .iter()
            .map(|t| t.key.clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(keys(&again), keys(&plan));
    let unique: std::collections::HashSet<_> = keys(&plan).into_iter().collect();
    assert_eq!(unique.len(), plan_tasks(&plan).len());
}

// ── Trello ──

#[test]
fn trello_numbers_members_the_board_doesnt_name_one_person_each() {
    let board = serde_json::json!({
        "name": "Side board",
        "lists": [{ "id": "l1", "name": "To Do", "pos": 1 }],
        "members": [{ "id": "m-known", "fullName": "Dana Park" }],
        "cards": [
            { "id": "c1", "name": "First", "idList": "l1", "idMembers": ["m-gone-a"], "pos": 1 },
            { "id": "c2", "name": "Second", "idList": "l1", "idMembers": ["m-gone-b"], "pos": 2 },
            { "id": "c3", "name": "Third", "idList": "l1", "idMembers": ["m-gone-a"], "pos": 3 },
            { "id": "c4", "name": "Fourth", "idList": "l1", "idMembers": ["m-known"], "pos": 4 },
        ],
    });
    let plan = read_import_text(
        "side.json",
        &board.to_string(),
        "Europe/Warsaw",
        Some(&now()),
    )
    .unwrap();
    let who = |title: &str| task(&plan, title).assignee.clone().and_then(|a| a.name);
    let names: Vec<_> = ["First", "Second", "Third", "Fourth"]
        .iter()
        .map(|t| who(t).unwrap_or_default())
        .collect();
    assert_eq!(
        names,
        strs(&[
            "Trello member 1",
            "Trello member 2",
            "Trello member 1",
            "Dana Park"
        ])
    );
}

#[test]
fn trello_makes_open_lists_statuses_with_a_guessed_category() {
    let plan = read("trello-launch.json");
    let project = &plan.projects[0];
    assert_eq!(project.name, "Website launch");
    let st = |name: &str, category| PlanStatus {
        name: name.into(),
        category,
    };
    assert_eq!(
        project.statuses,
        vec![
            st("Ideas", Cat::Backlog),
            st("To Do", Cat::Todo),
            st("Doing", Cat::InProgress),
            st("Waiting on client", Cat::InProgress),
            st("Done", Cat::Done),
        ]
    );
}

#[test]
fn trello_leaves_archived_cards_and_archived_lists_cards_behind() {
    let plan = read("trello-launch.json");
    assert_eq!(plan.skipped.get(&SkipReason::Archived), Some(&2));
    assert!(!plan_tasks(&plan)
        .iter()
        .any(|t| t.title == "Old banner" || t.title == "Retro notes"));
}

#[test]
fn trello_maps_a_card_short_link_key_labels_due_in_the_zone_comments_oldest_first() {
    let plan = read_in("trello-launch.json", "Europe/Warsaw");
    let hero = task(&plan, "Homepage hero copy");
    assert_eq!(hero.key, "Qw3rTy12");
    assert_eq!(hero.status.as_deref(), Some("To Do"));
    assert_eq!(hero.tags, strs(&["Design", "Urgent"]));
    assert_eq!(hero.due_on.as_deref(), Some("2026-10-20"));
    assert_eq!(hero.due_time.as_deref(), Some("17:00"));
    let texts: Vec<_> = hero.comments.iter().map(|c| c.text.as_str()).collect();
    assert_eq!(
        texts,
        [
            "Option two reads better out loud.",
            "Agreed — going with two."
        ]
    );
    assert_eq!(hero.assignee, person(Some("Dana Park"), None));
    assert_eq!(task(&plan, "Pick the photo set").tags, strs(&["yellow"]));
    // 22:00 UTC is the next day in Warsaw.
    assert_eq!(
        task(&plan, "Legal review of the terms").due_on.as_deref(),
        Some("2026-10-24")
    );
    assert_eq!(plan.notes.get(&NoteKind::StartDropped), Some(&1));
    assert_eq!(plan.notes.get(&NoteKind::AttachmentsDropped), Some(&2));
}

#[test]
fn trello_turns_checklist_items_into_subtasks() {
    let plan = read("trello-launch.json");
    let item = task(&plan, "Draft three headlines");
    assert_eq!(item.parent_key.as_deref(), Some("Qw3rTy12"));
    assert_eq!(item.category, Cat::Done);
    assert_eq!(task(&plan, "Run them past Riley").category, Cat::Todo);
}

#[test]
fn trello_applies_the_categories_the_preview_confirms() {
    let plan = read("trello-launch.json");
    let mut confirmed = HashMap::new();
    confirmed.insert(
        "Website launch".to_string(),
        HashMap::from([("Waiting on client".to_string(), Cat::Todo)]),
    );
    let chosen = choose_plan(
        &plan,
        &PlanChoice {
            include_finished: true,
            categories: confirmed,
        },
    );
    let waiting = chosen.projects[0]
        .statuses
        .iter()
        .find(|s| s.name == "Waiting on client")
        .unwrap();
    assert_eq!(waiting.category, Cat::Todo);
    assert_eq!(
        task(&chosen, "Legal review of the terms").category,
        Cat::Todo
    );
}

// ── Linear ──

#[test]
fn linear_keeps_issue_ids_as_keys_projects_by_linear_project_or_team_milestones_as_sections() {
    let plan = read("linear-eng.csv");
    let names: Vec<_> = plan.projects.iter().map(|p| p.name.as_str()).collect();
    assert_eq!(names, ["Billing revamp", "Engineering"]);
    assert_eq!(plan.projects[0].sections, strs(&["Beta"]));
    assert_eq!(
        task(&plan, "Invoice PDF is cut off on Safari").key,
        "ENG-123"
    );
}

#[test]
fn linear_states_by_their_own_columns_in_review_in_progress_canceled_wont_do() {
    let plan = read("linear-eng.csv");
    assert!(plan.projects[0].statuses.contains(&PlanStatus {
        name: "In Review".into(),
        category: Cat::InProgress
    }));
    assert_eq!(
        task(&plan, "Invoice PDF is cut off on Safari").category,
        Cat::Done
    );
    assert_eq!(task(&plan, "Old coupon flow").category, Cat::WontDo);
    assert_eq!(task(&plan, "Retry failed webhooks").category, Cat::Backlog);
}

#[test]
fn linear_maps_priority_urgent_keeps_a_tag_labels_emails_and_parents() {
    let plan = read("linear-eng.csv");
    let bug = task(&plan, "Invoice PDF is cut off on Safari");
    assert_eq!(bug.priority, Some(PriorityLevel::High));
    assert_eq!(bug.tags, strs(&["Bug", "urgent"]));
    assert_eq!(bug.assignee, person(None, Some("maya@example.com")));
    assert_eq!(
        task(&plan, "Billing page v2").tags,
        strs(&["Frontend", "Billing"])
    );
    assert_eq!(
        task(&plan, "Plans table").parent_key.as_deref(),
        Some("ENG-120")
    );
    assert_eq!(
        task(&plan, "Plans table: empty state")
            .parent_key
            .as_deref(),
        Some("ENG-120")
    );
    assert_eq!(plan.notes.get(&NoteKind::EstimateDropped), Some(&4));
}

// ── Jira ──

#[test]
fn jira_makes_an_epic_a_section_and_its_stories_the_sections_tasks() {
    let plan = read("jira-web.csv");
    let web = &plan.projects[0];
    assert_eq!(web.name, "Website");
    assert_eq!(web.sections, strs(&["Checkout redesign"]));
    assert!(!plan_tasks(&plan)
        .iter()
        .any(|t| t.title == "Checkout redesign"));
    let story = task(&plan, "Address form validation");
    assert_eq!(story.section.as_deref(), Some("Checkout redesign"));
    assert!(story.parent_key.is_none());
    assert_eq!(plan.notes.get(&NoteKind::EpicAsSection), Some(&1));
}

#[test]
fn jira_maps_a_story_key_status_category_due_wall_clock_estimate_labels_email() {
    let plan = read("jira-web.csv");
    let story = task(&plan, "Address form validation");
    assert_eq!(story.key, "WEB-42");
    assert_eq!(story.status.as_deref(), Some("Selected for Development"));
    assert_eq!(story.category, Cat::Todo);
    assert_eq!(story.due_on.as_deref(), Some("2026-10-24"));
    assert_eq!(story.due_time.as_deref(), Some("17:00"));
    assert_eq!(story.estimate_minutes, Some(240));
    assert_eq!(story.tags, strs(&["checkout", "forms"]));
    assert_eq!(story.assignee, person(None, Some("riley@example.com")));
    assert_eq!(plan.notes.get(&NoteKind::EstimateDropped), Some(&2));
    assert_eq!(plan.notes.get(&NoteKind::AttachmentsDropped), Some(&1));
}

#[test]
fn jira_keeps_sub_tasks_under_their_story_wont_do_as_wont_do_highest_as_high_and_tag() {
    let plan = read("jira-web.csv");
    let sub = task(&plan, "Postcode lookup returns 500");
    assert_eq!(sub.parent_key.as_deref(), Some("WEB-42"));
    assert_eq!(sub.category, Cat::Done);
    assert_eq!(sub.tags, strs(&["bug", "highest"]));
    assert_eq!(
        task(&plan, "Remove the legacy coupon field").category,
        Cat::WontDo
    );
    assert_eq!(task(&plan, "Accessibility pass").category, Cat::Backlog);
}

#[test]
fn jira_reads_comments_without_account_ids() {
    let plan = read("jira-web.csv");
    let all: Vec<_> = plan_tasks(&plan)
        .iter()
        .flat_map(|t| t.comments.clone())
        .collect();
    assert_eq!(all, vec![]);
}

#[test]
fn jira_reads_jiras_dates() {
    let due = |d: &str, t: Option<&str>| {
        Some(DueParts {
            due_on: d.into(),
            due_time: t.map(Into::into),
        })
    };
    assert_eq!(jira_due("31/Oct/26 12:00 AM"), due("2026-10-31", None));
    assert_eq!(
        jira_due("06/Oct/26 12:15 PM"),
        due("2026-10-06", Some("12:15"))
    );
    assert_eq!(
        jira_due("2026-10-24 17:00"),
        due("2026-10-24", Some("17:00"))
    );
    assert_eq!(jira_due("32/Oct/26"), None);
}

// ── Asana ──

#[test]
fn asana_maps_sections_subtasks_by_parent_name_done_emails_and_dates() {
    let plan = read("asana-marketing.csv");
    let p = &plan.projects[0];
    assert_eq!(p.name, "Q4 Marketing");
    assert_eq!(p.sections, strs(&["Planning", "In progress"]));
    let launch = task(&plan, "Launch email");
    assert_eq!(launch.key, "1208123400000001");
    assert_eq!(launch.tags, strs(&["email", "launch"]));
    assert_eq!(
        launch.assignee,
        person(Some("Maya Chen"), Some("maya@example.com"))
    );
    assert_eq!(launch.priority, Some(PriorityLevel::High));
    assert_eq!(
        task(&plan, "Write the copy").parent_key.as_deref(),
        Some("1208123400000001")
    );
    assert_eq!(
        task(&plan, "Write the copy").section.as_deref(),
        Some("Planning")
    );
    assert_eq!(task(&plan, "Book the photographer").category, Cat::Done);
    assert_eq!(
        task(&plan, "Webinar landing page").due_on.as_deref(),
        Some("2026-10-30")
    );
    assert_eq!(plan.skipped.get(&SkipReason::Untitled), Some(&1));
    assert_eq!(plan.notes.get(&NoteKind::StartDropped), Some(&1));
}

// ── the choice before importing ──

#[test]
fn the_choice_leaves_finished_tasks_out_unless_asked_with_their_subtasks() {
    let plan = read("trello-launch.json");
    let open = choose_plan(&plan, &PlanChoice::default());
    assert!(!plan_tasks(&open).iter().any(|t| t.category == Cat::Done));
    assert_eq!(open.skipped.get(&SkipReason::Finished), Some(&2));
    assert!(!open.projects[0].statuses.iter().any(|s| s.name == "Done"));
}

#[test]
fn the_choice_keeps_the_first_tasks_up_to_the_limit_and_says_how_many_were_left() {
    let mut plan = empty_plan(ImportSource::Asana, "big");
    plan.projects.push(PlanProject {
        name: "Big".into(),
        tasks: (0..IMPORT_MAX_TASKS + 5)
            .map(|i| plan_task(PlanTask::new(&format!("k{i}"), &format!("Task {i}"))))
            .collect(),
        ..PlanProject::default()
    });
    let chosen = choose_plan(
        &plan,
        &PlanChoice {
            include_finished: true,
            ..PlanChoice::default()
        },
    );
    assert_eq!(plan_tasks(&chosen).len(), IMPORT_MAX_TASKS);
    assert_eq!(
        describe_skips(&chosen.skipped),
        strs(&["5 over the 2,000-task limit"])
    );
}

#[test]
fn the_choice_says_what_changed_in_plain_words() {
    let notes = [(NoteKind::RepeatAsText, 2), (NoteKind::StartDropped, 1)]
        .into_iter()
        .collect();
    assert_eq!(
        describe_notes(&notes),
        strs(&[
            "2 repeats Moduo can't follow, kept as text in the description",
            "1 start date left out (tasks have a due date only)",
        ])
    );
}

// ── files we can't read ──

#[test]
fn files_we_cant_read_name_the_limit_and_what_we_read() {
    assert_eq!(
        size_problem(12 * 1024 * 1024).as_deref(),
        Some("This file is 12.0 MB. Moduo reads export files up to 10 MB: export one project or board at a time.")
    );
    assert!(read_import_text("x.csv", "Name,Amount\nCoffee,3\n", "UTC", None).is_err());
    assert_eq!(
        read_import_text("x.json", "{\"pages\": []}", "UTC", None).unwrap_err(),
        "This JSON isn't a Trello board export. Moduo reads Trello's board JSON."
    );
}

#[test]
fn files_we_cant_read_read_a_repeat_with_an_end_it_cant_keep_as_text() {
    assert_eq!(
        words_due("every tuesday until Dec 15", &now()),
        WordsDue::Text { repeat: true }
    );
    assert_eq!(words_due("", &now()), WordsDue::None);
}

// ── dates and names a reader can't take as they are ──

#[test]
fn keeps_an_unreadable_due_date_as_text_and_says_so() {
    let csv = [
        "Summary,Issue key,Issue id,Issue Type,Status,Project name,Due Date,Description",
        "Ship it,WEB-9,1009,Task,To Do,Website,24.10.2026,The launch.",
    ]
    .join("\n");
    let plan = read_import_text("jira.csv", &csv, "UTC", Some(&now())).unwrap();
    let t = plan_tasks(&plan)[0];
    assert!(t.due_on.is_none());
    assert_eq!(t.description, "The launch.\n\nDue in Jira: 24.10.2026");
    assert_eq!(plan.notes.get(&NoteKind::DateAsText), Some(&1));
}

#[test]
fn gives_a_re_downloaded_todoist_file_the_same_project_and_keys() {
    let again = read_import_text(
        "todoist-cs201 (1).csv",
        &fixture("todoist-cs201.csv"),
        "Europe/Warsaw",
        Some(&now()),
    )
    .unwrap();
    let first = read("todoist-cs201.csv");
    assert_eq!(again.projects[0].name, "todoist-cs201");
    let keys = |p: &ImportPlan| {
        plan_tasks(p)
            .iter()
            .map(|t| t.key.clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(keys(&again), keys(&first));
}
