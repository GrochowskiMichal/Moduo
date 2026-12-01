//! The sync kernel's pieces on their own, ported one to one (specs/native-tasks.md NT-3) from
//! \`apps/app/src/lib/sync/kernel/kernel.test.ts\` (landing and delete marks, overlays, the delta
//! loop and its keyset filter, the outbox's two policies, the person lifecycle),
//! \`stamps.test.ts\` (what each caller does with a missing or unreadable stamp) and
//! \`delta-cursor.test.ts\` (TV-D11b: where a two-stream delta starts next).
//!
//! Not ported: the multi-tab half of "merges another tab's waiting entries…" (\`merged\`,
//! \`adopt\`, \`isAdopted\`, \`goneElsewhere\`: the desktop app has one window per copy); its
//! "never brings back what this tab handled" half is kept. \`stampMinusTasks\` being the same
//! function as the kernel's (the Tasks store is NT-5).

use std::cell::{Cell, RefCell};
use std::collections::{BTreeMap, HashSet};
use std::future::ready;
use std::rc::Rc;

use futures::executor::block_on;
use indexmap::IndexMap;
use moduo_sync_kernel::*;

const T1: &str = "2026-10-11T10:00:00.000001+00:00";
const T2: &str = "2026-10-11 10:00:00.000002+00";
const BAD: &str = "not a stamp";

fn at(minute: u32) -> String {
    format!("2026-10-20T10:{minute:02}:00.000000+00:00")
}

#[derive(Clone, Debug, PartialEq, Default)]
struct Row {
    id: String,
    updated_at: Option<String>,
    deleted_at: Option<String>,
    v: Option<i64>,
    mine: bool,
}

#[derive(Clone, Debug, PartialEq)]
struct Fields {
    v: Option<i64>,
}

impl SyncRow for Row {
    type Fields = Fields;
    fn id(&self) -> &str {
        &self.id
    }
    fn updated_at(&self) -> Option<&str> {
        self.updated_at.as_deref()
    }
    fn deleted_at(&self) -> Option<&str> {
        self.deleted_at.as_deref()
    }
    fn apply(&mut self, fields: &Fields) {
        if let Some(v) = fields.v {
            self.v = Some(v);
        }
    }
}

fn row(id: &str) -> Row {
    Row {
        id: id.into(),
        ..Row::default()
    }
}

fn row_at(id: &str, minute: u32) -> Row {
    Row {
        updated_at: Some(at(minute)),
        ..row(id)
    }
}

fn sorted_keys(t: &LandedRows<Row>) -> Vec<String> {
    let mut keys: Vec<String> = t.rows.keys().cloned().collect();
    keys.sort();
    keys
}

fn clock(now: &Rc<Cell<i64>>) -> Box<dyn Fn() -> i64> {
    let now = now.clone();
    Box::new(move || now.get())
}

// ── stamps.test.ts ──────────────────────────────────────────────────────────

#[test]
fn timestamp_micros_reads_postgrest_and_realtime_spellings_to_the_microsecond() {
    assert_eq!(
        timestamp_micros(Some(T2)).unwrap() - timestamp_micros(Some(T1)).unwrap(),
        1
    );
    assert_eq!(
        timestamp_micros(Some("2026-10-11T10:00:00+0200")),
        timestamp_micros(Some("2026-10-11T08:00:00Z"))
    );
}

#[test]
fn timestamp_micros_answers_none_for_nothing_and_for_words() {
    assert_eq!(timestamp_micros(None), None);
    assert_eq!(timestamp_micros(Some("")), None);
    assert_eq!(timestamp_micros(Some(BAD)), None);
}

#[test]
fn micros_puts_a_callers_floor_in_for_a_missing_stamp() {
    assert_eq!(micros(Some(BAD), 0), 0);
    assert_eq!(micros(None, i64::MIN), i64::MIN);
    assert_eq!(Some(micros(Some(T1), 0)), timestamp_micros(Some(T1)));
}

#[test]
fn stamp_minus_moves_back_by_milliseconds_keeping_the_microseconds() {
    assert_eq!(
        stamp_minus(T1, 5 * 60_000),
        "2026-10-11T09:55:00.000001+00:00"
    );
}

#[test]
fn stamp_minus_leaves_an_unreadable_stamp_as_it_is() {
    assert_eq!(stamp_minus(BAD, 1000), BAD);
}

#[test]
fn tasks_rule_anything_beats_an_unknown_held_stamp() {
    let cases: [(Option<&str>, Option<&str>, bool); 9] = [
        (Some(T2), Some(T1), true),
        (Some(T1), Some(T2), false),
        (Some(T1), Some(T1), false),
        (None, Some(T1), false),
        (Some(T1), None, true),
        (None, None, true),
        (Some(BAD), Some(T1), false),
        (Some(T1), Some(BAD), true),
        (Some(BAD), Some(BAD), true),
    ];
    for (a, b, want) in cases {
        assert_eq!(is_newer(a, b), want, "is_newer({a:?}, {b:?})");
        assert_eq!(is_newer_stamp(a, b, MissingStamp::Newer), want);
    }
}

#[test]
fn newest_of_takes_the_newer_cursor_a_missing_one_loses() {
    assert_eq!(newest_of(Some(T1), Some(T2)), Some(T2));
    assert_eq!(newest_of(Some(T2), Some(T1)), Some(T2));
    assert_eq!(newest_of(None, Some(T1)), Some(T1));
    assert_eq!(newest_of(Some(T1), None), Some(T1));
    assert_eq!(newest_of(Some(""), Some(T1)), Some(T1));
    // Two unreadable stamps: the second wins (unknown counts as newer).
    assert_eq!(newest_of(Some(BAD), Some("also bad")), Some("also bad"));
    assert_eq!(newest_of(Some(BAD), Some(T1)), Some(T1));
    assert_eq!(newest_of(Some(T1), Some(BAD)), Some(T1));
}

#[test]
fn chats_rule_an_unknown_stamp_is_the_epoch() {
    let cases = [
        (T2, T1, true),
        (T1, T2, false),
        (T1, T1, false),
        (BAD, T1, false),
        (T1, BAD, true),
        (BAD, BAD, false),
    ];
    for (a, b, want) in cases {
        assert_eq!(is_newer_row(a, Some(b)), want, "is_newer_row({a}, {b})");
        assert_eq!(is_newer_stamp(Some(a), Some(b), MissingStamp::Oldest), want);
    }
}

#[test]
fn a_row_the_store_doesnt_hold_is_always_newer() {
    assert!(is_newer_row(BAD, None));
}

#[test]
fn later_stamp_keeps_the_first_of_two_equal_or_unreadable_stamps() {
    assert_eq!(later_stamp(Some(T1), Some(T2)), Some(T2));
    assert_eq!(later_stamp(Some(T2), Some(T1)), Some(T2));
    assert_eq!(later_stamp(None, Some(T1)), Some(T1));
    assert_eq!(later_stamp(Some(T1), None), Some(T1));
    assert_eq!(later_stamp(Some(BAD), Some("also bad")), Some(BAD));
    assert_eq!(later_stamp(Some(BAD), Some(T1)), Some(T1));
    assert_eq!(later_stamp(Some(T1), Some(BAD)), Some(T1));
    assert_eq!(
        later_of(Some(T1), Some(BAD), MissingStamp::Oldest),
        Some(T1)
    );
}

// ── delta-cursor.test.ts ────────────────────────────────────────────────────

fn stream(minutes: &[u32], cut: bool) -> Stream {
    Stream {
        stamps: minutes
            .iter()
            .map(|m| Some(format!("2026-10-11T10:{m:02}:00.000000+00:00")))
            .collect(),
        cut,
    }
}

fn at11(minute: u32) -> Option<String> {
    Some(format!("2026-10-11T10:{minute:02}:00.000000+00:00"))
}

#[test]
fn delta_cursor_nothing_cut_the_newest_stamp_of_either_stream() {
    assert_eq!(
        delta_cursor(&stream(&[1, 5], false), &stream(&[7], false)),
        at11(7)
    );
    assert_eq!(delta_cursor(&stream(&[], false), &stream(&[], false)), None);
}

#[test]
fn delta_cursor_rows_cut_at_3_while_the_tombstones_run_to_9_starts_at_3() {
    assert_eq!(
        delta_cursor(&stream(&[1, 2, 3], true), &stream(&[4, 9], false)),
        at11(3)
    );
}

#[test]
fn delta_cursor_tombstones_cut_their_last_stamp() {
    assert_eq!(
        delta_cursor(&stream(&[8], false), &stream(&[2, 4], true)),
        at11(4)
    );
}

#[test]
fn delta_cursor_both_cut_the_earlier_of_the_two() {
    assert_eq!(
        delta_cursor(&stream(&[1, 6], true), &stream(&[2, 4], true)),
        at11(4)
    );
}

// ── kernel.test.ts: landing ─────────────────────────────────────────────────

#[test]
fn an_answer_lands_unless_the_held_copy_is_strictly_newer_live_only_when_strictly_newer() {
    use LandingRule::{Answer, Live};
    use MissingStamp::{Newer, Oldest};
    assert!(lands(Answer, Some(&at(1)), Some(&at(1)), Newer));
    assert!(!lands(Answer, Some(&at(1)), Some(&at(2)), Newer));
    assert!(!lands(Live, Some(&at(1)), Some(&at(1)), Newer));
    assert!(lands(Live, Some(&at(2)), Some(&at(1)), Newer));
    // A side with no stamp at all isn't compared.
    assert!(lands(Live, None, Some(&at(1)), Newer));
    assert!(lands(Answer, Some(&at(1)), None, Newer));
    // Chat's rule: an unreadable stamp is the epoch.
    assert!(!lands(Live, Some("?"), Some(&at(1)), Oldest));
}

#[test]
fn a_soft_delete_leaves_a_tombstone_an_older_version_never_lands_a_restore_does() {
    let mut t = LandedRows::<Row>::new(60_000);
    t.apply_rows(&[row_at("a", 1)], LandingRule::Answer, None);
    let deleted = Row {
        deleted_at: Some(at(3)),
        ..row_at("a", 3)
    };
    t.apply_rows(&[deleted], LandingRule::Live, None);
    assert!(!t.rows.contains_key("a"));
    t.apply_rows(&[row_at("a", 2)], LandingRule::Answer, None);
    assert!(!t.rows.contains_key("a"));
    t.apply_rows(&[row_at("a", 4)], LandingRule::Answer, None);
    assert!(t.rows.contains_key("a"));
}

#[test]
fn a_read_that_began_before_a_delete_cant_bring_the_row_back() {
    let now = Rc::new(Cell::new(1000));
    let mut t = LandedRows::<Row>::new(60_000).with_clock(clock(&now));
    t.apply_rows(&[row_at("a", 1)], LandingRule::Answer, None);
    let read_started = now.get();
    now.set(2000);
    t.forget(&["a"], None);
    t.apply_rows(&[row_at("a", 1)], LandingRule::Answer, Some(read_started));
    assert!(!t.rows.contains_key("a"));
    // A read that began after it does.
    t.apply_rows(&[row_at("a", 1)], LandingRule::Answer, Some(3000));
    assert!(t.rows.contains_key("a"));
}

#[test]
fn a_whole_read_drops_what_it_lacks_except_rows_that_landed_after_it_began_or_a_cut_read() {
    let now = Rc::new(Cell::new(1000));
    let mut t = LandedRows::<Row>::new(60_000).with_clock(clock(&now));
    t.apply_rows(&[row("old"), row("kept")], LandingRule::Answer, None);
    now.set(2000);
    let started = now.get();
    now.set(3000);
    t.apply_rows(&[row("late")], LandingRule::Live, None);
    t.apply_whole(&[row("kept")], started, false);
    assert_eq!(sorted_keys(&t), ["kept", "late", "old"]);
    t.apply_whole(&[row("kept")], started, true);
    assert_eq!(sorted_keys(&t), ["kept", "late"]);
}

#[test]
fn marks_expire_after_gone_ttl_ms() {
    let now = Rc::new(Cell::new(0));
    let mut t = LandedRows::<Row>::new(100).with_clock(clock(&now));
    t.forget(&["a"], None);
    now.set(50);
    t.prune();
    assert!(t.gone_at.contains_key("a"));
    now.set(200);
    t.prune();
    assert!(!t.gone_at.contains_key("a"));
}

#[test]
fn replace_slice_makes_the_answer_the_whole_slice_and_keeps_the_rest() {
    let mut t = LandedRows::<Row>::new(60_000);
    let mine = |id: &str| Row {
        mine: true,
        ..row(id)
    };
    t.apply_rows(&[mine("a"), mine("b"), row("c")], LandingRule::Answer, None);
    t.replace_slice(
        |r| r.mine,
        &[Row {
            v: Some(2),
            ..mine("b")
        }],
    );
    assert_eq!(sorted_keys(&t), ["b", "c"]);
    assert!(t.gone_at.contains_key("a"));
    assert!(!t.gone_at.contains_key("b"));
}

// ── kernel.test.ts: overlays ────────────────────────────────────────────────

#[test]
fn patches_inserts_and_removes_in_order_a_tmp_insert_hides_once_its_row_is_held() {
    let mut rows = IndexMap::new();
    rows.insert(
        "a".to_string(),
        Row {
            v: Some(1),
            ..row("a")
        },
    );
    rows.insert("x".to_string(), row("x"));
    let shown = with_overlays(
        &rows,
        &[
            RowOverlay::Patch {
                id: "a".into(),
                fields: Fields { v: Some(2) },
            },
            RowOverlay::Insert(Row {
                v: Some(9),
                ..row("tmp-x")
            }),
            RowOverlay::Insert(Row {
                v: Some(9),
                ..row("tmp-y")
            }),
            RowOverlay::Remove("nope".into()),
        ],
    );
    assert_eq!(
        shown,
        vec![
            Row {
                v: Some(2),
                ..row("a")
            },
            row("x"),
            Row {
                v: Some(9),
                ..row("tmp-y")
            },
        ]
    );
}

#[derive(Default)]
struct Calls(Vec<String>);

impl WriteHooks for Calls {
    type Change = i32;
    type Answer = String;
    fn show(&mut self, _op: u64, changes: &[i32]) {
        let joined: Vec<String> = changes.iter().map(|c| c.to_string()).collect();
        self.0.push(format!("show {}", joined.join(",")));
    }
    fn settled(&mut self, _op: u64, answers: Option<String>) {
        self.0
            .push(format!("settled {}", answers.unwrap_or_default()));
    }
    fn failed(&mut self, _op: u64) {
        self.0.push("failed".into());
    }
}

#[test]
fn a_write_settles_or_fails_once() {
    let mut w = open_write(Calls::default());
    w.add(&[1, 2]);
    w.settle(Some("ans".into()));
    w.fail();
    w.add(&[3]);
    assert_eq!(w.hooks().0, ["show 1,2", "settled ans"]);
}

// ── kernel.test.ts: readDelta ───────────────────────────────────────────────

#[derive(Clone, Debug)]
struct P {
    newest: String,
    more: bool,
}

#[test]
fn read_delta_starts_from_the_lookback_pages_on_and_moves_the_cursor_after_each_page() {
    let asked = RefCell::new(Vec::<String>::new());
    let mut cursors = Vec::<String>::new();
    let mut pages = vec![
        P {
            newest: at(5),
            more: true,
        },
        P {
            newest: at(7),
            more: false,
        },
    ]
    .into_iter();
    let res = block_on(read_delta(
        DeltaSpec {
            cursor: at(10),
            lag_ms: 5 * 60_000,
            max_pages: 20,
            missing: MissingStamp::Newer,
        },
        |since, prev: Option<DeltaPage<P>>| {
            asked.borrow_mut().push(match &prev {
                Some(prev) => format!("after {}", prev.newest.clone().unwrap()),
                None => format!("since {since}"),
            });
            let p = pages.next().unwrap();
            ready(Some(DeltaPage {
                newest: Some(p.newest.clone()),
                more: p.more,
                page: p,
            }))
        },
        |_| {},
        |c| cursors.push(c.to_string()),
    ));
    assert_eq!(
        asked.into_inner(),
        [format!("since {}", at(5)), format!("after {}", at(5))]
    );
    // The lookback re-reads older rows: the cursor never moves back.
    assert_eq!(cursors, [at(10), at(10)]);
    assert_eq!(
        res,
        DeltaRead {
            cursor: at(10),
            capped: false,
            failed: false
        }
    );
}

#[test]
fn read_delta_says_when_it_stopped_at_the_page_cap_and_when_a_page_failed() {
    let mut n = 0;
    let spec = || DeltaSpec {
        cursor: at(0),
        lag_ms: 0,
        max_pages: 3,
        missing: MissingStamp::Oldest,
    };
    let capped = block_on(read_delta(
        spec(),
        |_, _| {
            n += 1;
            ready(Some(DeltaPage {
                page: n,
                newest: Some(at(n)),
                more: true,
            }))
        },
        |_| {},
        |_| {},
    ));
    assert_eq!(
        capped,
        DeltaRead {
            cursor: at(3),
            capped: true,
            failed: false
        }
    );
    let failed = block_on(read_delta(
        spec(),
        |_, prev: Option<DeltaPage<u32>>| {
            ready(if prev.is_some() {
                None
            } else {
                Some(DeltaPage {
                    page: 1,
                    newest: Some(at(1)),
                    more: true,
                })
            })
        },
        |_| {},
        |_| {},
    ));
    assert_eq!(
        failed,
        DeltaRead {
            cursor: at(1),
            capped: false,
            failed: true
        }
    );
}

#[test]
fn builds_the_keyset_filter_with_quoted_stamps_and_finds_the_newest_stamp() {
    assert_eq!(
        keyset_after("updated_at", "id", &at(1), "k"),
        format!(
            "updated_at.gt.\"{0}\",and(updated_at.eq.\"{0}\",id.gt.k)",
            at(1)
        )
    );
    let rows: Vec<Option<String>> = vec![
        Some(at(2)),
        None,
        Some("2026-10-20 10:03:00+00".into()),
        Some("x".into()),
    ];
    assert_eq!(
        newest_stamp(&rows, |r| r.as_deref()).as_deref(),
        Some("2026-10-20 10:03:00+00")
    );
}

// ── kernel.test.ts: a synced collection ─────────────────────────────────────

#[test]
fn a_collection_reads_live_rows_first_then_changes_from_the_lookback() {
    let reads = Rc::new(RefCell::new(Vec::<Option<String>>::new()));
    let answer = Rc::new(RefCell::new(CollectionRead {
        rows: vec![row_at("a", 1)],
        deleted: vec![],
        max_updated_at: Some(at(1)),
        truncated: None,
        whole: false,
    }));
    let (r, a) = (reads.clone(), answer.clone());
    let read: ReadFn<Row, String> = Box::new(move |since| {
        r.borrow_mut().push(since);
        let res = a.borrow().clone();
        Box::pin(async move { Ok(res) })
    });
    let mut c = SyncedCollection::new(CollectionOptions {
        name: "t".into(),
        read: Some(read),
        lag_ms: 60_000,
        max_pages: 20,
        gone_ttl_ms: 60_000,
        missing: None,
    });
    let now = now_ms();
    block_on(c.read_changes(now)).unwrap();
    assert_eq!(c.cursor.as_deref(), Some(at(1).as_str()));
    {
        let mut next = answer.borrow_mut();
        next.rows = vec![row_at("b", 2)];
        next.deleted = vec!["a".into()];
        next.max_updated_at = Some(at(2));
    }
    // The second read starts after the first landed (the clock, not a fixed +1 ms: a slow
    // machine can spend a millisecond in between).
    block_on(c.read_changes(now_ms().max(now) + 1)).unwrap();
    assert_eq!(*reads.borrow(), [None, Some(at(0))]);
    let ids: Vec<String> = c.view().iter().map(|r| r.id.clone()).collect();
    assert_eq!(ids, ["b"]);
    assert_eq!(c.cursor.as_deref(), Some(at(2).as_str()));
    let before = c.view();
    assert!(Rc::ptr_eq(&c.view(), &before));
    c.show(
        1,
        RowOverlay::Patch {
            id: "b".into(),
            fields: Fields { v: Some(3) },
        },
    );
    assert!(!Rc::ptr_eq(&c.view(), &before));
    assert_eq!(c.view()[0].v, Some(3));
    c.drop_op(1);
    assert_eq!(c.view()[0].v, None);
}

// ── kernel.test.ts: the outbox ──────────────────────────────────────────────

#[derive(Clone, Debug, PartialEq)]
struct E {
    id: String,
    failed: Option<String>,
}

impl OutboxEntry for E {
    fn id(&self) -> &str {
        &self.id
    }
}

fn entry(id: &str) -> E {
    E {
        id: id.into(),
        failed: None,
    }
}

struct Logged<F> {
    log: Vec<String>,
    send: F,
    network: fn(&String) -> bool,
    on_refused: Option<Rc<RefCell<Outbox<E>>>>,
}

impl<F: FnMut(&E) -> Result<String, String>> Drain<E> for Logged<F> {
    type Value = String;
    type Error = String;
    fn send(&mut self, entry: &E) -> impl std::future::Future<Output = Result<String, String>> {
        ready((self.send)(entry))
    }
    fn is_network(&self, error: &String) -> bool {
        (self.network)(error)
    }
    fn sent(&mut self, entry: E, _value: String, _was_queued: bool) {
        self.log.push(format!("sent {}", entry.id));
    }
    fn refused(&mut self, entry: E, error: String) {
        if let Some(outbox) = &self.on_refused {
            if let Some(held) = outbox.borrow_mut().get_mut(&entry.id) {
                held.failed = Some(error);
            }
        }
        self.log.push(format!("refused {}", entry.id));
    }
    fn offline(&mut self, entry: E, _error: String) {
        self.log.push(format!("offline {}", entry.id));
    }
}

#[test]
fn fifo_drops_a_refusal_and_sends_on_a_lost_network_stops_at_the_head() {
    let ob = RefCell::new(Outbox::new(OutboxPolicy::FifoDropOnRefusal));
    for id in ["a", "b", "c"] {
        ob.borrow_mut().push(entry(id));
    }
    let mut run = Logged {
        log: vec![],
        send: |e: &E| match e.id.as_str() {
            "a" => Err("no".to_string()),
            "c" => Err("Failed to fetch".to_string()),
            id => Ok(id.to_string()),
        },
        network: |e| e.contains("fetch"),
        on_refused: None,
    };
    block_on(drain_outbox(&ob, &mut run));
    assert_eq!(run.log, ["refused a", "sent b", "offline c"]);
    let ids: Vec<String> = ob.borrow().list().iter().map(|e| e.id.clone()).collect();
    assert_eq!(ids, ["c"]);
    assert!(ob.borrow().is_handled("a"));
}

#[test]
fn hold_keeps_a_refused_entry_for_retry_and_sends_the_next() {
    let ob = Rc::new(RefCell::new(Outbox::with_failed(
        OutboxPolicy::HoldFailedForRetry,
        Box::new(|e: &E| e.failed.is_some()),
    )));
    for id in ["a", "b"] {
        ob.borrow_mut().push(entry(id));
    }
    let mut run = Logged {
        log: vec![],
        send: |e: &E| {
            if e.id == "a" {
                Err("no".to_string())
            } else {
                Ok("1".to_string())
            }
        },
        network: |_| false,
        on_refused: Some(ob.clone()),
    };
    block_on(drain_outbox(&ob, &mut run));
    assert_eq!(run.log, ["refused a", "sent b"]);
    assert_eq!(
        ob.borrow().list(),
        [E {
            id: "a".into(),
            failed: Some("no".into())
        }]
    );
}

#[test]
fn never_brings_back_what_this_outbox_handled() {
    // Ported without its multi-tab half (merged, adopt, goneElsewhere): see the module doc.
    let mut ob = Outbox::new(OutboxPolicy::FifoDropOnRefusal);
    ob.push(entry("mine"));
    ob.push(entry("sent"));
    ob.remove("sent");
    assert!(ob.is_handled("sent"));
    assert!(!ob.is_handled("mine"));
    assert_eq!(ob.handled_ids(), ["sent"]);
    let ids: Vec<String> = ob.list().iter().map(|e| e.id.clone()).collect();
    assert_eq!(ids, ["mine"]);
}

#[test]
fn backs_off_times_two_up_to_its_cap() {
    let mut b = Backoff::new(3000, 20_000);
    assert_eq!(
        [b.next(), b.next(), b.next(), b.next()],
        [3000, 6000, 12_000, 20_000]
    );
    b.reset();
    assert_eq!(b.next(), 3000);
}

// ── kernel.test.ts: the registry and the person lifecycle ───────────────────

#[test]
fn refcount_starts_on_the_first_hold_and_stops_on_the_last_release_once_each() {
    let log = Rc::new(RefCell::new(Vec::<&str>::new()));
    let (l1, l2) = (log.clone(), log.clone());
    let holds = refcount(
        move || l1.borrow_mut().push("start"),
        move || l2.borrow_mut().push("stop"),
    );
    let a = holds.acquire();
    let b = holds.acquire();
    a.release();
    a.release();
    assert_eq!(*log.borrow(), ["start"]);
    assert!(holds.held());
    b.release();
    assert_eq!(*log.borrow(), ["start", "stop"]);
    assert!(!holds.held());
}

struct S {
    user_id: String,
    workspace_id: String,
    waiting: Vec<String>,
    disposed: Cell<bool>,
    persisted: Cell<Option<bool>>,
}

impl RegisteredStore for S {
    fn user_id(&self) -> &str {
        &self.user_id
    }
    fn workspace_id(&self) -> &str {
        &self.workspace_id
    }
    fn dispose(&self, opts: DisposeOpts) {
        self.disposed.set(true);
        self.persisted.set(Some(opts.persist));
    }
}

fn make(user_id: &str, workspace_id: &str, waiting: &[&str]) -> Rc<S> {
    Rc::new(S {
        user_id: user_id.into(),
        workspace_id: workspace_id.into(),
        waiting: waiting.iter().map(|w| w.to_string()).collect(),
        disposed: Cell::new(false),
        persisted: Cell::new(None),
    })
}

#[derive(Clone, Debug, PartialEq)]
struct Rec {
    rows: u32,
    waiting: Vec<String>,
}

fn rec(rows: u32, waiting: &[&str]) -> Rec {
    Rec {
        rows,
        waiting: waiting.iter().map(|w| w.to_string()).collect(),
    }
}

#[derive(Clone)]
struct MemCopies(Rc<RefCell<BTreeMap<String, Rec>>>);

fn mem_copies(seed: &[(&str, Rec)]) -> MemCopies {
    MemCopies(Rc::new(RefCell::new(
        seed.iter()
            .map(|(k, r)| (k.to_string(), r.clone()))
            .collect(),
    )))
}

impl CopyStore<String> for MemCopies {
    type Error = String;
    fn keys(&self) -> impl std::future::Future<Output = Result<Vec<String>, String>> {
        ready(Ok(self.0.borrow().keys().cloned().collect()))
    }
    fn keep_only_waiting(
        &self,
        key: &str,
        in_memory: &[String],
        _handled: &HashSet<String>,
    ) -> impl std::future::Future<Output = Result<Option<usize>, String>> {
        let mut records = self.0.borrow_mut();
        let stored = records
            .get(key)
            .map(|r| r.waiting.clone())
            .unwrap_or_default();
        let mut waiting: Vec<String> = Vec::new();
        for w in stored.into_iter().chain(in_memory.iter().cloned()) {
            if !waiting.contains(&w) {
                waiting.push(w);
            }
        }
        let n = waiting.len();
        records.insert(key.to_string(), Rec { rows: 0, waiting });
        ready(Ok(Some(n)))
    }
    fn delete_where(
        &self,
        matches: &dyn Fn(&str) -> bool,
    ) -> impl std::future::Future<Output = Result<(), String>> {
        self.0.borrow_mut().retain(|k, _| !matches(k));
        ready(Ok(()))
    }
    fn clear(&self) -> impl std::future::Future<Output = Result<(), String>> {
        self.0.borrow_mut().clear();
        ready(Ok(()))
    }
}

type Reg = Rc<RefCell<StoreRegistry<S, ()>>>;

fn lifecycle(reg: &Reg, copies: &MemCopies) -> Rc<PersonLifecycle<S, (), String, MemCopies>> {
    PersonLifecycle::new(LifecycleOptions {
        registry: reg.clone(),
        scope_of: Box::new(|_| ()),
        copies: copies.clone(),
        waiting: Box::new(|s: &S| s.waiting.clone()),
        handled: None,
        counted: None,
    })
}

#[test]
fn a_store_made_for_someone_else_is_thrown_away() {
    let mut reg = StoreRegistry::<S, ()>::new();
    let first = reg.get((), "u1", "w", || make("u1", "w", &[]));
    assert!(Rc::ptr_eq(
        &reg.get((), "u1", "w", || make("u1", "w", &[])),
        &first
    ));
    let second = reg.get((), "u2", "w", || make("u2", "w", &[]));
    assert!(!Rc::ptr_eq(&second, &first));
    assert!(first.disposed.get());
    assert_eq!(first.persisted.get(), Some(false));
    assert!(Rc::ptr_eq(&reg.find(&(), "w").unwrap(), &second));
}

#[test]
fn a_null_session_stops_the_stores_and_keeps_every_copy_whole() {
    let reg: Reg = Rc::new(RefCell::new(StoreRegistry::new()));
    let copies = mem_copies(&[("u1:w", rec(5, &["x"]))]);
    let lc = lifecycle(&reg, &copies);
    let store = reg
        .borrow_mut()
        .get((), "u1", "w", || make("u1", "w", &["y"]));
    block_on(lc.attach_user(None)).unwrap();
    assert!(store.disposed.get());
    assert_eq!(store.persisted.get(), Some(true));
    assert_eq!(copies.0.borrow().get("u1:w"), Some(&rec(5, &["x"])));
}

#[test]
fn someone_else_signing_in_cuts_the_others_copies_to_what_waits_empty_ones_go() {
    let reg: Reg = Rc::new(RefCell::new(StoreRegistry::new()));
    let copies = mem_copies(&[
        ("u1:w", rec(5, &["x"])),
        ("u1:v", rec(5, &[])),
        ("u2:w", rec(3, &[])),
    ]);
    let lc = lifecycle(&reg, &copies);
    reg.borrow_mut()
        .get((), "u1", "w", || make("u1", "w", &["y"]));
    assert_eq!(lc.waiting_count(), 1);
    assert!(waiting_everywhere() >= 1);
    block_on(lc.attach_user(Some("u2"))).unwrap();
    assert_eq!(copies.0.borrow().get("u1:w"), Some(&rec(0, &["x", "y"])));
    assert!(!copies.0.borrow().contains_key("u1:v"));
    assert_eq!(copies.0.borrow().get("u2:w"), Some(&rec(3, &[])));
    assert_eq!(lc.waiting_count(), 0);
}

#[test]
fn a_sign_out_keeps_what_waits_account_deletion_and_a_left_workspace_take_everything() {
    let reg: Reg = Rc::new(RefCell::new(StoreRegistry::new()));
    let copies = mem_copies(&[("u1:w", rec(5, &["x"])), ("u1:gone", rec(5, &["z"]))]);
    let lc = lifecycle(&reg, &copies);
    block_on(lc.keep_workspaces("u1", &["w"])).unwrap();
    let keys: Vec<String> = copies.0.borrow().keys().cloned().collect();
    assert_eq!(keys, ["u1:w"]);
    block_on(lc.wipe(true)).unwrap();
    assert_eq!(copies.0.borrow().get("u1:w"), Some(&rec(0, &["x"])));
    block_on(lc.wipe(false)).unwrap();
    assert!(copies.0.borrow().is_empty());
}
