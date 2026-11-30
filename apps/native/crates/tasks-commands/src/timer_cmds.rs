//! The task timer on the server (NT-56; `features/focus/run.ts`, `runtime.focus.web.ts`): Start
//! and Stop write my Focus run through the web app's `focus_op_run_*` ops, so web and native share
//! one running timer, and a restart reads it back (its start is the server's).
//!
//! The traps this file exists for:
//!   - **The device that runs the clock saves its time, and only what ran there.** A run this
//!     device started (or controls) is held in its timer book (`timer_book`); when it stops,
//!     wherever it was stopped, the stretch is saved once, up to the moment it left this device:
//!     its end here, or the control moment of the device that took it or ended it
//!     (`stopHere(controlAt)`). A run another device runs is only closed from here.
//!   - **Never "ran here" from an ended row.** An end writes the ending device, so an ended run
//!     naming this device may be the web's run stopped here: only the book says what ran here.
//!   - **The clock is the held copy's** (its task, how far into the run it began, its pause); the
//!     server gives only the run's start and where the stretch ended. After a takeover the web may
//!     move the run on to another task: that time is the web's.
//!   - **My run is read by its id** to settle it: a later run's start says nothing about when mine
//!     ended (a laptop asleep for hours).
//!   - **One stretch per run, once, never lost.** It saves under the run's key (`fr-<run id>`) and
//!     stays owed in the book until the server answers, so a failed save is sent again and a
//!     resend counts once.
//!   - **The device id lasts across restarts** (the app keeps it, `set_device_id`), and so does
//!     the book (`keep_timer_at`).
//!   - **A running clock says it's alive** (`refresh_timer` saves it): other devices stop reading a
//!     run through three minutes after its last save.

use std::path::PathBuf;

use jiff::Timestamp;
use moduo_contracts::task_rows::iso_string;
use moduo_contracts::vocab::{FocusRunStatus, FocusTimerMode, TaskTimeAction};
use moduo_tasks_store::focus_run::{FocusRun, FocusRunOp};
use moduo_tasks_store::store::{ServerError, TasksServer};
use moduo_tasks_store::time::{TaskTimeResult, TrackTimeInput};
use serde_json::{json, Value};

use crate::timer_book::{Owed, REFUSALS_KEPT};
use crate::{CommandServer, TaskCommands};

/// The longest stretch one save takes (`tasks_op_track_time`'s own cap: 7 days).
const MAX_STRETCH_SECONDS: i64 = 604_800;
const SAVE_FAILED: &str = "Couldn't save the time.";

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

/// The held run's clock: its own task, pause and offset into the run, anchored on the server's
/// start of the run when there's a copy (the server's clock, as every device reads it).
fn clock(held: &FocusRun, server: Option<&FocusRun>) -> FocusRun {
    let mut c = held.clone();
    let anchor = server
        .filter(|s| s.id == held.id)
        .and_then(|s| at(&s.started_at));
    if let (Some(s0), Some(h0), Some(hp)) =
        (anchor, at(&held.started_at), at(&held.phase_started_at))
    {
        c.phase_started_at = iso_string(s0 + hp.duration_since(h0));
    }
    c
}

/// Where this device's stretch of a held run ends, by the server's copy of it (None: it still
/// runs here). Another device in control: the moment it took control (a takeover, or its end);
/// ended by this device: its end; no row any more: now.
fn stretch_end(server: Option<&FocusRun>, me: &str, now: Timestamp) -> Option<Timestamp> {
    match server {
        None => Some(now),
        Some(s) if s.device_id != me => Some(at(&s.control_at).unwrap_or(now)),
        Some(s) if !s.is_open() => Some(s.ended_at.as_deref().and_then(at).unwrap_or(now)),
        Some(_) => None,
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

    /// Keep this device's timer book in `path` (the app's data folder): the run held here and the
    /// stretches owed outlive a restart and are shared by every workspace's commands.
    pub fn keep_timer_at(&self, path: PathBuf) {
        self.0.book.keep_at(path);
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

    fn held(&self) -> Option<FocusRun> {
        self.0.book.read().held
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
                // A run still held here (its Stop didn't reach the server) ended with this start.
                if let Some(old) = self.held().filter(|h| h.id != run.id) {
                    let until = at(&run.started_at).unwrap_or_else(Timestamp::now);
                    self.settle_held(&old, None, until, true).await;
                }
                self.0.book.update(|b| b.held = Some(run.clone()));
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

    /// End the run (read first: what this device last read may predate a takeover) and save the
    /// stretch this device held of it.
    async fn close_run(&self, run: &FocusRun) -> Option<TaskTimeResult> {
        let me = self.device_id();
        let read = self
            .run_op(FocusRunOp::Get {
                run_id: run.id.clone(),
            })
            .await;
        let server = match read {
            Ok(s) => s,
            Err(e) => {
                self.0.failed(&e, "Couldn't stop the timer.");
                return None;
            }
        };
        let held = self.held().filter(|h| h.id == run.id);
        let now = Timestamp::now();
        let mut until = stretch_end(server.as_ref(), &me, now);
        if let Some(open) = server.as_ref().filter(|s| s.is_open()) {
            // Only the device in control writes the run's count.
            let state = match &held {
                Some(h) if open.device_id == me => {
                    json!({"focused_seconds": ran(&clock(h, Some(open)), now)})
                }
                _ => json!({}),
            };
            match self.end_op(run, state).await {
                Ok(ended) => {
                    let end = ended
                        .filter(|e| e.id == run.id)
                        .and_then(|e| e.ended_at.as_deref().and_then(at));
                    until = until.or(Some(end.unwrap_or(now)));
                }
                Err(e) => {
                    self.0.failed(&e, "Couldn't stop the timer.");
                    return None;
                }
            }
        }
        {
            let mut timer = self.0.timer.borrow_mut();
            if timer.as_ref().is_some_and(|t| t.id == run.id) {
                *timer = None;
            }
        }
        let held = held?;
        self.settle_held(&held, server.as_ref(), until.unwrap_or(now), true)
            .await
    }

    /// The held run left this device at `until`: it's no longer held, its stretch is owed, then
    /// sent. `say`: a failure is said (a Stop), or kept quietly for the next read.
    async fn settle_held(
        &self,
        held: &FocusRun,
        server: Option<&FocusRun>,
        until: Timestamp,
        say: bool,
    ) -> Option<TaskTimeResult> {
        let c = clock(held, server);
        let seconds = ran(&c, until);
        let owed = c
            .now_task_id
            .clone()
            .filter(|_| c.mode == FocusTimerMode::PerTask && seconds >= 1)
            .map(|task_id| Owed {
                run_id: c.id.clone(),
                workspace_id: c.workspace_id.clone(),
                task_id,
                seconds,
                ended_at: iso_string(until),
                refusals: 0,
            });
        self.0.book.update(|b| {
            if b.held.as_ref().is_some_and(|h| h.id == held.id) {
                b.held = None;
            }
            match &owed {
                Some(o) if !b.is_settled(&o.run_id) => {
                    if !b.owed.iter().any(|x| x.run_id == o.run_id) {
                        b.owed.push(o.clone());
                    }
                }
                _ => b.settle(&held.id),
            }
        });
        let owed = owed.filter(|o| self.0.book.read().owed.contains(o))?;
        self.send_owed(owed, say).await
    }

    /// Send one owed stretch under its run's key. It stays owed until the server answers; a
    /// refusal is sent again a few times, a lost connection until it's back.
    async fn send_owed(&self, o: Owed, say: bool) -> Option<TaskTimeResult> {
        let input = TrackTimeInput {
            seconds: Some(o.seconds as f64),
            ended_at: Some(o.ended_at.clone()),
            key: Some(format!("fr-{}", o.run_id).chars().take(64).collect()),
            run_id: Some(o.run_id.clone()),
            ..TrackTimeInput::new(&o.workspace_id, &o.task_id, TaskTimeAction::Focus)
        };
        match self.send_time(&o.task_id, o.seconds, input).await {
            Ok(result) => {
                self.0.book.update(|b| {
                    b.owed.retain(|x| x.run_id != o.run_id);
                    b.settle(&o.run_id);
                });
                Some(result)
            }
            Err(e) => {
                let refused = matches!(e, ServerError::Refused(_));
                self.0.book.update(|b| {
                    let Some(x) = b.owed.iter_mut().find(|x| x.run_id == o.run_id) else {
                        return;
                    };
                    x.refusals += u32::from(refused);
                    if x.refusals >= REFUSALS_KEPT {
                        b.owed.retain(|x| x.run_id != o.run_id);
                        b.settle(&o.run_id);
                    }
                });
                if say {
                    self.0.failed(&e, SAVE_FAILED);
                }
                None
            }
        }
    }

    /// Send the stretches still owed (a failed save, one from before a restart), then read my
    /// latest run (another device's start or stop, or this device's run after a restart): the
    /// held run's stretch is saved once it left this device (read by its id), and, while this
    /// device runs the clock, the server hears it's still on. A failed read changes nothing.
    pub async fn refresh_timer(&self) {
        for o in self.0.book.read().owed {
            self.send_owed(o, false).await;
        }
        let Ok(latest) = self.run_op(FocusRunOp::Latest).await else {
            return;
        };
        let now = Timestamp::now();
        let me = self.device_id();
        if let Some(held) = self.held() {
            let mine = match latest.as_ref().filter(|l| l.id == held.id) {
                Some(l) => Some(l.clone()),
                None => match self
                    .run_op(FocusRunOp::Get {
                        run_id: held.id.clone(),
                    })
                    .await
                {
                    Ok(m) => m,
                    Err(_) => return,
                },
            };
            if let Some(until) = stretch_end(mine.as_ref(), &me, now) {
                self.settle_held(&held, mine.as_ref(), until, false).await;
            }
        }
        let book = self.0.book.read();
        let open = latest.filter(|l| l.is_open() && !book.is_settled(&l.id));
        // An open run this device controls that no book here holds (a restart without the book):
        // its clock is this device's.
        if let Some(run) = open.as_ref().filter(|r| r.device_id == me) {
            if book.held.is_none() {
                self.0.book.update(|b| b.held = Some(run.clone()));
            }
        }
        *self.0.timer.borrow_mut() = open.clone();
        let Some(run) = open.filter(|r| r.device_id == me && r.status == FocusRunStatus::Running)
        else {
            return;
        };
        let held = self.held().filter(|h| h.id == run.id);
        let c = clock(held.as_ref().unwrap_or(&run), Some(&run));
        let op = FocusRunOp::Save {
            run_id: run.id.clone(),
            device: me,
            take: false,
            state: json!({"status": "running", "focused_seconds": ran(&c, now)}),
        };
        if let Ok(Some(saved)) = self.run_op(op).await {
            let mut timer = self.0.timer.borrow_mut();
            if timer.as_ref().is_some_and(|t| t.id == saved.id) {
                *timer = saved.is_open().then_some(saved);
            }
        }
    }
}
