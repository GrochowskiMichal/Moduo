//! NV-20 round 2 contract: All orders its projects area by area, as the sidebar does, and a
//! project's header names its area and an On hold or Done state (`allProjectOrder` and
//! `allGroupSub`, `my-tasks.ts` / `use-plan-scope.tsx`).

use moduo_contracts::model::{Area, Bucket};
use moduo_contracts::vocab::ProjectState;
use moduo_tasks_core::place::{all_group_sub, all_project_order};

fn bucket(id: &str, area: Option<&str>, status: Option<ProjectState>) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: id.into(),
        is_system: false,
        group: None,
        position: "a".into(),
        status,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: Some(area.map(str::to_string)),
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn area(id: &str, name: &str, position: f64) -> Area {
    Area {
        id: id.into(),
        workspace_id: "w".into(),
        name: name.into(),
        color: None,
        position,
        shared: false,
        created_by: None,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

#[test]
fn all_orders_projects_area_by_area_then_the_loose_ones() {
    let buckets = [
        bucket("loose", None, None),
        bucket("finance", Some("ops"), None),
        bucket("website", Some("product"), None),
        bucket("gone", Some("deleted-area"), None),
        bucket("mobile", Some("product"), None),
    ];
    let areas = ["product".to_string(), "ops".to_string()];
    assert_eq!(
        all_project_order(&buckets, &areas),
        ["website", "mobile", "finance", "loose", "gone"],
        "areas in their order, each keeping the sidebar's project order; no known area last"
    );
}

#[test]
fn a_project_header_names_its_area_and_state() {
    let areas = [
        area("product", "Product", 1.0),
        area("ops", "Operations", 2.0),
    ];
    assert_eq!(
        all_group_sub(&bucket("w", Some("product"), None), &areas).as_deref(),
        Some("· Product")
    );
    assert_eq!(
        all_group_sub(
            &bucket("h", Some("ops"), Some(ProjectState::OnHold)),
            &areas
        )
        .as_deref(),
        Some("· Operations · On hold")
    );
    assert_eq!(
        all_group_sub(&bucket("d", None, Some(ProjectState::Done)), &areas).as_deref(),
        Some("· Done")
    );
    assert_eq!(all_group_sub(&bucket("l", None, None), &areas), None);
    assert_eq!(
        all_group_sub(&bucket("a", None, Some(ProjectState::Active)), &areas),
        None
    );
}
