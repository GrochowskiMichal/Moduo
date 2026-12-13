//! The Timeline's writes (NT-53): each `TimelineIntent` that writes runs as Tasks commands with one
//! Undo: task dates through the bulk write (`plan_shift`, `plan_day`), band and bar dates through
//! the section and project date commands. Open, Date and Extend stay inside the Timeline's state.
//!
//! The traps this file exists for:
//!   - **A drag of a selection is one change**: every task's write goes in one bulk write, so one
//!     toast and one Undo, never one per task.
//!   - **A repeat moves only this occurrence** (`RepeatChoice::One`), as the web app's default; the
//!     bulk path says so when it can't.

use jiff::ZonedDateTime;
use moduo_tasks_core::bulk::{tasks_word, RepeatChoice};
use moduo_tasks_core::timeline::drag::{plan_day, plan_shift, span_keys};
use moduo_tasks_core::timeline::{day_num_of_key, DaySpan};
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::intent::{SpanTarget, TimelineIntent};

use crate::tasks::engine::StoreCx;

/// What a Timeline intent asks of the app.
#[derive(Debug, PartialEq)]
pub enum TimelineCommand {
    /// Task dates: one bulk write, one Undo.
    Tasks {
        writes: Vec<BulkWrite>,
        label: String,
    },
    /// A section's dates (a band, or a diamond with no start).
    Section {
        id: String,
        starts_on: Option<String>,
        ends_on: Option<String>,
        label: String,
    },
    /// A project's dates (its bar).
    Project {
        id: String,
        starts_on: Option<String>,
        target_on: Option<String>,
        label: String,
    },
    /// Nothing to write (Open, Date and Extend are the Timeline's own).
    Nothing,
}

fn tasks_of(snap: &Snapshot, ids: &[String]) -> Vec<std::sync::Arc<moduo_contracts::model::Task>> {
    ids.iter()
        .filter_map(|id| snap.tasks.get(id).cloned())
        .collect()
}

fn writes(plan: moduo_tasks_core::timeline::drag::TaskMovePlan) -> TimelineCommand {
    if plan.writes.is_empty() {
        return TimelineCommand::Nothing;
    }
    let label = (plan.label)(plan.writes.len());
    TimelineCommand::Tasks {
        writes: plan.writes,
        label,
    }
}

fn span_label(name: &str, span: DaySpan) -> String {
    let (a, b) = span_keys(span);
    if a == b {
        format!("{name} · {b}")
    } else {
        format!("{name} · {a} – {b}")
    }
}

/// The command an intent becomes, read against the snapshot at that moment.
pub fn command_of(
    intent: &TimelineIntent,
    snap: &Snapshot,
    now: &ZonedDateTime,
) -> TimelineCommand {
    match intent {
        TimelineIntent::Open(_) | TimelineIntent::Date(_) | TimelineIntent::Extend(_) => {
            TimelineCommand::Nothing
        }
        TimelineIntent::Shift { task_ids, days } => writes(plan_shift(
            &tasks_of(snap, task_ids),
            *days,
            RepeatChoice::One,
            now,
        )),
        TimelineIntent::Move { task_id, from, to } => {
            let (Some(a), Some(b)) = (day_num_of_key(Some(from)), day_num_of_key(Some(to))) else {
                return TimelineCommand::Nothing;
            };
            writes(plan_shift(
                &tasks_of(snap, std::slice::from_ref(task_id)),
                b - a,
                RepeatChoice::One,
                now,
            ))
        }
        TimelineIntent::DropUndated { task_id, day } => {
            match tasks_of(snap, std::slice::from_ref(task_id)).first() {
                Some(t) => writes(plan_day(t, day, RepeatChoice::One, now)),
                None => TimelineCommand::Nothing,
            }
        }
        TimelineIntent::ClearDate(ids) => {
            let writes: Vec<BulkWrite> = tasks_of(snap, ids)
                .into_iter()
                .filter(|t| t.due_on.is_some() || t.due_date.is_some())
                .map(|t| BulkWrite {
                    task_id: t.id.clone(),
                    due_date: Some(None),
                    ..BulkWrite::default()
                })
                .collect();
            if writes.is_empty() {
                return TimelineCommand::Nothing;
            }
            let label = if writes.len() == 1 {
                "Date cleared".to_string()
            } else {
                format!("Cleared the date of {}", tasks_word(writes.len()))
            };
            TimelineCommand::Tasks { writes, label }
        }
        TimelineIntent::Resize { target, to, .. } => match target {
            SpanTarget::Section(id) => {
                let Some(s) = snap.sections.iter().find(|s| &s.id == id) else {
                    return TimelineCommand::Nothing;
                };
                let (a, b) = span_keys(*to);
                // A diamond (an end date only) stays one.
                let starts_on = (s.starts_on.is_some() || to.start != to.end).then_some(a);
                let name = if s.name.is_empty() {
                    "Untitled section"
                } else {
                    &s.name
                };
                TimelineCommand::Section {
                    id: id.clone(),
                    starts_on,
                    ends_on: Some(b),
                    label: span_label(name, *to),
                }
            }
            SpanTarget::Project(id) => {
                let name = snap
                    .buckets
                    .iter()
                    .chain(snap.archived_buckets.iter())
                    .find(|b| &b.id == id)
                    .map_or("Project".to_string(), |b| b.name.clone());
                let (a, b) = span_keys(*to);
                TimelineCommand::Project {
                    id: id.clone(),
                    starts_on: Some(a),
                    target_on: Some(b),
                    label: span_label(&name, *to),
                }
            }
        },
    }
}

/// Run a Timeline intent on the stores' thread, against the store's rows now.
pub async fn run(cx: &StoreCx, intent: TimelineIntent) {
    let now = moduo_ui::clock::now();
    let c = &cx.commands;
    match command_of(&intent, &cx.snapshot(), &now) {
        TimelineCommand::Tasks { writes, label } => {
            let opts = moduo_tasks_commands::BulkWriteOptions::new(move |_, _| label.clone());
            c.bulk_write(&writes, opts).await;
        }
        TimelineCommand::Section {
            id,
            starts_on,
            ends_on,
            label,
        } => {
            c.set_section_dates(&id, starts_on, ends_on, Some(label))
                .await
        }
        TimelineCommand::Project {
            id,
            starts_on,
            target_on,
            label,
        } => {
            c.set_project_dates(&id, starts_on, target_on, Some(label))
                .await
        }
        TimelineCommand::Nothing => {}
    }
}
