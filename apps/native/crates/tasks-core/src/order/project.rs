//! Each person's own project order (`project-order.ts`, MOD-38), and the end key for a project
//! moved into an area (`sidebar.ts` `projectEndPosition`).
//!
//! The trap: a sidebar drop shows at once, and a drop into another area also moves the project for
//! everyone; when that move is refused the order from before comes back, unless a newer drop
//! replaced it meanwhile. TypeScript awaits the move inside one call; here it is two steps
//! (`begin_project_drop`, `settle_project_drop`) so the caller can await it its own way.

use std::collections::HashMap;

use moduo_contracts::model::Bucket;

use crate::order::positions::end_position;

/// Workspace id → this person's project order (`tasksSidebar.projectOrder`).
pub type ProjectOrders = HashMap<String, Vec<String>>;

/// A drop, as `projectOrderDrop` answers it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProjectDrop {
    pub order: Vec<String>,
    pub area_id: Option<String>,
    pub area_changed: bool,
}

/// A drop whose area move is still out.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PendingProjectDrop {
    pub workspace_id: String,
    /// The area to move the project to.
    pub area_id: Option<String>,
    order: Vec<String>,
    before: Option<Vec<String>>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ProjectDropStep {
    /// Written, nothing to move: the drop stood.
    Stood,
    /// Written; send the area move, then `settle_project_drop` with its answer.
    Pending(PendingProjectDrop),
}

fn write_order(orders: &mut ProjectOrders, workspace_id: &str, ids: Option<&[String]>) {
    match ids {
        Some(ids) if !ids.is_empty() => {
            orders.insert(workspace_id.to_string(), ids.to_vec());
        }
        _ => {
            orders.remove(workspace_id);
        }
    }
}

/// Writes the drop's order at once.
pub fn begin_project_drop(
    orders: &mut ProjectOrders,
    workspace_id: &str,
    drop: &ProjectDrop,
) -> ProjectDropStep {
    let before = orders.get(workspace_id).cloned();
    write_order(orders, workspace_id, Some(&drop.order));
    if !drop.area_changed {
        return ProjectDropStep::Stood;
    }
    ProjectDropStep::Pending(PendingProjectDrop {
        workspace_id: workspace_id.to_string(),
        area_id: drop.area_id.clone(),
        order: drop.order.clone(),
        before,
    })
}

/// The move's answer (a failure counts as refused): a refused move puts the order from before
/// back while the drop's own order is still the one written. Answers whether the drop stood.
pub fn settle_project_drop(
    orders: &mut ProjectOrders,
    pending: PendingProjectDrop,
    moved: bool,
) -> bool {
    if moved {
        return true;
    }
    if orders.get(&pending.workspace_id) == Some(&pending.order) {
        write_order(orders, &pending.workspace_id, pending.before.as_deref());
    }
    false
}

/// A key after every project the reader holds (`projectEndPosition`).
pub fn project_end_position(projects: &[Bucket]) -> String {
    end_position(
        projects
            .iter()
            .filter(|p| !p.is_system && p.deleted_at.is_none())
            .map(|p| p.position.as_str()),
    )
}
