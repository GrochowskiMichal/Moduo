//! Roving focus (`toolbar.tsx` `useRovingFocus`): a row of controls that is one Tab stop. The
//! stop is the control used last (the first one until then); the arrows move between the controls,
//! Home and End jump. A control that roves itself (a segmented control) is one stop and keeps its
//! own arrows until it reaches its edge.
//!
//! GPUI has no DOM to query, so each control joins the row while it renders: `Roving::join` records
//! its focus handle in render order and says whether it is the row's Tab stop.

use gpui_kit::{App, Entity, FocusHandle, Window};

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
    pub fn from_key(key: &str) -> Option<Self> {
        match key {
            "left" => Some(Self::Prev),
            "right" => Some(Self::Next),
            "home" => Some(Self::First),
            "end" => Some(Self::Last),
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

#[derive(Default)]
pub struct RovingState {
    /// This frame's controls, in render order.
    order: Vec<FocusHandle>,
    /// The last frame's, for keys and focus between frames.
    last: Vec<FocusHandle>,
    active: Option<FocusHandle>,
}

/// One row's roving focus; clone it into each control of the row.
#[derive(Clone)]
pub struct Roving(Entity<RovingState>);

impl Roving {
    pub(crate) fn new(state: Entity<RovingState>) -> Self {
        Self(state)
    }

    /// Starts a frame: the controls rendered last time become the row, and whichever holds focus
    /// becomes the stop. A stop that left the row falls back to the first control.
    pub(crate) fn begin(&self, window: &Window, cx: &mut App) {
        let row = self.0.update(cx, |s, _| {
            let order = std::mem::take(&mut s.order);
            if !order.is_empty() {
                s.last = order;
            }
            s.last.clone()
        });
        let focused = row.iter().find(|h| h.contains_focused(window, cx)).cloned();
        self.0.update(cx, |s, _| {
            if focused.is_some() {
                s.active = focused;
            } else if s.active.as_ref().is_some_and(|a| !s.last.contains(a)) {
                s.active = None;
            }
        });
    }

    /// Joins the row while rendering; true when this control is the row's Tab stop.
    pub fn join(&self, handle: &FocusHandle, cx: &mut App) -> bool {
        self.0.update(cx, |s, _| {
            let first = s.order.is_empty();
            if !s.order.contains(handle) {
                s.order.push(handle.clone());
            }
            match &s.active {
                Some(a) => a == handle,
                None => first,
            }
        })
    }

    /// Moves focus along the row from the control holding it. False when focus is not in the row
    /// or the step leaves it unchanged.
    pub(crate) fn step(&self, step: Step, window: &mut Window, cx: &mut App) -> bool {
        let row = {
            let s = self.0.read(cx);
            if s.order.is_empty() {
                s.last.clone()
            } else {
                s.order.clone()
            }
        };
        let Some(from) = row.iter().position(|h| h.contains_focused(window, cx)) else {
            return false;
        };
        let Some(to) = step.apply(from, row.len(), true) else {
            return false;
        };
        let target = row[to].clone();
        self.0.update(cx, |s, _| s.active = Some(target.clone()));
        target.focus(window, cx);
        window.refresh();
        true
    }
}
