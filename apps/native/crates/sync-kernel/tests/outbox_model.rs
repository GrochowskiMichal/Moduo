//! The outbox's contract as a property, ported (specs/native-tasks.md NT-3) from
//! \`apps/app/src/lib/sync/outbox.property.test.ts\` (HV-17, AC24): its four properties, with
//! \`proptest\` in place of fast-check.
//!
//! The TS property drives the whole Tasks store; this one drives the kernel pieces a store is
//! made of (the outbox and \`drain_outbox\`, landing, op-keyed overlays) against a fake server
//! whose answers wait until a \`Deliver\` lets one through, over random sequences of captures,
//! check-offs, offline/online flips, Realtime echoes and deliveries. Every write goes through
//! the outbox, head first, one at a time (docs/decisions/data.md, 2026-10-24). After every step:
//!
//!   I1 no outbox entry is lost: each one ever seen waiting is still waiting or was sent;
//!   I2 no queued op is overtaken: per task, what the server applied is how the person's
//!      check-offs start, in the order they made them;
//!   I5 while a write is on its way, the task shows the newest one made.
//!
//! At the end everything is let through: the server holds the last check-off for each task and
//! every capture exactly once, and the rows shown are the server's.
//!
//! Not ported here (they need the store, the device copy or the Tasks model: NT-4/NT-5): I3
//! (a failed read never wipes the copy), I4 (a shown due date shows its day), and the commands
//! EditDue, FailedRead, CorruptCopy, SignOut, SessionLost and SignIn.

use std::cell::{Cell, RefCell};
use std::collections::{BTreeMap, BTreeSet};
use std::future::Future;
use std::rc::Rc;

use futures::channel::oneshot;
use futures::executor::{LocalPool, LocalSpawner};
use futures::task::LocalSpawnExt;
use indexmap::IndexMap;
use moduo_sync_kernel::*;
use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed};

const INITIAL: [&str; 3] = ["t0", "t1", "t2"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Status {
    Done,
    Todo,
}

#[derive(Clone, Debug, PartialEq)]
struct Task {
    id: String,
    status: Status,
    updated_at: Option<String>,
}

impl SyncRow for Task {
    type Fields = Status;
    fn id(&self) -> &str {
        &self.id
    }
    fn updated_at(&self) -> Option<&str> {
        self.updated_at.as_deref()
    }
    fn deleted_at(&self) -> Option<&str> {
        None
    }
    fn apply(&mut self, status: &Status) {
        self.status = *status;
    }
}

/// Server stamps, one second apart, in PostgREST's shape.
fn stamp_of(n: u32) -> String {
    format!(
        "2026-10-11T{:02}:{:02}:{:02}.000000+00:00",
        10 + n / 3600,
        (n / 60) % 60,
        n % 60
    )
}

#[derive(Clone, Debug)]
enum Entry {
    Create {
        id: String,
        task_id: String,
        op: u64,
    },
    Status {
        id: String,
        task_id: String,
        status: Status,
        op: u64,
    },
}

impl Entry {
    fn op(&self) -> u64 {
        match self {
            Entry::Create { op, .. } | Entry::Status { op, .. } => *op,
        }
    }
}

impl OutboxEntry for Entry {
    fn id(&self) -> &str {
        match self {
            Entry::Create { id, .. } | Entry::Status { id, .. } => id,
        }
    }
}

#[derive(Debug, PartialEq)]
struct Offline;

#[derive(Default)]
struct Server {
    tasks: BTreeMap<String, Task>,
    applied: BTreeMap<String, Vec<Status>>,
    created: Vec<String>,
    clock: u32,
    offline: bool,
    /// Ops on their way: each applies only when it is let through.
    pending: Vec<oneshot::Sender<()>>,
}

struct World {
    server: RefCell<Server>,
    outbox: RefCell<Outbox<Entry>>,
    rows: RefCell<LandedRows<Task>>,
    overlays: RefCell<OverlayStack<RowOverlay<Task>>>,
    draining: Cell<bool>,
    spawner: LocalSpawner,
    // The model: what the person did.
    tasks: RefCell<Vec<String>>,
    intents: RefCell<BTreeMap<String, Vec<Status>>>,
    captures: RefCell<Vec<String>>,
    seen: RefCell<BTreeMap<String, Entry>>,
    sent: RefCell<BTreeSet<String>>,
    next: Cell<u32>,
}

struct Run(Rc<World>);

impl Drain<Entry> for Run {
    type Value = Task;
    type Error = Offline;

    fn send(&mut self, entry: &Entry) -> impl Future<Output = Result<Task, Offline>> {
        let world = self.0.clone();
        let entry = entry.clone();
        let (tx, rx) = oneshot::channel();
        world.server.borrow_mut().pending.push(tx);
        async move {
            // A request that never arrives is a lost network.
            rx.await.map_err(|_| Offline)?;
            let mut s = world.server.borrow_mut();
            if s.offline {
                return Err(Offline);
            }
            s.clock += 1;
            let stamp = stamp_of(100 + s.clock);
            Ok(match entry {
                Entry::Create { task_id, .. } => {
                    if let Some(existing) = s.tasks.get(&task_id) {
                        return Ok(existing.clone()); // idempotent on a resent id
                    }
                    let saved = Task {
                        id: task_id.clone(),
                        status: Status::Todo,
                        updated_at: Some(stamp),
                    };
                    s.tasks.insert(task_id.clone(), saved.clone());
                    s.created.push(task_id);
                    saved
                }
                Entry::Status {
                    task_id, status, ..
                } => {
                    let mut saved = s.tasks.get(&task_id).expect("no such task").clone();
                    saved.status = status;
                    saved.updated_at = Some(stamp);
                    s.tasks.insert(task_id.clone(), saved.clone());
                    s.applied.entry(task_id).or_default().push(status);
                    saved
                }
            })
        }
    }

    fn is_network(&self, _error: &Offline) -> bool {
        true
    }

    fn sent(&mut self, entry: Entry, row: Task, _was_queued: bool) {
        self.0
            .rows
            .borrow_mut()
            .apply_rows(&[row], LandingRule::Answer, None);
        self.0.overlays.borrow_mut().drop(entry.op());
        self.0.sent.borrow_mut().insert(entry.id().to_string());
    }

    fn refused(&mut self, entry: Entry, _error: Offline) {
        self.0.overlays.borrow_mut().drop(entry.op());
    }

    fn offline(&mut self, _entry: Entry, _error: Offline) {}
}

fn kick(w: &Rc<World>) {
    if w.draining.get() || w.server.borrow().offline {
        return;
    }
    w.draining.set(true);
    let world = w.clone();
    w.spawner
        .spawn_local(async move {
            let mut run = Run(world.clone());
            drain_outbox(&world.outbox, &mut run).await;
            world.draining.set(false);
        })
        .expect("spawn");
}

fn shown(w: &World) -> Vec<Task> {
    with_overlays(&w.rows.borrow().rows, &w.overlays.borrow().list())
}

fn queue(w: &Rc<World>, entry: Entry) {
    w.seen
        .borrow_mut()
        .insert(entry.id().to_string(), entry.clone());
    w.outbox.borrow_mut().push(entry);
    kick(w);
}

fn fresh_id(w: &World, prefix: &str) -> String {
    let n = w.next.get();
    w.next.set(n + 1);
    format!("{prefix}{n}")
}

#[derive(Clone, Debug)]
enum Cmd {
    Capture,
    CheckOff(usize, Status),
    GoOffline,
    GoOnline,
    Deliver(usize),
    LiveEcho(usize),
}

fn run_cmd(w: &Rc<World>, cmd: &Cmd) {
    match *cmd {
        Cmd::Capture => {
            let id = fresh_id(w, "c");
            w.tasks.borrow_mut().push(id.clone());
            w.captures.borrow_mut().push(id.clone());
            let op = next_op();
            // Shown under a \`tmp-\` id while it saves, sent under its own id.
            w.overlays.borrow_mut().add(
                op,
                RowOverlay::Insert(Task {
                    id: format!("tmp-{id}"),
                    status: Status::Todo,
                    updated_at: None,
                }),
            );
            let entry = Entry::Create {
                id: fresh_id(w, "e"),
                task_id: id,
                op,
            };
            queue(w, entry);
        }
        Cmd::CheckOff(pick, status) => {
            let id = {
                let tasks = w.tasks.borrow();
                tasks[pick % tasks.len()].clone()
            };
            // A capture still saving shows only as \`tmp-…\`: the app sends nothing.
            if !w.rows.borrow().rows.contains_key(&id) {
                return;
            }
            w.intents
                .borrow_mut()
                .entry(id.clone())
                .or_default()
                .push(status);
            let op = next_op();
            w.overlays.borrow_mut().add(
                op,
                RowOverlay::Patch {
                    id: id.clone(),
                    fields: status,
                },
            );
            let entry = Entry::Status {
                id: fresh_id(w, "e"),
                task_id: id,
                status,
                op,
            };
            queue(w, entry);
        }
        Cmd::GoOffline => w.server.borrow_mut().offline = true,
        Cmd::GoOnline => {
            w.server.borrow_mut().offline = false;
            kick(w);
        }
        Cmd::Deliver(pick) => {
            let mut s = w.server.borrow_mut();
            if !s.pending.is_empty() {
                let i = pick % s.pending.len();
                let _ = s.pending.remove(i).send(());
            }
        }
        Cmd::LiveEcho(pick) => {
            let id = {
                let tasks = w.tasks.borrow();
                tasks[pick % tasks.len()].clone()
            };
            let row = w.server.borrow().tasks.get(&id).cloned();
            if let Some(row) = row {
                w.rows
                    .borrow_mut()
                    .apply_rows(&[row], LandingRule::Live, None);
            }
        }
    }
}

/// Collapse repeats: a resend of a status the server already applied changes nothing.
fn collapsed(xs: &[Status]) -> Vec<Status> {
    let mut out: Vec<Status> = Vec::new();
    for x in xs {
        if out.last() != Some(x) {
            out.push(*x);
        }
    }
    out
}

fn check_invariants(w: &World) -> Result<(), TestCaseError> {
    // I1
    let waiting: BTreeSet<String> = w
        .outbox
        .borrow()
        .list()
        .iter()
        .map(|e| e.id().to_string())
        .collect();
    for id in w.seen.borrow().keys() {
        prop_assert!(
            waiting.contains(id) || w.sent.borrow().contains(id),
            "I1: outbox entry {} was lost",
            id
        );
    }
    // I2
    for (task, done) in &w.server.borrow().applied {
        let made = collapsed(w.intents.borrow().get(task).map_or(&[][..], |v| v));
        let done = collapsed(done);
        prop_assert!(
            done.len() <= made.len() && done.iter().zip(&made).all(|(a, b)| a == b),
            "I2: {} applied {:?} but the person made {:?}",
            task,
            done,
            made
        );
    }
    // I5
    let rows = shown(w);
    for e in w.outbox.borrow().list() {
        if let Entry::Status { task_id, .. } = e {
            let last = *w.intents.borrow()[task_id].last().unwrap();
            let row = rows.iter().find(|r| &r.id == task_id);
            if let Some(row) = row {
                prop_assert_eq!(row.status, last, "I5: {} while on its way", task_id);
            }
        }
    }
    Ok(())
}

fn run_scenario(cmds: &[Cmd]) -> Result<(), TestCaseError> {
    let mut pool = LocalPool::new();
    let mut server = Server::default();
    let mut rows = LandedRows::new(60_000);
    for (i, id) in INITIAL.iter().enumerate() {
        let t = Task {
            id: id.to_string(),
            status: Status::Todo,
            updated_at: Some(stamp_of(i as u32 + 1)),
        };
        server.tasks.insert(id.to_string(), t.clone());
        rows.apply_rows(&[t], LandingRule::Answer, None);
    }
    let w = Rc::new(World {
        server: RefCell::new(server),
        outbox: RefCell::new(Outbox::new(OutboxPolicy::FifoDropOnRefusal)),
        rows: RefCell::new(rows),
        overlays: RefCell::new(OverlayStack::new()),
        draining: Cell::new(false),
        spawner: pool.spawner(),
        tasks: RefCell::new(INITIAL.iter().map(|s| s.to_string()).collect()),
        intents: RefCell::new(BTreeMap::new()),
        captures: RefCell::new(vec![]),
        seen: RefCell::new(BTreeMap::new()),
        sent: RefCell::new(BTreeSet::new()),
        next: Cell::new(0),
    });
    for cmd in cmds {
        run_cmd(&w, cmd);
        pool.run_until_stalled();
        check_invariants(&w)?;
    }
    // Let everything through, back online.
    run_cmd(&w, &Cmd::GoOnline);
    pool.run_until_stalled();
    for _ in 0..1000 {
        if w.server.borrow().pending.is_empty() && w.outbox.borrow().is_empty() {
            break;
        }
        run_cmd(&w, &Cmd::Deliver(0));
        pool.run_until_stalled();
        kick(&w);
        pool.run_until_stalled();
        check_invariants(&w)?;
    }
    prop_assert!(w.outbox.borrow().is_empty(), "the outbox drained");
    let server = w.server.borrow();
    // Every capture is on the server, once.
    for id in w.captures.borrow().iter() {
        let times = server.created.iter().filter(|c| *c == id).count();
        prop_assert_eq!(times, 1, "{} created {}x", id, times);
    }
    // Each task ends at the last check-off made.
    for (task, intents) in w.intents.borrow().iter() {
        prop_assert_eq!(
            server.tasks[task].status,
            *intents.last().unwrap(),
            "{}",
            task
        );
    }
    // And the device shows what the server holds.
    let shown: IndexMap<String, Status> = shown(&w).into_iter().map(|t| (t.id, t.status)).collect();
    prop_assert_eq!(shown.len(), server.tasks.len(), "no tmp- row is left");
    for (id, row) in &server.tasks {
        prop_assert_eq!(shown.get(id), Some(&row.status), "{}", id);
    }
    Ok(())
}

fn status() -> impl Strategy<Value = Status> {
    prop_oneof![Just(Status::Done), Just(Status::Todo)]
}

fn cmd() -> impl Strategy<Value = Cmd> {
    prop_oneof![
        Just(Cmd::Capture),
        // A few tasks, so check-offs pile up on the same one.
        (0..4usize, status()).prop_map(|(p, s)| Cmd::CheckOff(p, s)),
        Just(Cmd::GoOffline),
        Just(Cmd::GoOnline),
        any::<usize>().prop_map(Cmd::Deliver),
        any::<usize>().prop_map(Cmd::Deliver),
        (0..4usize).prop_map(Cmd::LiveEcho),
    ]
}

fn config(cases: u32) -> Config {
    Config {
        cases,
        failure_persistence: None,
        rng_seed: RngSeed::Fixed(1709),
        ..Config::default()
    }
}

fn other(s: Status) -> Status {
    match s {
        Status::Done => Status::Todo,
        Status::Todo => Status::Done,
    }
}

proptest! {
    #![proptest_config(config(200))]
    #[test]
    fn never_loses_or_reorders_a_waiting_write_and_shows_the_newest(
        cmds in prop::collection::vec(cmd(), 0..30)
    ) {
        run_scenario(&cmds)?;
    }
}

proptest! {
    #![proptest_config(config(40))]
    // The #509 race: a check-off waits offline, the network comes back and the flush sends it,
    // and the person changes it again before that answer is in.
    #[test]
    fn a_check_off_made_while_an_older_one_is_on_its_way_never_lands_first(
        first in status(), d in any::<[usize; 2]>()
    ) {
        run_scenario(&[
            Cmd::GoOffline,
            Cmd::CheckOff(0, first),
            Cmd::GoOnline,
            Cmd::CheckOff(0, other(first)),
            Cmd::Deliver(d[0]),
            Cmd::CheckOff(0, first),
            Cmd::Deliver(d[1]),
        ])?;
    }
}

proptest! {
    #![proptest_config(config(30))]
    // Offline: several check-offs of one task, and a capture with its own, go out in the order
    // they were made once the network is back.
    #[test]
    fn what_waited_offline_goes_out_in_the_order_it_was_made(d in any::<[usize; 2]>()) {
        run_scenario(&[
            Cmd::GoOffline,
            Cmd::CheckOff(0, Status::Done),
            Cmd::Capture,
            Cmd::CheckOff(0, Status::Todo),
            Cmd::CheckOff(3, Status::Done),
            Cmd::CheckOff(0, Status::Done),
            Cmd::GoOnline,
            Cmd::Deliver(d[0]),
            Cmd::Deliver(d[1]),
        ])?;
    }
}

proptest! {
    #![proptest_config(config(30))]
    // The network drops while writes are on their way: they come back to the outbox, in order.
    #[test]
    fn a_write_the_network_drops_on_the_way_waits_and_goes_again(d in any::<[usize; 3]>()) {
        run_scenario(&[
            Cmd::GoOffline,
            Cmd::CheckOff(0, Status::Done),
            Cmd::GoOnline,
            Cmd::CheckOff(1, Status::Done),
            Cmd::GoOffline,
            Cmd::Deliver(d[0]),
            Cmd::Deliver(d[1]),
            Cmd::GoOnline,
            Cmd::Deliver(d[2]),
        ])?;
    }
}
