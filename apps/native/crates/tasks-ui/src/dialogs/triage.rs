//! Drift triage for a project (NT-35; `drift-triage-dialog.tsx`; old `drift_triage.rs` and the
//! app's `tasks_project.rs` `open_triage`): its drifted tasks (an open task whose scheduled time
//! already passed), each with Reschedule to tomorrow or next week, Archive, or Ignore (clear the
//! stale time), and the same for all at once.
//!
//! The trap: soft and pressure-free copy, factual, never "overdue", never red.

use moduo_contracts::model::Task;
use moduo_tasks_core::is_drifted;
use moduo_ui::rune::{self, El};

use crate::host::TasksHost;
use crate::intent::{TasksIntent, TriageIntent};
use crate::ui::{Ctx, Out, Surface, TasksUi};
use crate::words::{format_short_date, Clock};

/// The drift triage dialog's state.
#[derive(Clone, Debug, Default)]
pub struct TriageState {
    /// The project triaged; None: closed.
    pub project_id: Option<String>,
    pub project_name: String,
    /// Its drifted tasks now.
    pub tasks: Vec<Task>,
}

impl TriageState {
    pub fn is_open(&self) -> bool {
        self.project_id.is_some()
    }

    /// The project panel's drift mark.
    pub fn open(&mut self, project_id: &str, ctx: &Ctx) {
        self.project_id = Some(project_id.into());
        self.refresh(ctx);
    }

    /// Done or Esc.
    pub fn close(&mut self) {
        *self = Self::default();
    }

    fn refresh(&mut self, ctx: &Ctx) {
        let Some(id) = self.project_id.clone() else {
            return;
        };
        self.project_name = ctx
            .snapshot
            .buckets
            .iter()
            .find(|b| b.id == id)
            .map(|b| b.name.clone())
            .unwrap_or_default();
        let now = ctx.clock.now.timestamp();
        self.tasks = ctx
            .snapshot
            .tasks
            .iter()
            .filter(|t| t.bucket_id == id && is_drifted(t, now))
            .cloned()
            .collect();
    }

    /// "Acme · 2 drifted".
    pub fn title(&self) -> String {
        format!("{} · {} drifted", self.project_name, self.tasks.len())
    }

    pub fn hint(&self) -> &'static str {
        "Scheduled times that already passed. Triage at your own pace — nothing here is overdue. Ignore keeps the task and just drops the stale time."
    }

    /// What shows when nothing drifts.
    pub fn empty_line(&self) -> &'static str {
        "Nothing drifting here."
    }

    /// Every drifted task's id ("Apply to all").
    pub fn all(&self) -> Vec<String> {
        self.tasks.iter().map(|t| t.id.clone()).collect()
    }

    /// An answer button (per task or for all): sent, the dialog stays open and redraws.
    pub fn send(&mut self, intent: TriageIntent, ctx: &Ctx, out: &mut Out) {
        if intent == TriageIntent::Close {
            self.close();
            return;
        }
        if ctx.can_edit && self.is_open() {
            out.push(TasksIntent::Triage(intent));
        }
    }
}

impl Surface for TriageState {
    fn sync(&mut self, ctx: &Ctx, _out: &mut Out) {
        self.refresh(ctx);
    }
}

/// A row's title ("Untitled" for none).
pub fn triage_title(t: &Task) -> String {
    if t.title.is_empty() {
        "Untitled".to_string()
    } else {
        t.title.clone()
    }
}

/// A row's when: the scheduled time it drifted from, short.
pub fn triage_when(t: &Task, clock: &Clock) -> String {
    t.scheduled_at
        .as_deref()
        .map(|iso| format_short_date(iso, clock))
        .unwrap_or_default()
}

/// The drift triage dialog.
pub fn triage_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `drift_triage.rs` `Render for DriftTriage`).
    rune::text("triage")
}
