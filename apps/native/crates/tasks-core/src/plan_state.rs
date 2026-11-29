//! The place open in Tasks (`use-plan-place.ts`, DF-1), as one state with pure reducers
//! (specs/native-tasks.md assumption 7): the committed place, a pick not yet committed, and
//! where you left Tasks in this workspace.
//!
//! The traps this file exists for:
//!   - **One source.** There is no address bar: `committed` stands where `?place=` stood, and every
//!     entry point (the rail, a deep link, a fallback) writes it through `pick`, never around it.
//!   - **A pick shows at once.** It is shown until the committed place moves off the one it held
//!     when the pick was made (to the pick, or elsewhere: then that wins).
//!   - **The cursor lives here too, and only here** (NT-15): views report a gesture and draw what
//!     this hands back. When the selected task leaves the List a neighbour takes it, else the
//!     backstop's pick; a view without the backstop (Focus, Timeline) may keep nothing selected.
//!   - **The default is written only once settled**: after the data loaded, and never over a deep
//!     link still waiting (`hold_default`). A place you only pass through is never remembered.

use crate::place::{remembers_place, resolve_entry_place, EntryPlaceInput};
use crate::selection::{backstop_pick, neighbour_pick, BackstopInput};

/// What the place is resolved against, read from the store's snapshot each time.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct PlanInputs {
    pub inbox_id: Option<String>,
    /// Every live project id (not the Inbox's).
    pub bucket_ids: Vec<String>,
    pub archived_bucket_ids: Vec<String>,
    /// Saved views' selections (`view:<id>`).
    pub view_selections: Vec<String>,
    pub first_view: Option<String>,
    pub loaded: bool,
    pub reached_server: bool,
    /// An inbound deep link owns the entry place: the default isn't written over it.
    pub hold_default: bool,
}

/// A pick not yet committed, and the committed place it was made over.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PendingPick {
    pub value: String,
    pub base: Option<String>,
}

/// What a settle asks the caller to do.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct PlanEffects {
    /// Commit this place (call `commit` with it).
    pub write: Option<String>,
    /// Remember this as where you left Tasks in this workspace.
    pub remember: Option<String>,
}

/// One workspace's place.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PlanState {
    pub workspace_id: String,
    committed: Option<String>,
    /// The committed place Tasks opened with; `None` once it changed.
    arrival: Option<Option<String>>,
    pending: Option<PendingPick>,
    /// Where you left Tasks, read once when the workspace opened.
    pub remembered: Option<String>,
    pub legacy_mode: bool,
    /// The selected task: the List's cursor and the right pane's subject.
    cursor: Option<String>,
}

impl PlanState {
    /// A workspace opens: the committed place it opens with (a deep link, or none) and what was
    /// remembered for it.
    pub fn open(
        workspace_id: &str,
        committed: Option<String>,
        remembered: Option<String>,
        legacy_mode: bool,
    ) -> Self {
        Self {
            workspace_id: workspace_id.into(),
            arrival: Some(committed.clone()),
            committed,
            pending: None,
            remembered,
            legacy_mode,
            cursor: None,
        }
    }

    /// The selected task.
    pub fn cursor(&self) -> Option<&str> {
        self.cursor.as_deref()
    }

    /// A gesture moved the cursor (a click, ↓ j ↑ k, Esc); answers whether it changed.
    pub fn set_cursor(&mut self, id: Option<String>) -> bool {
        if self.cursor == id {
            return false;
        }
        self.cursor = id;
        true
    }

    /// After the rows changed: keep the cursor on a row the List shows. `list` is the centre's
    /// rows in order, `None` for a view that opts out of the backstop; `before` the rows it showed
    /// last time. `fresh` (a new place, a first load) also fills an empty cursor; otherwise an
    /// empty one stays empty (Esc cleared it). Answers whether the cursor changed.
    pub fn settle_cursor(
        &mut self,
        before: &[String],
        list: Option<&[String]>,
        fresh: bool,
    ) -> bool {
        let Some(list) = list else {
            return false;
        };
        if self.cursor.is_none() && !fresh {
            return false;
        }
        let shown = |id: &str| list.iter().any(|r| r == id);
        let order: Vec<&str> = list.iter().map(String::as_str).collect();
        let pick = backstop_pick(&BackstopInput {
            selected_id: self.cursor.as_deref(),
            selected_parent_id: None,
            in_scope: &shown,
            list_order: Some(&order),
            first_in_scope: None,
        });
        let Some(pick) = pick else {
            return false;
        };
        let next = self
            .cursor
            .as_deref()
            .and_then(|gone| neighbour_pick(gone, before, list))
            .or(pick);
        self.set_cursor(next)
    }

    pub fn committed(&self) -> Option<&str> {
        self.committed.as_deref()
    }

    pub fn pending(&self) -> Option<&PendingPick> {
        self.pending.as_ref()
    }

    /// The committed place moved (a write landed, or an entry point wrote it).
    pub fn commit(&mut self, place: Option<String>) {
        if self.arrival.as_ref().is_some_and(|a| *a != place) {
            self.arrival = None;
        }
        if self.pending.as_ref().is_some_and(|p| p.base != place) {
            self.pending = None;
        }
        self.committed = place;
    }

    fn url(&self) -> Option<&str> {
        match &self.pending {
            Some(p) => Some(p.value.as_str()),
            None => self.committed.as_deref(),
        }
    }

    /// The place the centre shows.
    pub fn place(&self, inputs: &PlanInputs) -> String {
        resolve_entry_place(&EntryPlaceInput {
            url: self.url(),
            reopening: self.pending.is_none() && self.arrival.is_some(),
            last_bucket: self.remembered.as_deref(),
            legacy_mode: self.legacy_mode,
            first_view: inputs.first_view.as_deref(),
            inbox_id: inputs.inbox_id.as_deref(),
            bucket_ids: &inputs.bucket_ids,
            archived_bucket_ids: &inputs.archived_bucket_ids,
            view_selections: &inputs.view_selections,
            loaded: inputs.loaded,
            reached_server: inputs.reached_server,
        })
    }

    /// Open a place: shown at once; answers the write to commit (none when it's already shown).
    pub fn pick(&mut self, next: &str) -> Option<String> {
        if Some(next) == self.url() {
            return None;
        }
        let base = self.committed.clone();
        self.pending = (base.as_deref() != Some(next)).then(|| PendingPick {
            value: next.into(),
            base,
        });
        Some(next.into())
    }

    /// After each change of inputs: name the settled place (where Tasks opened, a place that was
    /// gone, a view that turned out not to exist), and remember where you are.
    pub fn settle(&mut self, inputs: &PlanInputs) -> PlanEffects {
        let mut effects = PlanEffects::default();
        if !inputs.loaded {
            return effects;
        }
        let place = self.place(inputs);
        if !inputs.hold_default && Some(place.as_str()) != self.url() {
            effects.write = self.pick(&place);
        }
        if remembers_place(&place, &inputs.archived_bucket_ids) {
            effects.remember = Some(place);
        }
        effects
    }
}
