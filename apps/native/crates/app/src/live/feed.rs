//! Live's inputs, read from what the window already holds (`LiveCapsules` in `live-capsules.tsx`):
//! the Tasks store's sync state, the task timer's run and your agents' sessions from the store's
//! snapshot. Also the clock Live needs: a wake when a quiet wait turns long, and once a second
//! while a Focus clock runs.
//!
//! The traps this file exists for:
//!   - **Opened reports are kept on this device, per person** (`agents-seen.json`; the web keeps
//!     them in localStorage): a new report from the same session shows again.
//!   - **No store, no Offline**: a workspace without Tasks has nothing to sync.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::Duration;

use moduo_tasks_ui::TasksUi;
use moduo_ui::rune::{Tracked, Tx};

use crate::live::view::Live;
use crate::live::{live_agents, live_capsules, FocusInput, FocusTimer, LiveInputs};
use crate::prefs::DeviceStore;
use crate::window::AppState;

/// The newest this many opened reports are kept per person.
const KEEP: usize = 200;

/// The Ready and Failed reports opened from the Agents card here (`agents-seen.ts`).
pub struct AgentsSeen {
    store: Option<DeviceStore<HashMap<String, Vec<String>>>>,
    all: HashMap<String, Vec<String>>,
}

impl AgentsSeen {
    pub fn new(data_dir: Option<&Path>) -> Self {
        let store = data_dir.map(|d| DeviceStore::new(d.join("agents-seen.json")));
        let all = store.as_ref().map(DeviceStore::load).unwrap_or_default();
        Self { store, all }
    }

    pub fn of(&self, user: &str) -> HashSet<String> {
        self.all
            .get(user)
            .map(|v| v.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub fn mark(&mut self, user: &str, key: String) {
        let list = self.all.entry(user.to_string()).or_default();
        if list.contains(&key) {
            return;
        }
        list.push(key);
        if list.len() > KEEP {
            let cut = list.len() - KEEP;
            list.drain(..cut);
        }
        if let Some(s) = &self.store {
            s.save_soon(&self.all);
        }
    }
}

/// Seconds since the task timer's run began, at the wall clock (frozen in a parity capture).
fn running_seconds(started: &jiff::Timestamp) -> i64 {
    let now = moduo_ui::clock::now().timestamp();
    now.duration_since(*started).as_secs().max(0)
}

fn focus_of(t: &TasksUi) -> Option<FocusInput> {
    let (task_id, started) = Tracked::untracked(&t.time).running.clone()?;
    let snap = Tracked::untracked(&t.ctx.snapshot);
    let title = snap
        .tasks
        .get(&task_id)
        .map(|t| t.title.clone())
        .unwrap_or_default();
    Some(FocusInput {
        active: true,
        running: true,
        timer: FocusTimer::PerTask,
        big_clock: running_seconds(&started),
        task_id: Some(task_id),
        task_title: title,
        ..FocusInput::default()
    })
}

/// What Live shows now.
pub fn live_of(s: &AppState) -> Live {
    let slot = s.chrome_ref().and_then(|c| c.tasks.as_ref());
    let offline = s.sync.offline_input(s.now);
    let Some(slot) = slot else {
        return Live::default();
    };
    let t = &slot.ui;
    let snap = Tracked::untracked(&t.ctx.snapshot);
    let seen = s.user_id().map(|u| s.agents_seen.of(u)).unwrap_or_default();
    let agents = live_agents(
        &snap.agent_sessions,
        s.user_id(),
        |id| snap.tasks.get(id).map(|t| &**t),
        &seen,
    );
    let focus = focus_of(t);
    let capsules = live_capsules(&LiveInputs {
        offline: Some(offline.clone()),
        focus: focus.clone(),
        agents: Some(agents.counts),
    });
    Live {
        capsules,
        offline,
        focus,
        agents,
    }
}

/// What Live last drew of the clock: whether the quiet wait had turned long, and the Focus second.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct LiveTick {
    waited_long: bool,
    focus_second: Option<i64>,
}

/// Runs Live's clock from `poll`: true when what it draws changed; wakes the window when it next
/// will.
pub fn tick(s: &mut AppState, now: f64, tx: &mut Tx) -> bool {
    if let Some(left) = s.sync.quiet_left(now) {
        tx.wake_after(left);
    }
    let running = s
        .chrome_ref()
        .and_then(|c| c.tasks.as_ref())
        .and_then(|slot| Tracked::untracked(&slot.ui.time).running.clone());
    let focus_second = running.map(|(_, started)| running_seconds(&started));
    if focus_second.is_some() {
        let ms = moduo_ui::clock::now().timestamp().subsec_millisecond();
        let to_next = 1000 - i64::from(ms).clamp(0, 999);
        tx.wake_after(Duration::from_millis(to_next as u64));
    }
    let next = LiveTick {
        waited_long: s.sync.waited_long(now),
        focus_second,
    };
    let changed = next != s.live_tick;
    s.live_tick = next;
    changed
}
