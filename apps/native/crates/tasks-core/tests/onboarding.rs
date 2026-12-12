//! Tasks' first visit and the role's defaults, ported from `onboarding.test.ts` (ROLE_DEFAULTS,
//! defaultRowsFor, firstViewFor) and `first-visit.test.ts` ("the rules": firstVisitDecision).

use moduo_contracts::vocab::TasksRole;
use moduo_tasks_core::display::RowPreset;
use moduo_tasks_core::onboarding::*;

fn pick(selection: &str, board: bool) -> FirstViewPick {
    FirstViewPick {
        selection: selection.into(),
        board,
    }
}

#[test]
fn opens_each_role_where_the_replan_says() {
    let opens: Vec<_> = TasksRole::ALL
        .iter()
        .map(|&r| (r, role_defaults(r).first_view))
        .collect();
    assert_eq!(
        opens,
        vec![
            (TasksRole::ClientWork, FirstView::Scope("all")),
            (TasksRole::Founder, FirstView::Scope("inbox")),
            (TasksRole::Developer, FirstView::Scope("inbox")),
            (TasksRole::Creator, FirstView::ProjectBoard),
            (TasksRole::Student, FirstView::Scope("upcoming")),
            (TasksRole::Personal, FirstView::Scope("inbox")),
        ]
    );
}

#[test]
fn starts_developers_on_detailed_rows_everyone_else_on_standard() {
    for &role in TasksRole::ALL {
        let want = if role == TasksRole::Developer {
            RowPreset::Detailed
        } else {
            RowPreset::Standard
        };
        assert_eq!(default_rows_for(Some(role)), want, "{role:?}");
    }
    assert_eq!(default_rows_for(None), RowPreset::Standard);
}

#[test]
fn offers_a_starter_only_where_the_replan_names_one() {
    let starters: Vec<_> = TasksRole::ALL
        .iter()
        .map(|&r| role_defaults(r).starter)
        .collect();
    assert_eq!(
        starters,
        vec![
            Some("client_onboarding"),
            Some("monthly_close"),
            None,
            Some("episode"),
            None,
            None,
        ]
    );
}

#[test]
fn first_view_is_a_sidebar_place_or_the_first_project_as_its_board() {
    let ids = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    assert_eq!(
        first_view_for(Some(TasksRole::Student), &ids(&["p1"])),
        pick("upcoming", false)
    );
    assert_eq!(
        first_view_for(Some(TasksRole::Creator), &ids(&["p1", "p2"])),
        pick("p1", true)
    );
    assert_eq!(
        first_view_for(Some(TasksRole::Creator), &ids(&["p9"])),
        pick("p9", true)
    );
    // A project's Board with no project is All; no role is the Inbox.
    assert_eq!(
        first_view_for(Some(TasksRole::Creator), &[]),
        pick("all", false)
    );
    assert_eq!(first_view_for(None, &ids(&["p1"])), pick("inbox", false));
}

#[test]
fn decides_only_with_the_facts_in() {
    let ready = FirstVisitGate {
        prefs_ready: true,
        module_ready: true,
        seen: false,
        experienced: false,
    };
    assert_eq!(first_visit_decision(ready), FirstVisitDecision::Show);
    assert_eq!(
        first_visit_decision(FirstVisitGate {
            prefs_ready: false,
            ..ready
        }),
        FirstVisitDecision::Wait
    );
    assert_eq!(
        first_visit_decision(FirstVisitGate {
            module_ready: false,
            ..ready
        }),
        FirstVisitDecision::Wait
    );
    // Never again once seen, even before the module's facts are in.
    assert_eq!(
        first_visit_decision(FirstVisitGate {
            seen: true,
            module_ready: false,
            ..ready
        }),
        FirstVisitDecision::None
    );
    assert_eq!(
        first_visit_decision(FirstVisitGate {
            experienced: true,
            ..ready
        }),
        FirstVisitDecision::Skip
    );
    assert!(marks_seen(FirstVisitDecision::Show) && marks_seen(FirstVisitDecision::Skip));
    assert!(!marks_seen(FirstVisitDecision::None) && !marks_seen(FirstVisitDecision::Wait));
}
