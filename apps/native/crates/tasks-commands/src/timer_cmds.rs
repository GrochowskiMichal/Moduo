//! The task timer on the server (NT-56; `features/focus/run.ts`, `runtime.focus.web.ts`): Start
//! and Stop write my Focus run through the web app's `focus_op_run_*` ops, so web and native share
//! one running timer, and a restart reads it back (its start is the server's).
//!
//! The traps this file exists for:
//!   - **The device that runs the clock saves its time.** A run this device started (its device id
//!     on the run) is saved here as one Focus stretch when it stops, wherever it was stopped: a run
//!     ended or taken over elsewhere is saved up to that moment once this device reads it. A run
//!     another device runs is only closed from here; that device saves it.
//!   - **One stretch per run, once.** It saves under the run's key (`fr-<run id>`), so a second
//!     save of the same run (a resend, a restart that reads the end again) counts once.
//!   - **The device id lasts across restarts** (the app keeps it, `set_device_id`): a new id would
//!     make this device's own running timer look like another device's.
//!   - **A running clock says it's alive** (`refresh_timer` saves it): other devices stop reading a
//!     run through three minutes after its last save.

use jiff::Timestamp;
use moduo_contracts::vocab::{FocusRunStatus, FocusTimerMode, TaskTimeAction};
use moduo_tasks_store::focus_run::{FocusRun, FocusRunOp};
use moduo_tasks_store::store::{ServerError, TasksServer};
use moduo_tasks_store::time::{TaskTimeResult, TrackTimeInput};
use serde_json::{json, Value};

use crate::{CommandServer, TaskCommands};

/// The longest stretch one save takes (`tasks_op_track_time`'s own cap: 7 days).
const MAX_STRETCH_SECONDS: i64 = 604_800;

fn at(s: &str) -> Option<Timestamp> {
    s.parse().ok()
}

/// Seconds the run's task clock ran until `until`; a pause stops it.
pub(crate) fn ran(run: &FocusRun, until: Timestamp) -> i64 {
    let Some(start) = at(&run.phase_started_at) else {
        return 0;
    };
    let end = run
        .paused_at
        .as_deref()
        .and_then(at)
        .filter(|p| *p < until)
        .unwrap_or(until);
    end.duration_since(start)
        .as_secs()
        .clamp(0, MAX_STRETCH_SECONDS)
}

/// The server's copy of a run this device holds, for its clock: an end clears the pause, so the
/// held one's stays.
fn basis(server: &FocusRun, held: &FocusRun) -> FocusRun {
    FocusRun {
        paused_at: server.paused_at.clone().or_else(|| held.paused_at.clone()),
        now_task_id: server
            .now_task_id
            .clone()
            .or_else(|| held.now_task_id.clone()),
        ..server.clone()
    }
}

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    /// This device's id on the runs it starts (kept by the app across restarts).
    pub fn set_device_id(&self, id: &str) {
        *self.0.device.borrow_mut() = id.to_string();
    }

    pub fn device_id(&self) -> String {
        self.0.device.borrow().clone()
    }

    /// My open run as last read here, on whichever device it runs.
    pub fn running_timer(&self) -> Option<FocusRun> {
        self.0.timer.borrow().clone().filter(FocusRun::is_open)
    }

    /// When the task's timer started, if my open run is on it.
    pub fn timer_started(&self, id: &str) -> Option<Timestamp> {
        self.running_timer()
            .filter(|r| r.now_task_id.as_deref() == Some(id))
            .and_then(|r| at(&r.phase_started_at))
    }

    fn runs_here(&self, run: &FocusRun) -> bool {
        run.device_id == *self.0.device.borrow()
    }

    async fn run_op(&self, op: FocusRunOp) -> Result<Option<FocusRun>, ServerError> {
        self.0.server.focus_run(op).await
    }

    /// Start the task's timer on the server (false when it can't run now). Starting the running
    /// one keeps its first start; a timer on another task stops first, its time saved.
    pub async fn start_timer(&self, id: &str) -> bool {
        if self.time_blocked(id) {
            return false;
        }
        // Nothing read yet (a restart): a run of this device's must be known before a new one
        // ends it, or its stretch would never be saved.
        if self.0.timer.borrow().is_none() {
            self.refresh_timer().await;
        }
        if let Some(run) = self.running_timer() {
            if run.now_task_id.as_deref() == Some(id) {
                return true;
            }
            self.close_run(&run).await;
        }
        let op = FocusRunOp::Start {
            workspace_id: self.0.ws.clone(),
            device: self.device_id(),
            mode: FocusTimerMode::PerTask,
            state: json!({"status": "running", "now_task_id": id, "focused_seconds": 0}),
        };
        match self.run_op(op).await {
            Ok(Some(run)) if run.now_task_id.as_deref() == Some(id) => {
                *self.0.timer.borrow_mut() = Some(run);
                true
            }
            // The server didn't take the task (gone, or not yours to see): no run is left on.
            Ok(other) => {
                if let Some(run) = other {
                    let _ = self.end_op(&run, json!({})).await;
                }
                *self.0.timer.borrow_mut() = None;
                self.0.say_error("Couldn't start the timer.");
                false
            }
            Err(e) => {
                self.0.failed(&e, "Couldn't start the timer.");
                false
            }
        }
    }

    /// Stop the task's timer: the run ends on the server and, when this device ran its clock, what
    /// it ran is saved as one Focus stretch. None when nothing was saved here.
    pub async fn stop_timer(&self, id: &str) -> Option<TaskTimeResult> {
        // Blocked (offline, still saving): the timer keeps running, nothing is thrown away.
        if self.time_blocked(id) {
            return None;
        }
        let run = self
            .running_timer()
            .filter(|r| r.now_task_id.as_deref() == Some(id))?;
        self.close_run(&run).await
    }

    async fn end_op(&self, run: &FocusRun, state: Value) -> Result<Option<FocusRun>, ServerError> {
        let op = FocusRunOp::End {
            run_id: run.id.clone(),
            device: self.device_id(),
            state,
        };
        self.run_op(op).await
    }

    async fn close_run(&self, run: &FocusRun) -> Option<TaskTimeResult> {
        let now = Timestamp::now();
        let state = json!({"focused_seconds": ran(run, now)});
        let ended = match self.end_op(run, state).await {
            Ok(r) => r,
            Err(e) => {
                self.0.failed(&e, "Couldn't stop the timer.");
                return None;
            }
        };
        self.0.settled_runs.borrow_mut().insert(run.id.clone());
        {
            let mut timer = self.0.timer.borrow_mut();
            if timer.as_ref().is_some_and(|t| t.id == run.id) {
                *timer = None;
            }
        }
        if !self.runs_here(run) {
            return None;
        }
        let (clock, until) = match ended.filter(|e| e.id == run.id) {
            Some(e) => {
                let until = e.ended_at.as_deref().and_then(at).unwrap_or(now);
                (basis(&e, run), until)
            }
            None => (run.clone(), now),
        };
        self.save_stretch(&clock, until).await
    }

    /// Save what the run's clock ran here until `until`, as one Focus stretch under its key.
    async fn save_stretch(&self, run: &FocusRun, until: Timestamp) -> Option<TaskTimeResult> {
        self.0.settled_runs.borrow_mut().insert(run.id.clone());
        if run.mode != FocusTimerMode::PerTask {
            return None;
        }
        let task = run.now_task_id.clone()?;
        let seconds = ran(run, until);
        if seconds < 1 {
            return None;
        }
        let input = TrackTimeInput {
            seconds: Some(seconds as f64),
            ended_at: Some(moduo_contracts::task_rows::iso_string(until)),
            key: Some(format!("fr-{}", run.id).chars().take(64).collect()),
            run_id: Some(run.id.clone()),
            ..TrackTimeInput::new(&run.workspace_id, &task, TaskTimeAction::Focus)
        };
        self.write_time(&task, seconds, input, "Couldn't save the time.")
            .await
    }

    /// Read my latest run (another device's start or stop, or this device's run after a restart);
    /// save the stretch of a run this device ran that ended or moved elsewhere; and, while this
    /// device runs the clock, tell the server it's still on. A failed read changes nothing.
    pub async fn refresh_timer(&self) {
        let Ok(server) = self.run_op(FocusRunOp::Latest).await else {
            return;
        };
        let now = Timestamp::now();
        let cached = self.0.timer.borrow().clone();
        let settled = |id: &str| self.0.settled_runs.borrow().contains(id);
        match cached.filter(|c| self.runs_here(c) && !settled(&c.id)) {
            Some(mine) => {
                let (clock, until) = match server.as_ref() {
                    Some(s) if s.id == mine.id && !s.is_open() => {
                        (basis(s, &mine), s.ended_at.as_deref().and_then(at))
                    }
                    Some(s) if s.id == mine.id && !self.runs_here(s) => {
                        (basis(s, &mine), at(&s.control_at))
                    }
                    Some(s) if s.id != mine.id => (mine.clone(), at(&s.started_at)),
                    Some(_) => (mine.clone(), None),
                    None => (mine.clone(), Some(now)),
                };
                if let Some(until) = until {
                    self.save_stretch(&clock, until).await;
                }
            }
            // Nothing read here yet (a restart): a run of this device's that ended while it was
            // away is saved now; its key makes a second save count once.
            None => {
                if let Some(s) = server
                    .as_ref()
                    .filter(|s| !s.is_open() && self.runs_here(s) && !settled(&s.id))
                {
                    let until = s.ended_at.as_deref().and_then(at).unwrap_or(now);
                    self.save_stretch(s, until).await;
                }
            }
        }
        let open = server.filter(|s| s.is_open() && !settled(&s.id));
        *self.0.timer.borrow_mut() = open.clone();
        let Some(run) = open.filter(|r| self.runs_here(r) && r.status == FocusRunStatus::Running)
        else {
            return;
        };
        let op = FocusRunOp::Save {
            run_id: run.id.clone(),
            device: self.device_id(),
            take: false,
            state: json!({"status": "running", "focused_seconds": ran(&run, now)}),
        };
        if let Ok(Some(saved)) = self.run_op(op).await {
            let mut timer = self.0.timer.borrow_mut();
            if timer.as_ref().is_some_and(|t| t.id == saved.id) {
                *timer = saved.is_open().then_some(saved);
            }
        }
    }
}
