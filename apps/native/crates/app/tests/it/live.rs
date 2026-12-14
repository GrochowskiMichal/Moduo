//! LC-1, LC-2 (specs/live-capsules.md): Live's words and order (`live-words.test.ts`,
//! `live-model.test.ts`, `live-agents.test.ts`), the quiet Offline wait (`use-waited-long.test.tsx`),
//! and the capsules in the bottom bar's centre (`live-capsules.test.tsx`): full words alone,
//! compact beside the Inbox's triage, a card that opens upward and a row that opens its task.

use crate::support;

use std::collections::HashSet;
use std::sync::Arc;

use moduo_app::live::*;
use moduo_app::sync_status::SyncInput;
use moduo_app::workspaces::Access;
use moduo_contracts::model::{AgentSession, AgentSessionLine, AgentSessionLink, Bucket, Task};
use moduo_contracts::vocab::{AgentSessionState, TaskStatus};
use moduo_tasks_core::table::Table;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::TasksHost as _;
use support::*;

fn base() -> FocusInput {
    FocusInput {
        active: true,
        running: true,
        timer: FocusTimer::PerTask,
        task_id: Some("t1".into()),
        task_title: "Write the Q4 brief".into(),
        ..FocusInput::default()
    }
}

#[test]
fn focus_clock_per_timer_mode() {
    let c = focus_capsule(&FocusInput {
        big_clock: 1122,
        ..base()
    })
    .unwrap();
    assert_eq!(c.icon, LiveIcon::Timer);
    assert_eq!(c.lead.as_deref(), Some("18:42"));
    assert_eq!(c.label, "Write the Q4 brief");
    assert_eq!(c.compact.as_deref(), Some("18:42"));
    assert_eq!(
        focus_card(&FocusInput {
            big_clock: 1122,
            ..base()
        }),
        LiveCardHead {
            title: "Write the Q4 brief".into(),
            meta: "18:42 so far".into()
        }
    );
    let pomodoro = FocusInput {
        timer: FocusTimer::Pomodoro,
        big_clock: 1122,
        phase_seconds: 1500,
        ..base()
    };
    assert_eq!(focus_card(&pomodoro).meta, "18:42 left of 25 min");
    let on_break = FocusInput {
        on_break: true,
        big_clock: 252,
        phase_seconds: 300,
        ..pomodoro
    };
    assert_eq!(focus_capsule(&on_break).unwrap().icon, LiveIcon::Cup);
    assert_eq!(focus_card(&on_break).meta, "4:12 left of 5 min break");
    let long = FocusInput {
        long_break: true,
        phase_seconds: 900,
        ..on_break.clone()
    };
    assert_eq!(focus_card(&long).meta, "4:12 left of 15 min long break");
    let paused = FocusInput {
        big_clock: 60,
        running: false,
        ..base()
    };
    assert_eq!(focus_capsule(&paused).unwrap().icon, LiveIcon::Pause);
    assert_eq!(
        focus_capsule(&paused).unwrap().lead.as_deref(),
        Some("1:00")
    );
    assert_eq!(focus_card(&paused).meta, "1:00 so far, paused");
    let off = focus_capsule(&FocusInput {
        timer: FocusTimer::Off,
        ..base()
    })
    .unwrap();
    assert_eq!((off.lead, off.compact), (None, None));
    assert_eq!(
        focus_card(&FocusInput {
            timer: FocusTimer::Off,
            ..base()
        })
        .meta,
        "Timer off"
    );
    assert_eq!(focus_clock(3600 + 4 * 60 + 12), "1:04:12");
}

#[test]
fn focus_says_where_it_runs_and_unsaved_time() {
    let elsewhere = FocusInput {
        big_clock: 90,
        elsewhere: true,
        ..base()
    };
    assert_eq!(
        focus_capsule(&elsewhere).unwrap().spoken,
        "Focus on Write the Q4 brief, 1:30 so far, on your other device"
    );
    assert_eq!(
        focus_card(&elsewhere).meta,
        "1:30 so far, on your other device"
    );
    assert_eq!(
        focus_capsule(&FocusInput {
            active: false,
            task_id: None,
            ..base()
        }),
        None
    );
    let unsaved = focus_capsule(&FocusInput {
        active: false,
        task_id: None,
        unsaved: true,
        ..base()
    })
    .unwrap();
    assert_eq!(
        (unsaved.icon, unsaved.label.as_str()),
        (LiveIcon::CloudOff, "Focus time not saved yet")
    );
    assert_eq!(
        focus_capsule(&FocusInput {
            task_id: None,
            ..base()
        }),
        None
    );
    assert_eq!(
        focus_capsule(&FocusInput {
            task_title: "  ".into(),
            ..base()
        })
        .unwrap()
        .label,
        "Untitled"
    );
}

fn offline(offline: bool, pending: usize, err: Option<&str>, waited_long: bool) -> OfflineInput {
    OfflineInput {
        offline,
        pending,
        sync_error: err.map(str::to_string),
        waited_long,
    }
}

#[test]
fn offline_words_in_the_warning_colour() {
    assert_eq!(offline_capsule(&offline(false, 0, None, true)), None);
    let c = offline_capsule(&offline(true, 2, None, true)).unwrap();
    assert_eq!(
        (c.icon, c.warning, c.label.as_str()),
        (LiveIcon::CloudOff, true, "Offline")
    );
    assert_eq!(c.compact.as_deref(), Some("2"));
    assert_eq!(c.spoken, "Offline, 2 changes waiting");
    assert_eq!(
        offline_card(&offline(true, 2, None, true)).meta,
        "2 changes are saved on this device and send when you're back."
    );
    assert_eq!(
        offline_card(&offline(true, 1, None, true)).meta,
        "1 change is saved on this device and send when you're back."
    );
    let none = offline_capsule(&offline(true, 0, None, true)).unwrap();
    assert_eq!((none.label.as_str(), none.compact), ("Offline", None));
    let stale = offline_capsule(&offline(false, 0, Some("expired"), true)).unwrap();
    assert_eq!(
        (stale.label.as_str(), stale.warning),
        ("Not up to date", true)
    );
    let sending = offline_capsule(&offline(false, 3, None, true)).unwrap();
    assert_eq!((sending.icon, sending.warning), (LiveIcon::Sync, false));
    assert_eq!(sending.label, "3 waiting to sync");
}

#[test]
fn changes_on_their_way_out_stay_quiet_until_they_have_waited() {
    assert_eq!(offline_capsule(&offline(false, 1, None, false)), None);
    assert_eq!(
        offline_capsule(&offline(false, 1, None, true))
            .unwrap()
            .label,
        "1 waiting to sync"
    );
    assert_eq!(
        offline_capsule(&offline(true, 1, None, false))
            .unwrap()
            .label,
        "Offline"
    );
    assert_eq!(
        offline_capsule(&offline(false, 1, Some("expired"), false))
            .unwrap()
            .label,
        "Not up to date"
    );
    // The clock starts with the first change waiting and resets once all is sent.
    let s = SyncInput::default().next(false, 2, None, 10.0);
    assert!(!s.waited_long(14.0));
    let s = s.next(false, 1, None, 12.0);
    assert!(
        s.waited_long(15.0),
        "the wait keeps its start while anything waits"
    );
    let s = s.next(false, 0, None, 16.0).next(false, 1, None, 17.0);
    assert!(
        !s.waited_long(20.0),
        "all sent: the next change waits afresh"
    );
    assert!(s.quiet_left(20.0).is_some());
}

#[test]
fn agents_say_the_most_urgent_state() {
    let all = AgentsInput {
        needs_you: 2,
        failed: 1,
        ready: 1,
        working: 4,
    };
    let c = agents_capsule(&all).unwrap();
    assert_eq!(
        (c.icon, c.label.as_str(), c.dot),
        (LiveIcon::Bot, "2 need you", true)
    );
    assert_eq!(
        (c.compact.as_deref(), c.spoken.as_str()),
        (Some("2"), "Agents, 2 need you")
    );
    assert_eq!(
        agents_capsule(&AgentsInput {
            needs_you: 1,
            ..all
        })
        .unwrap()
        .label,
        "1 needs you"
    );
    let failed = agents_capsule(&AgentsInput {
        needs_you: 0,
        ..all
    })
    .unwrap();
    assert_eq!((failed.label.as_str(), failed.dot), ("1 failed", false));
    assert_eq!(
        agents_capsule(&AgentsInput {
            needs_you: 0,
            failed: 0,
            ..all
        })
        .unwrap()
        .label,
        "1 ready"
    );
    let working = agents_capsule(&AgentsInput {
        working: 4,
        ..AgentsInput::default()
    })
    .unwrap();
    assert_eq!(
        (working.label.as_str(), working.spoken.as_str()),
        ("4 working", "Agents, 4 working")
    );
    assert_eq!(agents_capsule(&AgentsInput::default()), None);
}

#[test]
fn capsules_keep_one_order_and_never_say_a_middle_dot() {
    assert!(live_capsules(&LiveInputs::default()).is_empty());
    let all = live_capsules(&LiveInputs {
        agents: Some(AgentsInput {
            working: 1,
            ..AgentsInput::default()
        }),
        focus: Some(FocusInput {
            big_clock: 61,
            elsewhere: true,
            running: false,
            ..base()
        }),
        offline: Some(offline(true, 2, None, true)),
    });
    let kinds: Vec<_> = all.iter().map(|c| c.kind).collect();
    assert_eq!(
        kinds,
        [LiveKind::Offline, LiveKind::Focus, LiveKind::Agents]
    );
    assert_eq!(
        LiveKind::ORDER,
        [
            LiveKind::Offline,
            LiveKind::Meeting,
            LiveKind::Focus,
            LiveKind::Agents,
            LiveKind::Soundspace
        ]
    );
    let words = format!(
        "{all:?}{:?}{:?}",
        focus_card(&FocusInput {
            unsaved: true,
            ..base()
        }),
        offline_card(&offline(false, 0, Some("x"), true))
    );
    assert!(!words.contains('·'));
}

const ME: &str = "u-1";

fn session(id: &str, state: AgentSessionState, task: &str, updated: &str) -> AgentSession {
    AgentSession {
        id: id.into(),
        workspace_id: "w1".into(),
        task_id: task.into(),
        user_id: ME.into(),
        agent: "Claude".into(),
        state,
        note: None,
        step: None,
        steps: None,
        links: vec![],
        earlier: vec![],
        summary_at: None,
        summary_posted_at: None,
        started_at: "2026-12-01T09:00:00Z".into(),
        updated_at: updated.into(),
        stopped_at: None,
        deleted_at: None,
    }
}

fn open_task(id: &str, title: &str, status: TaskStatus) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "b1".into(),
        title: title.into(),
        status,
        position: id.into(),
        ..Task::default()
    }
}

fn tasks() -> Vec<Task> {
    vec![
        open_task("t-open", "Write tests", TaskStatus::Todo),
        open_task("t-two", "Ship the brief", TaskStatus::InProgress),
        open_task("t-done", "Old work", TaskStatus::Done),
    ]
}

#[test]
fn live_agents_count_your_own_sessions_on_open_tasks() {
    let ts = tasks();
    let task_of = |id: &str| ts.iter().find(|t| t.id == id);
    let mut needs = session(
        "s1",
        AgentSessionState::NeedsYou,
        "t-open",
        "2026-12-01T09:01:00Z",
    );
    needs.note = Some("Which branch?".into());
    let mut others = session(
        "s7",
        AgentSessionState::NeedsYou,
        "t-open",
        "2026-12-01T09:07:00Z",
    );
    others.user_id = "someone-else".into();
    let mut deleted = session(
        "s8",
        AgentSessionState::NeedsYou,
        "t-open",
        "2026-12-01T09:08:00Z",
    );
    deleted.deleted_at = Some("x".into());
    let mut stopped = session(
        "s9",
        AgentSessionState::NeedsYou,
        "t-open",
        "2026-12-01T09:09:00Z",
    );
    stopped.stopped_at = Some("x".into());
    let sessions = vec![
        needs,
        session(
            "s2",
            AgentSessionState::NeedsYou,
            "t-two",
            "2026-12-01T09:02:00Z",
        ),
        session(
            "s3",
            AgentSessionState::Failed,
            "t-open",
            "2026-12-01T09:03:00Z",
        ),
        session(
            "s4",
            AgentSessionState::Ready,
            "t-open",
            "2026-12-01T09:04:00Z",
        ),
        session(
            "s5",
            AgentSessionState::Working,
            "t-open",
            "2026-12-01T09:05:00Z",
        ),
        others,
        session(
            "s6",
            AgentSessionState::NeedsYou,
            "t-done",
            "2026-12-01T09:06:00Z",
        ),
        session(
            "s10",
            AgentSessionState::NeedsYou,
            "t-gone",
            "2026-12-01T09:10:00Z",
        ),
        deleted,
        stopped,
    ];
    let live = live_agents(&sessions, Some(ME), task_of, &HashSet::new());
    assert_eq!(
        live.counts,
        AgentsInput {
            needs_you: 2,
            failed: 1,
            ready: 1,
            working: 1
        }
    );
    let states: Vec<_> = live.groups.iter().map(|(s, _)| *s).collect();
    assert_eq!(states, AGENT_GROUPS);
    let titles: Vec<_> = live.groups[0]
        .1
        .iter()
        .map(|r| r.task_title.as_str())
        .collect();
    assert_eq!(
        titles,
        ["Ship the brief", "Write tests"],
        "newest report first"
    );
    assert_eq!(live.groups[0].1[1].note.as_deref(), Some("Which branch?"));
    assert_eq!(
        live_agents(&[], Some(ME), task_of, &HashSet::new()),
        LiveAgents::default()
    );
    assert!(live_agents(&sessions, None, task_of, &HashSet::new())
        .groups
        .is_empty());
}

#[test]
fn ready_and_failed_drop_once_opened_until_they_report_again() {
    let ts = tasks();
    let task_of = |id: &str| ts.iter().find(|t| t.id == id);
    let ready = session(
        "r",
        AgentSessionState::Ready,
        "t-open",
        "2026-12-01T09:01:00Z",
    );
    let failed = session(
        "f",
        AgentSessionState::Failed,
        "t-open",
        "2026-12-01T09:02:00Z",
    );
    let needs = session(
        "n",
        AgentSessionState::NeedsYou,
        "t-open",
        "2026-12-01T09:03:00Z",
    );
    let seen: HashSet<String> = [&ready, &failed, &needs]
        .iter()
        .map(|s| agent_seen_key(s))
        .collect();
    let live = live_agents(&[ready.clone(), failed, needs], Some(ME), task_of, &seen);
    assert_eq!(
        live.counts,
        AgentsInput {
            needs_you: 1,
            ..AgentsInput::default()
        }
    );
    let mut touched = ready.clone();
    touched.updated_at = "2026-12-01T11:00:00Z".into();
    touched.summary_posted_at = Some("2026-12-01T11:00:00Z".into());
    assert_eq!(
        live_agents(&[touched], Some(ME), task_of, &seen)
            .counts
            .ready,
        0
    );
    let mut again = ready.clone();
    again.earlier = vec![AgentSessionLine {
        at: ready.updated_at.clone(),
        state: AgentSessionState::Ready,
        note: None,
        step: None,
        steps: None,
    }];
    assert_eq!(
        live_agents(&[again], Some(ME), task_of, &seen).counts.ready,
        1
    );
    let mut rerun = ready;
    rerun.started_at = "2026-12-01T12:00:00Z".into();
    assert_eq!(
        live_agents(&[rerun], Some(ME), task_of, &seen).counts.ready,
        1
    );
}

#[test]
fn only_a_web_address_is_offered_as_the_agents_link() {
    let ts = tasks();
    let task_of = |id: &str| ts.iter().find(|t| t.id == id);
    let mut pr = session(
        "pr",
        AgentSessionState::Working,
        "t-open",
        "2026-12-01T09:01:00Z",
    );
    pr.links = vec![AgentSessionLink {
        url: "https://github.com/o/r/pull/42".into(),
        label: Some("PR #42".into()),
    }];
    let mut bad = session(
        "bad",
        AgentSessionState::Working,
        "t-open",
        "2026-12-01T09:02:00Z",
    );
    bad.links = vec![AgentSessionLink {
        url: "javascript:alert(1)".into(),
        label: None,
    }];
    let live = live_agents(&[pr, bad], Some(ME), task_of, &HashSet::new());
    let rows = &live.groups[0].1;
    assert_eq!(
        rows.iter()
            .find(|r| r.id == "pr")
            .unwrap()
            .link
            .as_ref()
            .unwrap()
            .label
            .as_deref(),
        Some("PR #42")
    );
    assert!(rows.iter().find(|r| r.id == "bad").unwrap().link.is_none());
}

// ── In the window ──

/// Long enough for layout springs to land.
fn settle(rt: &mut Rt) {
    for _ in 0..90 {
        step(rt);
    }
}

fn bucket(id: &str, name: &str, system: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w1".into(),
        owner_id: ME.into(),
        name: name.into(),
        is_system: system,
        group: None,
        position: "a".into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn working_snapshot() -> Arc<Snapshot> {
    Arc::new(
        Snapshot {
            workspace_id: "w1".into(),
            user_id: ME.into(),
            loaded: true,
            rest_loaded: true,
            tasks: Table::from(tasks()),
            buckets: Arc::new(vec![
                bucket("inbox", "Inbox", true),
                bucket("b1", "Acme", false),
            ]),
            agent_sessions: Arc::new(vec![session(
                "s1",
                AgentSessionState::Working,
                "t-two",
                "2026-12-01T09:01:00Z",
            )]),
            ..Snapshot::default()
        }
        .indexed(),
    )
}

#[test]
fn nothing_live_leaves_the_bar_centre_empty() {
    let rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    assert!(!shown(&rt, "live-agents"));
    assert!(!shown(&rt, "live-offline"));
    for gone in ["bar-search", "bar-compose", "bar-create"] {
        assert!(!shown(&rt, gone), "{gone} left the bottom bar (LC-3)");
    }
}

#[test]
fn your_working_agent_shows_in_full_and_its_card_opens_the_task() {
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    rt.update(|s, _| s.tasks().set_snapshot(working_snapshot()));
    settle(&mut rt);
    assert_eq!(
        label(&rt, "live-agents").as_deref(),
        Some("Agents, 1 working")
    );
    let bar = rect(&rt, "bottom-bar");
    let cap = rect(&rt, "live-agents");
    assert!(
        cap[1] >= bar[1] && cap[1] + cap[3] <= bar[1] + bar[3],
        "in the bottom bar: {cap:?} {bar:?}"
    );
    let centre = cap[0] + cap[2] / 2.0;
    assert!(
        (centre - (bar[0] + bar[2] / 2.0)).abs() < 2.0,
        "at its centre: {cap:?} {bar:?} {:?}",
        rect(&rt, "bar-centre")
    );
    click(&mut rt, "live-agents");
    for _ in 0..5 {
        step(&mut rt);
    }
    let card = rect(&rt, "live-card-agents");
    assert!(card[1] + card[3] <= cap[1], "the card opens upward");
    click(&mut rt, "live-agent-s1");
    for _ in 0..5 {
        step(&mut rt);
    }
    assert_eq!(
        rt.state.tasks().cursor(),
        Some("t-two"),
        "the row opens its task"
    );
    assert!(!shown(&rt, "live-card-agents"), "and the card closes");
}

#[test]
fn beside_the_triage_live_goes_compact() {
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    let mut snap = (*working_snapshot()).clone();
    let mut list = tasks();
    list.push(Task {
        bucket_id: "inbox".into(),
        ..open_task("i1", "Ideas", TaskStatus::Todo)
    });
    snap.tasks = Table::from(list);
    rt.update(move |s, _| {
        let t = s.tasks();
        t.set_snapshot(Arc::new(snap.indexed()));
        t.act(|t| t.pick("inbox"));
        t.act(|t| t.select(Some("i1".into())));
    });
    settle(&mut rt);
    assert!(shown(&rt, "bar-mode-accept"));
    let mode = rect(&rt, "bar-mode");
    let cap = rect(&rt, "live-agents");
    assert!(
        mode[0] + mode[2] <= cap[0],
        "Live sits after the mode: {mode:?} {cap:?} {:?}",
        rect(&rt, "bar-centre")
    );
    let full_width = rt
        .elements()
        .into_iter()
        .filter(|e| {
            e.key
                .as_deref()
                .is_some_and(|k| k.starts_with("bar-mode-divider-"))
        })
        .count();
    assert_eq!(full_width, 3, "a hairline between each of the four actions");
    assert!(cap[2] < 60.0, "compact: the icon and its number");
}

#[test]
fn offline_shows_at_once_and_try_now_reads_the_server() {
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    rt.state.tasks().set_snapshot(working_snapshot());
    rt.update(|s, _| {
        s.sync = s.sync.next(true, 2, None, s.now);
    });
    step(&mut rt);
    assert_eq!(
        label(&rt, "live-offline").as_deref(),
        Some("Offline, 2 changes waiting")
    );
    let offline = rect(&rt, "live-offline");
    let agents = rect(&rt, "live-agents");
    assert!(offline[0] < agents[0], "Offline leads");
    click(&mut rt, "live-offline");
    for _ in 0..5 {
        step(&mut rt);
    }
    assert!(shown(&rt, "live-try-now"));
}
