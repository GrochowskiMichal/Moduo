//! The Timeline in the app (NT-53): one `TimelineView` beside the List and the Board, shown when the
//! place's Display layout is Timeline. Its cursor is its own and may be None (like Focus, it opts out
//! of the backstop); Enter opens the task in the right pane. Its writes run as Tasks commands, each
//! with one Undo: task dates through the bulk write (`plan_shift`, `plan_day`), band and bar dates
//! through the section and project date commands.
//!
//! The traps this file exists for:
//!   - **A drag of a selection is one change**: every task's write goes in one bulk write, so one
//!     toast and one Undo, never one per task.
//!   - **A repeat moves only this occurrence** (`RepeatChoice::One`), as the web app's default; the
//!     bulk path says so when it can't.

use std::sync::Arc;

use jiff::ZonedDateTime;
use moduo_tasks_core::bulk::{tasks_word, RepeatChoice};
use moduo_tasks_core::display::TaskLayout;
use moduo_tasks_core::timeline::drag::{plan_day, plan_shift, span_keys};
use moduo_tasks_core::timeline::{day_num_of_key, DaySpan};
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::timeline_view::{SpanTarget, TimelineIntent, TimelineView};
use moduo_tasks_ui::words::clock;
use moduo_ui::gpui::{prelude::*, App, Entity, WeakEntity, Window};

use crate::tasks_frame::TasksFrame;
use crate::tasks_ops::StructureCmd;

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
    /// Open the task in the right pane.
    Open(String),
    /// The due picker, for these tasks.
    PickDate(Vec<String>),
    /// Extend the view's selection.
    Extend(i32),
    Nothing,
}

fn tasks_of(snap: &Snapshot, ids: &[String]) -> Vec<moduo_contracts::model::Task> {
    ids.iter()
        .filter_map(|id| snap.tasks.iter().find(|t| &t.id == id).cloned())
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
        TimelineIntent::Open(id) => TimelineCommand::Open(id.clone()),
        TimelineIntent::Date(ids) => TimelineCommand::PickDate(ids.clone()),
        TimelineIntent::Extend(step) => TimelineCommand::Extend(*step),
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
                    task_id: t.id,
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

/// Run an intent of the frame's Timeline.
fn run(frame: &WeakEntity<TasksFrame>, intent: TimelineIntent, cx: &mut App) {
    let Some(f) = frame.upgrade() else { return };
    let (user, ws, can_edit, snap, view) = {
        let f = f.read(cx);
        (
            f.user().to_string(),
            f.workspace().to_string(),
            f.can_edit(),
            f.snapshot(),
            f.timeline().clone(),
        )
    };
    let now = view.read(cx).clock().now.clone();
    let engine = crate::tasks_engine::engine(cx);
    match command_of(&intent, &snap, &now) {
        TimelineCommand::Open(id) => f.update(cx, |f, cx| f.select(Some(id), cx)),
        TimelineCommand::PickDate(ids) => view.update(cx, |v, cx| v.open_date_picker(ids, cx)),
        TimelineCommand::Extend(step) => view.update(cx, |v, cx| v.extend_selection(step, cx)),
        TimelineCommand::Tasks { writes, label } => {
            if let Some(e) = engine {
                e.drop_many(&user, &ws, can_edit, writes, label);
            }
        }
        TimelineCommand::Section {
            id,
            starts_on,
            ends_on,
            label,
        } => {
            if let Some(e) = engine {
                let cmd = StructureCmd::SectionDates {
                    id,
                    starts_on,
                    ends_on,
                    label,
                };
                e.structure(&user, &ws, can_edit, cmd);
            }
        }
        TimelineCommand::Project {
            id,
            starts_on,
            target_on,
            label,
        } => {
            if let Some(e) = engine {
                let cmd = StructureCmd::ProjectDates {
                    id,
                    starts_on,
                    target_on,
                    label,
                };
                e.structure(&user, &ws, can_edit, cmd);
            }
        }
        TimelineCommand::Nothing => {}
    }
}

/// The Timeline, wired to the frame.
pub fn mount_timeline(
    frame: WeakEntity<TasksFrame>,
    snapshot: Arc<Snapshot>,
    cx: &mut App,
) -> Entity<TimelineView> {
    let view = cx.new(|_| TimelineView::new(snapshot, clock()));
    let (f1, f2) = (frame.clone(), frame);
    view.update(cx, |v, _| {
        v.on_intent(move |intent, _: &mut Window, cx| run(&f1, intent, cx));
        v.on_edit(move |edit, _, cx| crate::tasks_frame::send_edit(&f2, edit, cx));
    });
    view
}

/// Keep the Timeline on the frame's place, data and edit rights; the Timeline when it shows.
pub fn sync_timeline(frame: &Entity<TasksFrame>, cx: &mut App) -> Option<Entity<TimelineView>> {
    let (view, place, layout, snap, can_edit, cursor, people) = {
        let f = frame.read(cx);
        let list = f.list().read(cx);
        (
            f.timeline().clone(),
            f.place(),
            list.display().layout,
            f.snapshot(),
            f.can_edit(),
            list.cursor().map(str::to_string),
            list.people(),
        )
    };
    if layout != TaskLayout::Timeline || place == "today" {
        return None;
    }
    view.update(cx, |v, cx| {
        if v.place() != place {
            v.set_place(&place, cx);
        }
        v.set_snapshot(snap, cx);
        v.set_people(people, cx);
        v.set_selected_task(cursor, cx);
        if v.can_edit() != can_edit {
            v.set_can_edit(can_edit, cx);
        }
    });
    Some(view)
}
