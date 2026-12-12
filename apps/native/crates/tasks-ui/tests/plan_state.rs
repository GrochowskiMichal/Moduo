//! NT-14 contract: where Tasks opens and which place the centre shows. Ported one to one from
//! `apps/app/src/features/tasks/default-view.test.ts` (24 cases) and
//! `apps/app/src/features/tasks/ui/plan/use-plan-place.test.tsx` (7 cases), plus the brief's two
//! named cases ("a pick shows before the data confirms it", "a saved view survives until the
//! server has answered").
//!
//! The trap: there is no address bar. `PlanState`'s committed place stands where `?place=` stood:
//! every entry point writes it, a pick shows before it is committed, and the default is written
//! only once the data has settled and no deep link is waiting. The React hook's localStorage is a
//! plain map here (the app keeps it in a device file).

use std::collections::HashMap;
use std::sync::Arc;

use jiff::civil::date;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_core::place::{
    current_time_block_slot, groups_by_bucket, my_tasks_scope, open_count, remembers_place,
    resolve_default_selection, resolve_entry_place, sanitize_time_blocks, set_bucket_time_block,
    time_block_by_bucket, EntryPlaceInput, ResolveParams, TimeBlockMap, TimeBlockSlot,
};
use moduo_tasks_core::plan_state::{PlanInputs, PlanState};
use moduo_tasks_core::{show_bucket_pill, GroupBy};
use serde_json::json;

fn s(v: &[&str]) -> Vec<String> {
    v.iter().map(|x| x.to_string()).collect()
}

fn blocks(pairs: &[(TimeBlockSlot, &str)]) -> TimeBlockMap {
    pairs.iter().map(|(k, v)| (*k, v.to_string())).collect()
}

// ── currentTimeBlockSlot ────────────────────────────────────────────────────

#[test]
fn maps_hours_to_slots_with_full_coverage_evening_wraps_midnight() {
    let at = |h: i8| date(2026, 6, 6).at(h, 30, 0, 0);
    use TimeBlockSlot::*;
    for (h, slot) in [
        (5, Morning),
        (11, Morning),
        (12, Afternoon),
        (17, Afternoon),
        (18, Evening),
        (23, Evening),
        (0, Evening),
        (4, Evening),
    ] {
        assert_eq!(current_time_block_slot(at(h)), slot, "{h}:30");
    }
}

// ── setBucketTimeBlock ──────────────────────────────────────────────────────

#[test]
fn assigns_a_bucket_to_a_slot() {
    use TimeBlockSlot::*;
    assert_eq!(
        set_bucket_time_block(&TimeBlockMap::new(), "b1", Some(Morning)),
        blocks(&[(Morning, "b1")])
    );
}

#[test]
fn evicts_the_prior_holder_of_a_slot() {
    use TimeBlockSlot::*;
    assert_eq!(
        set_bucket_time_block(&blocks(&[(Morning, "b1")]), "b2", Some(Morning)),
        blocks(&[(Morning, "b2")])
    );
}

#[test]
fn moves_a_bucket_between_slots_rather_than_holding_two() {
    use TimeBlockSlot::*;
    assert_eq!(
        set_bucket_time_block(&blocks(&[(Morning, "b1")]), "b1", Some(Evening)),
        blocks(&[(Evening, "b1")])
    );
}

#[test]
fn clears_a_buckets_slot_when_passed_none() {
    use TimeBlockSlot::*;
    assert_eq!(
        set_bucket_time_block(&blocks(&[(Morning, "b1"), (Evening, "b2")]), "b1", None),
        blocks(&[(Evening, "b2")])
    );
}

// ── timeBlockByBucket ───────────────────────────────────────────────────────

#[test]
fn inverts_the_slot_to_bucket_map() {
    use TimeBlockSlot::*;
    let inv = time_block_by_bucket(&blocks(&[(Morning, "b1"), (Evening, "b2")]));
    assert_eq!(inv.get("b1"), Some(&Morning));
    assert_eq!(inv.get("b2"), Some(&Evening));
    assert_eq!(inv.get("b3"), None);
}

// ── resolveDefaultSelection (REPLAN 30: opens where you left it) ────────────

fn resolve(last: Option<&str>, first: Option<&str>) -> String {
    let ids = s(&["inbox-id", "b1", "b2"]);
    resolve_default_selection(&ResolveParams {
        last_bucket: last,
        bucket_ids: &ids,
        inbox_id: Some("inbox-id"),
        first_open: first,
    })
}

#[test]
fn reopens_the_project_you_had_open() {
    assert_eq!(resolve(Some("b2"), None), "b2");
}

#[test]
fn reopens_focus_upcoming_my_tasks_or_all_when_thats_where_you_were() {
    for scope in ["today", "upcoming", "mine", "all", "inbox"] {
        assert_eq!(resolve(Some(scope), None), scope);
    }
}

#[test]
fn falls_back_to_the_inbox_when_the_last_project_is_gone() {
    assert_eq!(resolve(Some("deleted-bucket"), None), "inbox");
    assert_eq!(resolve(None, None), "inbox");
}

#[test]
fn maps_the_inboxs_own_id_to_the_inbox_selection() {
    assert_eq!(resolve(Some("inbox-id"), None), "inbox");
}

#[test]
fn a_first_open_follows_onboarding_the_roles_first_view() {
    assert_eq!(resolve(None, Some("upcoming")), "upcoming");
    assert_eq!(resolve(None, Some("b1")), "b1");
    // A place you left still wins, and a gone one isn't a first open.
    assert_eq!(resolve(Some("b2"), Some("upcoming")), "b2");
    assert_eq!(resolve(Some("gone"), Some("upcoming")), "inbox");
    // A first view that isn't there (a project since deleted) is the Inbox.
    assert_eq!(resolve(None, Some("gone")), "inbox");
}

#[test]
fn never_opens_archived_projects_or_recently_deleted() {
    assert_eq!(resolve(Some("archived"), None), "inbox");
    assert_eq!(resolve(Some("trash"), None), "inbox");
}

// ── resolveEntryPlace (DF-1: the committed place holds it) ──────────────────

const V: &str = "view:9d1c3a7e-1111-4222-8333-444455556666";

#[derive(Clone)]
struct Entry {
    url: Option<String>,
    reopening: bool,
    last_bucket: Option<String>,
    legacy_mode: bool,
    first_view: Option<String>,
    bucket_ids: Vec<String>,
    archived: Vec<String>,
    views: Vec<String>,
    loaded: bool,
    reached_server: bool,
}

fn base() -> Entry {
    Entry {
        url: None,
        reopening: true,
        last_bucket: None,
        legacy_mode: false,
        first_view: None,
        bucket_ids: s(&["b1", "b2"]),
        archived: s(&["old"]),
        views: s(&[V]),
        loaded: true,
        reached_server: true,
    }
}

impl Entry {
    fn url(mut self, u: &str) -> Self {
        self.url = Some(u.into());
        self
    }
    fn last(mut self, l: &str) -> Self {
        self.last_bucket = Some(l.into());
        self
    }
    fn picked(mut self) -> Self {
        self.reopening = false;
        self
    }
    fn place(&self) -> String {
        resolve_entry_place(&EntryPlaceInput {
            url: self.url.as_deref(),
            reopening: self.reopening,
            last_bucket: self.last_bucket.as_deref(),
            legacy_mode: self.legacy_mode,
            first_view: self.first_view.as_deref(),
            inbox_id: Some("inbox-id"),
            bucket_ids: &self.bucket_ids,
            archived_bucket_ids: &self.archived,
            view_selections: &self.views,
            loaded: self.loaded,
            reached_server: self.reached_server,
        })
    }
}

#[test]
fn opens_the_committed_place_over_where_you_left_tasks() {
    assert_eq!(base().url("upcoming").last("b2").place(), "upcoming");
    assert_eq!(base().url("b1").last("b2").place(), "b1");
    assert_eq!(base().url(V).place(), V);
    assert_eq!(base().url("inbox-id").place(), "inbox-id");
}

#[test]
fn without_one_reopens_where_you_left_tasks_else_onboardings_view_else_the_inbox() {
    assert_eq!(base().last("b2").place(), "b2");
    assert_eq!(base().last(V).place(), V);
    let mut first = base();
    first.first_view = Some("b1".into());
    assert_eq!(first.place(), "b1");
    assert_eq!(base().place(), "inbox");
    // The retired Plan · Focus switch's Focus mode opens Focus (TV-F7).
    let mut legacy = base().last("b2");
    legacy.legacy_mode = true;
    assert_eq!(legacy.place(), "today");
}

#[test]
fn trusts_the_committed_place_and_memory_while_the_data_loads() {
    let mut loading = base();
    loading.loaded = false;
    loading.bucket_ids.clear();
    loading.views.clear();
    assert_eq!(loading.clone().url("b9").place(), "b9");
    assert_eq!(loading.clone().last("b9").place(), "b9");
    assert_eq!(loading.place(), "inbox");
}

#[test]
fn a_project_gone_mid_visit_falls_back_to_the_inbox() {
    assert_eq!(base().picked().last("b2").url("gone").place(), "inbox");
    // On arrival (another workspace's project, a deleted one) it's where you left Tasks.
    assert_eq!(base().url("gone").last("b2").place(), "b2");
}

#[test]
fn a_view_counts_as_gone_only_once_the_server_answered() {
    let missing = "view:00000000-0000-4000-8000-000000000000";
    let mut early = base().url(missing);
    early.reached_server = false;
    assert_eq!(early.place(), missing);
    assert_eq!(base().url(missing).picked().place(), "inbox");
}

#[test]
fn a_place_you_only_pass_through_doesnt_reopen_on_arrival_but_opens_when_picked() {
    for url in [
        "trash",
        "archived",
        "wontdo",
        "templates",
        "new-view",
        "old",
    ] {
        assert_eq!(base().url(url).last("b1").place(), "b1", "{url} on arrival");
        assert_eq!(
            base().url(url).last("b1").picked().place(),
            url,
            "{url} picked"
        );
    }
}

#[test]
fn settles_what_it_resolves_resolves_to_itself() {
    let mut first = base();
    first.first_view = Some("upcoming".into());
    let cases = [
        base(),
        base().url("gone").last("b2"),
        base().url("trash").last(V),
        first,
    ];
    for c in cases {
        let place = c.place();
        assert_eq!(c.clone().url(&place).picked().place(), place);
    }
}

// ── remembersPlace ──────────────────────────────────────────────────────────

#[test]
fn remembers_projects_views_and_the_reopenable_scopes_never_a_passing_place() {
    assert!(remembers_place("b1", &[]));
    assert!(remembers_place("view:x", &[]));
    assert!(remembers_place("mine", &[]));
    assert!(!remembers_place("trash", &[]));
    assert!(!remembers_place("new-view", &[]));
    assert!(!remembers_place("old", &s(&["old"])));
}

// ── sanitizeTimeBlocks ──────────────────────────────────────────────────────

#[test]
fn keeps_valid_slot_entries_and_drops_junk_keys_and_values() {
    use TimeBlockSlot::*;
    assert_eq!(
        sanitize_time_blocks(
            &json!({"morning": "b1", "afternoon": "b2", "lunch": "b3", "evening": 7})
        ),
        blocks(&[(Morning, "b1"), (Afternoon, "b2")])
    );
}

#[test]
fn returns_an_empty_map_for_non_object_input() {
    assert!(sanitize_time_blocks(&json!(null)).is_empty());
    assert!(sanitize_time_blocks(&json!("nope")).is_empty());
    assert!(sanitize_time_blocks(&serde_json::Value::Null).is_empty());
}

// ── My tasks (TV-D4, D4-3) ──────────────────────────────────────────────────

fn task(id: &str, assignee: Option<&str>) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "b1".into(),
        title: id.into(),
        position: id.into(),
        assignee_id: assignee.map(str::to_string),
        ..Task::default()
    }
}

#[test]
fn scopes_to_tasks_assigned_to_me_across_buckets_archived_left_out_like_all() {
    let mut elsewhere = task("mine-elsewhere", Some("me"));
    elsewhere.bucket_id = "b2".into();
    let mut done = task("mine-done", Some("me"));
    done.status = TaskStatus::Done;
    let mut wont = task("mine-archived", Some("me"));
    wont.status = TaskStatus::Archived;
    let mut made = task("made-by-me", Some("mike"));
    made.creator_id = "me".into();
    let tasks: Vec<Arc<Task>> = [
        task("mine", Some("me")),
        elsewhere,
        done,
        wont,
        made,
        task("nobody", None),
    ]
    .into_iter()
    .map(Arc::new)
    .collect();
    let scope = my_tasks_scope(&tasks, Some("me"));
    let ids: Vec<&str> = scope.iter().map(|t| t.id.as_str()).collect();
    assert_eq!(ids, ["mine", "mine-elsewhere", "mine-done"]);
    // The rail counts the open ones.
    assert_eq!(open_count(&scope), 2);
    assert!(my_tasks_scope(&tasks, None).is_empty());
}

#[test]
fn groups_by_bucket_and_shows_bucket_pills_like_all() {
    assert!(groups_by_bucket("mine"));
    assert!(groups_by_bucket("all"));
    assert!(!groups_by_bucket("today"));
    assert!(!groups_by_bucket("b1"));
    assert!(show_bucket_pill("mine", GroupBy::None));
    assert!(!show_bucket_pill("mine", GroupBy::Bucket));
}

// ── PlanState (use-plan-place.test.tsx) ─────────────────────────────────────

const WS: &str = "ws-1";

fn inputs() -> PlanInputs {
    PlanInputs {
        inbox_id: Some("inbox-id".into()),
        bucket_ids: s(&["b1", "b2"]),
        archived_bucket_ids: vec![],
        view_selections: vec![],
        first_view: None,
        loaded: true,
        reached_server: true,
        hold_default: false,
    }
}

/// The app's loop: settle, commit what it writes (no router lag), remember what it remembers.
struct Harness {
    state: PlanState,
    writes: Vec<String>,
    memory: HashMap<String, String>,
}

impl Harness {
    fn open(committed: Option<&str>, memory: &[(&str, &str)]) -> Self {
        let memory: HashMap<String, String> = memory
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        let state = PlanState::open(
            WS,
            committed.map(str::to_string),
            memory.get(WS).cloned(),
            false,
        );
        Self {
            state,
            writes: vec![],
            memory,
        }
    }

    /// One render and its effects; a write is left for `commit` (the router's lag in TS).
    fn settle(&mut self, inputs: &PlanInputs) -> String {
        let effects = self.state.settle(inputs);
        self.writes.extend(effects.write);
        if let Some(r) = effects.remember {
            self.memory.insert(WS.into(), r);
        }
        self.state.place(inputs)
    }

    fn pick(&mut self, next: &str) {
        self.writes.extend(self.state.pick(next));
    }
}

#[test]
fn opens_where_you_left_tasks_and_commits_it_once_loaded() {
    let mut h = Harness::open(None, &[(WS, "b2")]);
    let loading = PlanInputs {
        loaded: false,
        ..inputs()
    };
    assert_eq!(h.settle(&loading), "b2");
    assert!(h.writes.is_empty());
    assert_eq!(h.settle(&inputs()), "b2");
    assert_eq!(h.writes, ["b2"]);
}

#[test]
fn holds_the_default_while_an_inbound_deep_link_waits() {
    let mut h = Harness::open(None, &[]);
    let held = PlanInputs {
        hold_default: true,
        ..inputs()
    };
    h.settle(&held);
    assert!(h.writes.is_empty());
    h.settle(&inputs());
    assert_eq!(h.writes, ["inbox"]);
}

#[test]
fn shows_a_pick_at_once_before_it_is_committed() {
    let mut h = Harness::open(Some("b1"), &[]);
    h.pick("b2");
    assert_eq!(h.state.place(&inputs()), "b2");
    assert_eq!(h.writes, ["b2"]);
    // The pick is committed; nothing more is written.
    h.state.commit(Some("b2".into()));
    assert_eq!(h.settle(&inputs()), "b2");
    assert_eq!(h.writes, ["b2"]);
}

#[test]
fn lets_the_committed_place_win_when_it_moves_elsewhere_meanwhile() {
    let mut h = Harness::open(Some("b1"), &[]);
    h.pick("b2");
    h.state.commit(Some("upcoming".into()));
    assert_eq!(h.state.place(&inputs()), "upcoming");
}

#[test]
fn a_pick_reads_the_latest_committed_place() {
    // TS: "keeps setPlace stable across writes" (a stable callback that reads the latest
    // address bar). Rust has no callback identity; what it guards is that a pick after a commit
    // reads that commit, so picking the place already shown writes nothing.
    let mut h = Harness::open(Some("b1"), &[]);
    h.pick("b2");
    h.state.commit(Some("b2".into()));
    h.pick("b2");
    assert_eq!(h.writes, ["b2"]);
}

#[test]
fn remembers_a_place_you_land_on_never_one_you_pass_through() {
    let mut h = Harness::open(Some("b1"), &[]);
    h.settle(&inputs());
    assert_eq!(h.memory.get(WS).map(String::as_str), Some("b1"));
    h.pick("trash");
    h.state.commit(Some("trash".into()));
    assert_eq!(h.settle(&inputs()), "trash");
    assert_eq!(h.memory.get(WS).map(String::as_str), Some("b1"));
}

#[test]
fn doesnt_reopen_a_passing_place_committed_on_arrival() {
    let mut h = Harness::open(Some("trash"), &[(WS, "b1")]);
    assert_eq!(h.settle(&inputs()), "b1");
    assert_eq!(h.writes, ["b1"]);
}

#[test]
fn a_pick_shows_before_the_data_confirms_it() {
    let mut h = Harness::open(None, &[]);
    let loading = PlanInputs {
        loaded: false,
        bucket_ids: vec![],
        ..inputs()
    };
    h.pick("b9");
    assert_eq!(h.state.place(&loading), "b9");
    h.state.commit(Some("b9".into()));
    assert_eq!(h.settle(&loading), "b9");
    let loaded = PlanInputs {
        bucket_ids: s(&["b1", "b9"]),
        ..inputs()
    };
    assert_eq!(h.settle(&loaded), "b9");
    assert_eq!(h.writes, ["b9"]);
}

#[test]
fn a_saved_view_survives_until_the_server_has_answered() {
    let view = "view:00000000-0000-4000-8000-000000000001";
    let mut h = Harness::open(Some(view), &[(WS, "b1")]);
    let early = PlanInputs {
        reached_server: false,
        ..inputs()
    };
    assert_eq!(h.settle(&early), view);
    assert!(h.writes.is_empty(), "nothing is written over the view");
    // The server answered without it: the view is gone, and Tasks opens where you left it.
    assert_eq!(h.settle(&inputs()), "b1");
    assert_eq!(h.writes, ["b1"]);
}

// NT-45: the deep-link machine, ported one to one from
// `apps/app/src/features/tasks/ui/plan/deep-link.test.ts` (9 cases), plus the fold reset.
mod deep_link_cases {
    use moduo_tasks_core::deep_link::{
        deep_link_at, fold_reset_keeping_open, link_settled, reduce, DeepLinkCommand,
        DeepLinkEvent, DeepLinkPhase, DeepLinkState, DeepLinkWorld, OpenTarget, HANDLE_RETRY_MS,
    };
    use moduo_tasks_core::search::{HandleLinkStep, TasksDeepLinkTarget};

    fn target(id: &str) -> TasksDeepLinkTarget {
        match id {
            "t1" => TasksDeepLinkTarget::Task {
                task_id: "t1".into(),
                scope: "projA".into(),
            },
            "projA" => TasksDeepLinkTarget::Bucket {
                scope: "projA".into(),
            },
            _ => TasksDeepLinkTarget::None,
        }
    }
    fn no_handle(_: &str) -> Option<HandleLinkStep> {
        None
    }
    fn out_of_scope(_: &str) -> bool {
        false
    }
    fn world() -> DeepLinkWorld<'static> {
        DeepLinkWorld {
            ready: true,
            rest_loaded: true,
            handle_step: &no_handle,
            target: &target,
            in_scope: &out_of_scope,
            can_lookup: true,
        }
    }
    fn mod7(kind: &'static str) -> impl Fn(&str) -> Option<HandleLinkStep> {
        move |id| {
            (id == "MOD-7").then(|| match kind {
                "task" => HandleLinkStep::Task {
                    task_id: "t1".into(),
                },
                "wait" => HandleLinkStep::Wait,
                _ => HandleLinkStep::Lookup,
            })
        }
    }

    fn play(
        events: &[DeepLinkEvent<'_>],
        from: &DeepLinkState,
    ) -> (DeepLinkState, Vec<DeepLinkCommand>) {
        let mut state = from.clone();
        let mut commands = Vec::new();
        for e in events {
            let step = reduce(&state, *e);
            state = step.state;
            commands.extend(step.commands);
        }
        (state, commands)
    }
    fn start() -> DeepLinkState {
        DeepLinkState::default()
    }
    fn url(id: Option<&str>, intent: bool) -> DeepLinkEvent<'_> {
        DeepLinkEvent::UrlChanged { id, intent }
    }
    fn ev(w: DeepLinkWorld<'_>) -> DeepLinkEvent<'_> {
        DeepLinkEvent::Evaluate(w)
    }
    fn open_task(snap: Option<&str>, external: bool) -> DeepLinkCommand {
        DeepLinkCommand::OpenTask {
            task_id: "t1".into(),
            snap_to: snap.map(Into::into),
            external,
        }
    }

    #[test]
    fn an_inbound_link_holds_everything_else_until_the_bundle_answers_it() {
        let target = OpenTarget::Id("t1".into());
        let (waiting, cmds) = play(
            &[
                DeepLinkEvent::open(&target),
                ev(DeepLinkWorld {
                    ready: false,
                    ..world()
                }),
            ],
            &start(),
        );
        assert!(matches!(waiting.phase, DeepLinkPhase::AwaitingLoad { .. }));
        assert!(!link_settled(&waiting));
        assert!(cmds.is_empty());
        let (answered, cmds) = play(&[ev(world())], &waiting);
        assert_eq!(cmds, vec![open_task(Some("projA"), true)]);
        assert_eq!(answered.phase, DeepLinkPhase::Resolved { id: "t1".into() });
        assert!(link_settled(&answered));
    }

    #[test]
    fn reads_a_newer_link_as_waiting_already_before_its_event() {
        let (resolved, _) = play(&[url(Some("t1"), false), ev(world())], &start());
        assert!(!link_settled(&deep_link_at(&resolved, Some("t2"))));
        assert_eq!(deep_link_at(&resolved, Some("t1")), resolved);
    }

    #[test]
    fn snaps_the_place_only_when_the_open_one_doesnt_show_the_task() {
        let shown = |id: &str| id == "t1";
        let (_, cmds) = play(
            &[
                url(Some("t1"), false),
                ev(DeepLinkWorld {
                    in_scope: &shown,
                    ..world()
                }),
            ],
            &start(),
        );
        assert_eq!(cmds, vec![open_task(None, false)]);
        let (_, cmds) = play(&[url(Some("t1"), false), ev(world())], &start());
        assert_eq!(cmds[0], open_task(Some("projA"), false));
    }

    #[test]
    fn never_re_applies_its_own_mirrored_id() {
        let (at, _) = play(&[url(Some("t1"), false), ev(world())], &start());
        let (written, cmds) = play(
            &[
                DeepLinkEvent::MirrorWritten { id: Some("t2") },
                ev(world()),
                ev(world()),
            ],
            &at,
        );
        assert!(cmds.is_empty());
        assert!(link_settled(&written));
        let (landed, cmds) = play(&[url(Some("t2"), false), ev(world())], &written);
        assert!(cmds.is_empty());
        assert_eq!(landed.phase, DeepLinkPhase::Resolved { id: "t2".into() });
    }

    #[test]
    fn gone_only_after_the_rest_has_loaded() {
        // Opens a project link as a place and lets a stale id go.
        let (_, cmds) = play(&[url(Some("projA"), false), ev(world())], &start());
        assert_eq!(
            cmds,
            vec![DeepLinkCommand::OpenPlace {
                place: "projA".into()
            }]
        );
        let (_, cmds) = play(&[url(Some("gone"), true), ev(world())], &start());
        assert_eq!(
            cmds,
            vec![DeepLinkCommand::Gone {
                id: "gone".into(),
                external: true
            }]
        );
        // Done, Won't do and Backlog may still be on their way: not gone yet.
        let (_, cmds) = play(
            &[
                url(Some("gone"), false),
                ev(DeepLinkWorld {
                    rest_loaded: false,
                    ..world()
                }),
            ],
            &start(),
        );
        assert!(cmds.is_empty());
    }

    #[test]
    fn a_failed_handle_lookup_retries_after_30_s() {
        let (wait_f, lookup_f, task_f) = (mod7("wait"), mod7("lookup"), mod7("task"));
        let wait_w = DeepLinkWorld {
            handle_step: &wait_f,
            ..world()
        };
        let lookup_w = DeepLinkWorld {
            handle_step: &lookup_f,
            ..world()
        };
        let target = OpenTarget::Handle("MOD-7".into());
        let (wait, cmds) = play(&[DeepLinkEvent::open(&target), ev(wait_w)], &start());
        assert!(cmds.is_empty());
        assert!(matches!(wait.phase, DeepLinkPhase::AwaitingLoad { .. }));
        let (ask, cmds) = play(&[ev(lookup_w)], &wait);
        assert_eq!(
            cmds,
            vec![DeepLinkCommand::Lookup {
                handle: "MOD-7".into()
            }]
        );
        assert!(!link_settled(&ask));
        let (failed, _) = play(
            &[DeepLinkEvent::HandleFailed {
                handle: "MOD-7",
                now: 1000,
                cursor: Some("c0"),
            }],
            &ask,
        );
        assert!(matches!(
            failed.phase,
            DeepLinkPhase::Failed { retry_at, external: true, .. } if retry_at == 1000 + HANDLE_RETRY_MS
        ));
        assert_eq!(HANDLE_RETRY_MS, 30_000);
        assert!(!link_settled(&failed));
        let (retried, cmds) = play(&[DeepLinkEvent::Retry, ev(lookup_w)], &failed);
        assert_eq!(
            cmds,
            vec![DeepLinkCommand::Lookup {
                handle: "MOD-7".into()
            }]
        );
        let (_, cmds) = play(
            &[DeepLinkEvent::HandleResolved {
                handle: "MOD-7",
                task_id: Some("t1"),
            }],
            &retried,
        );
        let follow = |task: Option<&str>, external| DeepLinkCommand::Follow {
            handle: "MOD-7".into(),
            task_id: task.map(Into::into),
            external,
        };
        assert_eq!(cmds, vec![follow(Some("t1"), true)]);
        let (_, cmds) = play(
            &[
                url(Some("MOD-7"), false),
                ev(DeepLinkWorld {
                    handle_step: &task_f,
                    ..world()
                }),
            ],
            &start(),
        );
        assert_eq!(cmds, vec![follow(Some("t1"), false)]);
    }

    #[test]
    fn moving_the_cursor_while_a_failed_handle_waits_lets_it_go() {
        let lookup_f = mod7("lookup");
        let lookup = DeepLinkWorld {
            handle_step: &lookup_f,
            ..world()
        };
        let (failed, _) = play(
            &[
                url(Some("MOD-7"), false),
                ev(lookup),
                DeepLinkEvent::HandleFailed {
                    handle: "MOD-7",
                    now: 0,
                    cursor: Some("c0"),
                },
            ],
            &start(),
        );
        assert_eq!(
            play(&[DeepLinkEvent::CursorMoved { id: Some("c0") }], &failed).0,
            failed
        );
        let (moved, _) = play(&[DeepLinkEvent::CursorMoved { id: Some("c1") }], &failed);
        assert_eq!(moved.phase, DeepLinkPhase::Resolved { id: "MOD-7".into() });
        assert_eq!(play(&[DeepLinkEvent::Retry], &moved).0, moved);
        let (asking, _) = play(&[url(Some("MOD-7"), false), ev(lookup)], &start());
        let (moved_on, _) = play(&[url(Some("t1"), false), ev(world())], &asking);
        let (_, cmds) = play(
            &[DeepLinkEvent::HandleResolved {
                handle: "MOD-7",
                task_id: Some("t9"),
            }],
            &moved_on,
        );
        assert!(cmds.is_empty());
    }

    #[test]
    fn a_handle_with_no_server_to_ask_is_answered_by_whats_loaded() {
        let lookup_f = mod7("lookup");
        let local = DeepLinkWorld {
            can_lookup: false,
            handle_step: &lookup_f,
            ..world()
        };
        let (_, cmds) = play(&[url(Some("MOD-7"), true), ev(local)], &start());
        assert_eq!(
            cmds,
            vec![DeepLinkCommand::Follow {
                handle: "MOD-7".into(),
                task_id: None,
                external: true
            }]
        );
    }

    #[test]
    fn an_empty_link_is_idle() {
        let (at, _) = play(
            &[url(Some("t1"), false), ev(world()), url(None, false)],
            &start(),
        );
        assert_eq!(at.phase, DeepLinkPhase::Idle);
        assert!(link_settled(&at));
    }

    #[test]
    fn the_fold_reset_keeps_the_opened_tasks_group_open() {
        let (_, cmds) = play(&[url(Some("t1"), true), ev(world())], &start());
        let DeepLinkCommand::OpenTask { snap_to, .. } = &cmds[0] else {
            panic!("expected OpenTask");
        };
        let groups: Vec<String> = ["projA", "projB"].iter().map(|s| s.to_string()).collect();
        let folds = fold_reset_keeping_open(&groups, true, snap_to.as_deref());
        assert_eq!(folds.get("projA"), Some(&false));
        assert_eq!(folds.get("projB"), Some(&true));
    }
}
