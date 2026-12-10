//! Roving focus (`toolbar.tsx` `useRovingFocus`): a row of controls that is one Tab stop. The
//! stop is the control used last (the first one until then); the arrows move between the
//! controls, Home and End jump. A control that roves itself (a segmented control) is one stop and
//! keeps its own arrows until it reaches its edge.
//!
//! On Rune this is `focus_group`: the row's arrows, Home and End, and Tab visiting one item are
//! Rune's. What Rune doesn't keep is which item was used last once focus leaves the row, so the
//! row remembers it in a [`RovingState`] the caller holds, and [`Roving::item`] marks that item
//! as the row's stop (`focus_selected`). A control that roves itself answers its own arrows in
//! `on_key` and returns false at its edge, and the row moves on.

use rune::{El, Key};

/// Which way a key moves along a row.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    Prev,
    Next,
    First,
    Last,
}

impl Step {
    /// The step a key asks for along a horizontal row, if any.
    pub fn from_key(key: &Key) -> Option<Self> {
        match key {
            Key::Left => Some(Self::Prev),
            Key::Right => Some(Self::Next),
            Key::Home => Some(Self::First),
            Key::End => Some(Self::Last),
            _ => None,
        }
    }

    /// Where the step lands among `len` items from `from`; `None` past an edge when not wrapping.
    pub fn apply(self, from: usize, len: usize, wrap: bool) -> Option<usize> {
        if len == 0 {
            return None;
        }
        match self {
            Self::First => Some(0),
            Self::Last => Some(len - 1),
            Self::Next if from + 1 < len => Some(from + 1),
            Self::Prev if from > 0 => Some(from - 1),
            Self::Next => wrap.then_some(0),
            Self::Prev => wrap.then_some(len - 1),
        }
    }
}

/// What a roving row remembers between view passes: the control used last. Keep one per row in
/// the window state.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct RovingState {
    active: Option<String>,
}

impl RovingState {
    /// The key of the control used last, if any.
    pub fn active(&self) -> Option<&str> {
        self.active.as_deref()
    }

    /// Makes `key` the row's stop (focus went there some other way).
    pub fn set_active(&mut self, key: impl Into<String>) {
        self.active = Some(key.into());
    }
}

/// One row's roving focus for a view pass: hand it to each control of the row.
pub struct Roving<S> {
    active: Option<String>,
    lens: fn(&mut S) -> &mut RovingState,
}

impl<S> Clone for Roving<S> {
    fn clone(&self) -> Self {
        Self {
            active: self.active.clone(),
            lens: self.lens,
        }
    }
}

impl<S: 'static> Roving<S> {
    /// The row as `state` remembers it; `lens` finds that state in the window's.
    pub fn new(state: &RovingState, lens: fn(&mut S) -> &mut RovingState) -> Self {
        Self {
            active: state.active.clone(),
            lens,
        }
    }

    /// Whether `key` is the row's remembered stop.
    pub fn is_stop(&self, key: &str) -> bool {
        self.active.as_deref() == Some(key)
    }

    /// Joins `el` (a focusable control keyed `key`) to the row: it is the row's Tab stop when it
    /// was used last, and taking focus makes it so.
    pub fn item(&self, key: &str, el: El) -> El {
        let lens = self.lens;
        let owned = key.to_string();
        el.focus_selected(self.is_stop(key))
            .chain_on_focus_change(move |s: &mut S, focused, _| {
                if focused {
                    lens(s).active = Some(owned.clone());
                }
            })
    }
}

/// Makes `el` a roving row: its focusable descendants are one Tab stop, the arrows, Home and End
/// move between them.
pub fn roving_row(el: El) -> El {
    el.focus_group()
}
