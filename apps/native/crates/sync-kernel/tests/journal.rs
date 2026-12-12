//! Step 2 of the native perf plan: the overlays' effect worked out per id matches laying them over
//! a copy of the table, and a landing's journal names exactly the rows it changed.

use indexmap::IndexMap;
use moduo_sync_kernel::*;
use proptest::prelude::*;

#[derive(Clone, Debug, PartialEq, Default)]
struct Row {
    id: String,
    updated_at: Option<String>,
    deleted_at: Option<String>,
    v: i64,
}

impl SyncRow for Row {
    type Fields = i64;
    fn id(&self) -> &str {
        &self.id
    }
    fn updated_at(&self) -> Option<&str> {
        self.updated_at.as_deref()
    }
    fn deleted_at(&self) -> Option<&str> {
        self.deleted_at.as_deref()
    }
    fn apply(&mut self, fields: &i64) {
        self.v = *fields;
    }
    fn same(&self, other: &Self) -> bool {
        self == other
    }
}

fn row(id: &str, v: i64) -> Row {
    Row {
        id: id.into(),
        v,
        ..Row::default()
    }
}

fn at(minute: u32) -> String {
    format!("2026-10-20T10:{minute:02}:00.000000+00:00")
}

/// The overlays laid over a copy of the table, as an `IndexMap` takes them.
fn reference(rows: &IndexMap<String, Row>, overlays: &[RowOverlay<Row>]) -> Vec<Row> {
    let mut map = rows.clone();
    for o in overlays {
        match o {
            RowOverlay::Insert(row) => {
                if let Some(real) = row.id.strip_prefix("tmp-") {
                    if map.contains_key(real) {
                        continue;
                    }
                }
                map.insert(row.id.clone(), row.clone());
            }
            RowOverlay::Remove(id) => {
                map.shift_remove(id);
            }
            RowOverlay::Patch { id, fields } => {
                if let Some(row) = map.get_mut(id) {
                    row.apply(fields);
                }
            }
        }
    }
    map.into_values().collect()
}

const IDS: [&str; 6] = ["a", "b", "c", "d", "tmp-a", "tmp-e"];

fn overlay((kind, id, v): (u8, usize, i64)) -> RowOverlay<Row> {
    let id = IDS[id];
    match kind {
        0 => RowOverlay::Insert(row(id, v)),
        1 => RowOverlay::Remove(id.into()),
        _ => RowOverlay::Patch {
            id: id.into(),
            fields: v,
        },
    }
}

proptest! {
    #[test]
    fn the_effect_matches_the_overlays_laid_over_a_copy(
        held in proptest::collection::vec(0..4usize, 0..4),
        picks in proptest::collection::vec((0..3u8, 0..IDS.len(), 0..100i64), 0..8),
    ) {
        let mut rows = IndexMap::new();
        for (n, i) in held.iter().enumerate() {
            rows.insert(IDS[*i].to_string(), row(IDS[*i], n as i64));
        }
        let overlays: Vec<RowOverlay<Row>> = picks.into_iter().map(overlay).collect();
        let effect = OverlayEffect::of(&rows, overlays.iter());
        let shown: Vec<Row> = effect.shown(&rows).cloned().collect();
        prop_assert_eq!(&shown, &reference(&rows, &overlays));
        prop_assert_eq!(with_overlays(&rows, &overlays), shown.clone());
        for id in IDS {
            prop_assert_eq!(effect.get(&rows, id), shown.iter().find(|r| r.id == id));
        }
    }
}

fn collection() -> SyncedCollection<Row, ()> {
    SyncedCollection::new(CollectionOptions {
        name: "rows".into(),
        read: None,
        lag_ms: 0,
        max_pages: 1,
        gone_ttl_ms: 60_000,
        missing: None,
    })
}

#[test]
fn a_landing_names_only_the_rows_it_changed() {
    let mut c = collection();
    c.land([row("a", 1), row("b", 1)], LandingRule::Answer, None);
    let j = c.take_journal();
    assert_eq!(j.upserted.len(), 2);
    assert!(!j.full);
    // The same row again changes nothing; a new value does.
    c.land([row("a", 1), row("b", 2)], LandingRule::Answer, None);
    let j = c.take_journal();
    assert_eq!(j.ids().collect::<Vec<_>>(), ["b"]);
    c.forget(&["a"], None);
    let j = c.take_journal();
    assert!(j.removed.contains("a") && j.upserted.is_empty());
}

#[test]
fn a_whole_read_is_full_and_still_names_its_rows() {
    let mut c = collection();
    c.land([row("a", 1), row("b", 1)], LandingRule::Answer, None);
    c.take_journal();
    c.take_touched();
    c.land_whole(
        vec![row("b", 1), row("c", 1)],
        &[] as &[String],
        i64::MAX,
        None,
    );
    let j = c.take_journal();
    assert!(j.full, "a whole read is never an inferred change");
    assert!(j.removed.contains("a") && j.upserted.contains("c"));
    assert!(!j.upserted.contains("b"), "an equal row is no change");
    // The device copy hears the same ids, never "everything".
    match c.take_touched() {
        Some(Touched::Ids(ids)) => assert_eq!(ids.len(), 2),
        other => panic!("expected ids, got {other:?}"),
    }
    c.mark_unwritten();
    assert_eq!(c.take_touched(), Some(Touched::All));
}

#[test]
fn a_whole_read_keeps_rows_it_names_without_their_rows() {
    let mut c = collection();
    c.land([row("open", 1), row("old", 1)], LandingRule::Answer, None);
    c.land_whole(vec![row("rest", 1)], &["open".to_string()], i64::MAX, None);
    let ids: Vec<&String> = c.rows().keys().collect();
    assert_eq!(ids, ["open", "rest"]);
}

#[test]
fn overlays_tell_the_journal_their_ids() {
    let mut c = collection();
    c.land([row("a", 1)], LandingRule::Answer, None);
    c.take_journal();
    c.show(
        7,
        RowOverlay::Patch {
            id: "a".into(),
            fields: 5,
        },
    );
    let j = c.take_journal();
    assert!(j.overlays && j.upserted.contains("a"));
    c.drop_op(7);
    assert!(c.take_journal().overlays);
    assert_eq!(
        c.take_touched(),
        Some(Touched::Ids(["a".to_string()].into()))
    );
}

#[test]
fn a_soft_delete_and_a_restore_go_through_the_journal() {
    let mut c = collection();
    let mut r = row("a", 1);
    r.updated_at = Some(at(1));
    c.land([r.clone()], LandingRule::Live, None);
    c.take_journal();
    let mut gone = r.clone();
    gone.updated_at = Some(at(2));
    gone.deleted_at = Some(at(2));
    c.land([gone], LandingRule::Live, None);
    assert!(c.take_journal().removed.contains("a"));
    let mut back = r;
    back.updated_at = Some(at(3));
    c.land([back], LandingRule::Live, None);
    assert!(c.take_journal().upserted.contains("a"));
}
