//! What a person folded in a List or a Board (`folds.ts`, TV-U8): each group's fold choice per
//! workspace, place and grouping. A fold shows at once; the writes wait a moment and go together
//! (`FOLDS_WRITE_DELAY_MS`), so folding several groups costs one write. NT-18 keeps them on the
//! device; NT-19 makes them follow the person.

use std::collections::{BTreeMap, HashMap};

/// How long folds wait before they are written (one write for a burst).
pub const FOLDS_WRITE_DELAY_MS: u64 = 800;

/// Where a List's folds live: `<workspace>:<place>:<group by>`.
pub fn list_fold_key(workspace_id: &str, place: &str, group_by: &str) -> String {
    format!("{workspace_id}:{place}:{group_by}")
}

/// Where a Board's folds live: `<workspace>:<place>:board:<group by>`.
pub fn board_fold_key(workspace_id: &str, place: &str, group_by: &str) -> String {
    format!("{workspace_id}:{place}:board:{group_by}")
}

/// One key's choices: group id → folded.
pub type FoldChoices = BTreeMap<String, bool>;

/// The saved folds and the ones waiting to be written.
#[derive(Clone, Debug, Default)]
pub struct Folds {
    saved: HashMap<String, FoldChoices>,
    pending: HashMap<String, FoldChoices>,
}

impl Folds {
    /// From what was saved.
    pub fn from_saved(saved: HashMap<String, FoldChoices>) -> Self {
        Self {
            saved,
            pending: HashMap::new(),
        }
    }

    /// The choices for one key, newest first (written or not).
    pub fn read(&self, key: Option<&str>) -> FoldChoices {
        let Some(key) = key else {
            return FoldChoices::new();
        };
        let mut out = self.saved.get(key).cloned().unwrap_or_default();
        if let Some(p) = self.pending.get(key) {
            out.extend(p.iter().map(|(k, v)| (k.clone(), *v)));
        }
        out
    }

    /// Remember one choice; written with the others at the next `flush`. Whether a write is due.
    pub fn write(&mut self, key: Option<&str>, id: &str, folded: bool) -> bool {
        let Some(key) = key.filter(|k| !k.is_empty()) else {
            return false;
        };
        if id.is_empty() {
            return false;
        }
        self.pending
            .entry(key.to_string())
            .or_default()
            .insert(id.to_string(), folded);
        true
    }

    /// Whether anything waits to be written.
    pub fn has_pending(&self) -> bool {
        !self.pending.is_empty()
    }

    /// Merges the waiting choices into the saved ones and returns them all, to store.
    pub fn flush(&mut self) -> &HashMap<String, FoldChoices> {
        for (key, choices) in self.pending.drain() {
            self.saved.entry(key).or_default().extend(choices);
        }
        &self.saved
    }

    /// The saved choices (what a store holds).
    pub fn saved(&self) -> &HashMap<String, FoldChoices> {
        &self.saved
    }
}
