//! What a Status (or Completed) filter brings back: Won't do, Done and Backlog tasks sit out of
//! scopes until a filter asks for them (tasks-v2 §6, TV-D9), and the Board's groups.

use moduo_contracts::vocab::TaskStatusCategory;

use super::{FilterCondition, FilterOperator, TaskFilterDimension, NONE_VALUE};
use crate::statuses::{category_key, StatusKey};

/// Looks up the category of one project's status id (None: not loaded / unknown).
pub type CategoryOf<'a> = Option<&'a dyn Fn(&str) -> Option<TaskStatusCategory>>;

fn status_value_key(value: &str, category_of: CategoryOf<'_>) -> Option<StatusKey> {
    StatusKey::parse(value).or_else(|| category_of.and_then(|f| f(value)).map(category_key))
}

fn asks_for_status(
    conditions: &[FilterCondition],
    key: StatusKey,
    category_of: CategoryOf<'_>,
) -> bool {
    conditions.iter().any(|c| {
        c.dimension == TaskFilterDimension::Status
            && c.operator != FilterOperator::IsNot
            && c.values
                .iter()
                .any(|v| status_value_key(v, category_of) == Some(key))
    })
}

/// Archived ("won't do") tasks join a scope only when a Status filter asks for them.
pub fn shows_archived(conditions: &[FilterCondition], category_of: CategoryOf<'_>) -> bool {
    asks_for_status(conditions, StatusKey::Archived, category_of)
}

/// A Status filter asking for Done, or a Completed filter asking for a finished day, shows done
/// tasks whatever Display → Completed says.
pub fn shows_done(conditions: &[FilterCondition], category_of: CategoryOf<'_>) -> bool {
    asks_for_status(conditions, StatusKey::Done, category_of)
        || conditions.iter().any(|c| {
            c.dimension == TaskFilterDimension::Completed
                && c.operator != FilterOperator::IsNot
                && c.values.iter().any(|v| v != NONE_VALUE)
        })
}

/// Backlog tasks join My tasks when a Status filter asks for them (TV-D9).
pub fn shows_backlog(conditions: &[FilterCondition], category_of: CategoryOf<'_>) -> bool {
    asks_for_status(conditions, StatusKey::Backlog, category_of)
}

/// What a Status filter lets through, per status key or per one project's status.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum StatusFilter {
    /// "is not": every open or done status it doesn't name (Won't do never joins).
    Except(Vec<String>),
    /// "is" / "is any of": the keys its values stand for, and its exact values.
    Only {
        keys: Vec<StatusKey>,
        values: Vec<String>,
    },
}

impl StatusFilter {
    /// Whether a group passes: a whole key (`status_id` None) or one project's status.
    pub fn has(&self, key: StatusKey, status_id: Option<&str>) -> bool {
        let named = |values: &[String], s: &str| values.iter().any(|v| v == s);
        match self {
            StatusFilter::Except(values) => {
                matches!(
                    key,
                    StatusKey::Todo | StatusKey::InProgress | StatusKey::Done
                ) && !named(values, key.as_str())
                    && status_id.is_none_or(|s| !named(values, s))
            }
            StatusFilter::Only { keys, values } => match status_id {
                None => keys.contains(&key),
                Some(s) => named(values, key.as_str()) || named(values, s),
            },
        }
    }
}

/// The statuses a Status filter lets through, or None without one (`statusesLetThrough`).
pub fn statuses_let_through(
    conditions: &[FilterCondition],
    category_of: CategoryOf<'_>,
) -> Option<StatusFilter> {
    let c = conditions
        .iter()
        .find(|c| c.dimension == TaskFilterDimension::Status)?;
    if c.operator == FilterOperator::IsNot {
        return Some(StatusFilter::Except(c.values.clone()));
    }
    let mut keys = vec![];
    for v in &c.values {
        if let Some(k) = status_value_key(v, category_of) {
            if !keys.contains(&k) {
                keys.push(k);
            }
        }
    }
    Some(StatusFilter::Only {
        keys,
        values: c.values.clone(),
    })
}
