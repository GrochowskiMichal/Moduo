//! A column header's "+" (`list-group-add.ts` `groupAddState`, TV-U10 / U10-6): it adds at the top of the
//! group with the group's value filled in, or says why there's no "+" here.

use moduo_contracts::model::ProjectStatus;
use moduo_contracts::vocab::{PriorityLevel, TaskStatusCategory};

use crate::display::is_project_scope;
use crate::helpers::GroupBy;
use crate::statuses::{first_status_of, status_group_of};

use super::NONE;

/// The group's values the capture opens with.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct AddSeed {
    pub status: Option<TaskStatusCategory>,
    /// One project's own status: it rides with `status` and applies only while the task files into
    /// that project.
    pub status_id: Option<String>,
    pub status_name: Option<String>,
    /// Some(None): Unassigned.
    pub assignee_id: Option<Option<String>>,
    /// Some(None): Unset.
    pub priority: Option<Option<PriorityLevel>>,
    /// Some(None): No team.
    pub team_id: Option<Option<String>>,
}

/// What a header's "+" does (`GroupAddState`).
#[derive(Clone, Debug, PartialEq)]
pub enum BoardAdd {
    /// No "+" on this header.
    None,
    /// Shown but off, with the reason as its tooltip.
    Disabled { reason: String },
    /// Opens the capture. `project_id` None: the view's own project or your Inbox;
    /// `section_id` None: no section.
    Add {
        project_id: Option<String>,
        section_id: Option<String>,
        seed: AddSeed,
    },
}

/// The "+" of one group: read-only views and ungrouped lists have none; All shows no Inbox, so
/// its groups other than projects say "Pick a project first"; Done and Won't do add nothing (a
/// new task isn't finished); My tasks and the Inbox add to your Inbox, a project to itself.
/// The Board has no Date grouping, so Date groups (and Upcoming) add nothing here.
pub fn group_add_state(
    scope: &str,
    group_by: GroupBy,
    key: &str,
    can_edit: bool,
    inbox_id: Option<&str>,
    statuses: &[ProjectStatus],
) -> BoardAdd {
    if !can_edit || matches!(group_by, GroupBy::None | GroupBy::Date) {
        return BoardAdd::None;
    }
    if matches!(scope, "today" | "wontdo" | "upcoming") {
        return BoardAdd::None;
    }
    let project = (is_project_scope(scope) && Some(scope) != inbox_id).then(|| scope.to_string());
    let add =
        |project_id: Option<String>, section_id: Option<String>, seed: AddSeed| BoardAdd::Add {
            project_id,
            section_id,
            seed,
        };
    if group_by == GroupBy::Bucket {
        let p = (Some(key) != inbox_id).then(|| key.to_string());
        return add(p, None, AddSeed::default());
    }
    if scope == "all" {
        return BoardAdd::Disabled {
            reason: "Pick a project first".into(),
        };
    }
    let opt = |k: &str| (k != NONE).then(|| k.to_string());
    match group_by {
        GroupBy::Section => add(project, opt(key), AddSeed::default()),
        GroupBy::Status => {
            let Some(group) = status_group_of(key, statuses) else {
                return BoardAdd::None;
            };
            if matches!(
                group.category,
                TaskStatusCategory::Done | TaskStatusCategory::WontDo
            ) {
                return BoardAdd::None;
            }
            let own = group.status.filter(|s| {
                first_status_of(statuses, group.category).map(|f| f.id) != Some(s.id.clone())
            });
            let seed = AddSeed {
                status: Some(group.category),
                status_id: own.as_ref().map(|s| s.id.clone()),
                status_name: own.map(|s| s.name),
                ..AddSeed::default()
            };
            add(project, None, seed)
        }
        GroupBy::Priority => add(
            project,
            None,
            AddSeed {
                priority: Some(super::priority_of(key)),
                ..AddSeed::default()
            },
        ),
        GroupBy::Assignee => add(
            project,
            None,
            AddSeed {
                assignee_id: Some(opt(key)),
                ..AddSeed::default()
            },
        ),
        GroupBy::Team => add(
            project,
            None,
            AddSeed {
                team_id: Some(opt(key)),
                ..AddSeed::default()
            },
        ),
        _ => BoardAdd::None,
    }
}
