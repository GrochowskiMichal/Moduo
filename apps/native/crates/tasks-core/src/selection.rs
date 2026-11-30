//! The selection model and the cursor's backstop (`selection.ts`, TV-U12; MOD-122, MOD-124), pure.
//! Views hand in their visible order, so a range is what the person sees; the multi-selection
//! (NT-31) rides apart from the cursor.
//!
//! The traps this file exists for:
//!   - **The cursor has one owner** (`PlanState`). Views report a gesture; these functions are what
//!     the owner and every view agree on, so the List and the page never pick differently (the React
//!     app had two owners and React #185).
//!   - **The backstop never picks a row the List hides**, and with no row shown it picks nothing,
//!     which the List leaves alone too: the two settle on one choice.
//!   - **The backstop is opt-in per view**: Timeline and Focus may keep nothing selected.

/// The selected tasks besides the cursor, while two or more are; empty otherwise. `ids` keeps
/// insertion order (a `Set` in TS), so "the one left" is never a hash's whim.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TaskSelection {
    pub ids: Vec<String>,
    /// Where a ⇧-click or ⇧↑↓ range starts.
    pub anchor: Option<String>,
}

/// What a click asks for: ⇧ (a range) or ⌘/Ctrl (one more or one less).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SelectMods {
    pub range: bool,
    pub toggle: bool,
}

pub const PLAIN_SELECT: SelectMods = SelectMods {
    range: false,
    toggle: false,
};

/// The modifiers of a click or key, as a selection reads them.
pub fn select_mods_of(shift: bool, meta: bool, ctrl: bool) -> SelectMods {
    SelectMods {
        range: shift,
        toggle: meta || ctrl,
    }
}

pub fn is_multi(selection: &TaskSelection) -> bool {
    selection.ids.len() >= 2
}

/// A selection and where the cursor goes with it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SelectResult {
    pub selection: TaskSelection,
    pub cursor: Option<String>,
}

fn single(id: Option<String>) -> SelectResult {
    SelectResult {
        selection: TaskSelection {
            ids: Vec::new(),
            anchor: id.clone(),
        },
        cursor: id,
    }
}

fn index_of<S: AsRef<str>>(order: &[S], id: &str) -> Option<usize> {
    order.iter().position(|s| s.as_ref() == id)
}

fn owned<S: AsRef<str>>(s: &[S]) -> Vec<String> {
    s.iter().map(|x| x.as_ref().to_string()).collect()
}

/// The tasks from `from` to `to` in the view's order, both ends included.
fn range_of<S: AsRef<str>>(order: &[S], from: &str, to: &str) -> Vec<String> {
    match (index_of(order, from), index_of(order, to)) {
        (Some(a), Some(b)) if a <= b => owned(&order[a..=b]),
        (Some(a), Some(b)) => owned(&order[b..=a]),
        _ => vec![to.to_string()],
    }
}

fn last_in_order<S: AsRef<str>>(ids: &[String], order: &[S]) -> Option<String> {
    order
        .iter()
        .rev()
        .find(|o| ids.iter().any(|i| i == o.as_ref()))
        .map(|o| o.as_ref().to_string())
        .or_else(|| ids.last().cloned())
}

/// A click on `id` (with ⇧ or ⌘), against the view's visible order. ⌘ wins over ⇧.
pub fn select_with<S: AsRef<str>>(
    selection: &TaskSelection,
    cursor: Option<&str>,
    id: &str,
    mods: SelectMods,
    order: &[S],
) -> SelectResult {
    if mods.toggle {
        let mut ids: Vec<String> = if !selection.ids.is_empty() {
            selection.ids.clone()
        } else {
            cursor.map(|c| vec![c.to_string()]).unwrap_or_default()
        };
        if let Some(at) = ids.iter().position(|i| i == id) {
            ids.remove(at);
        } else {
            ids.push(id.to_string());
        }
        if ids.len() < 2 {
            return single(Some(
                ids.into_iter().next().unwrap_or_else(|| id.to_string()),
            ));
        }
        // Adding moves the cursor there; taking one out leaves it on another one.
        let next = if ids.iter().any(|i| i == id) {
            Some(id.to_string())
        } else if let Some(c) = cursor.filter(|c| ids.iter().any(|i| i == c)) {
            Some(c.to_string())
        } else {
            last_in_order(&ids, order)
        };
        return SelectResult {
            selection: TaskSelection {
                ids,
                anchor: Some(id.to_string()),
            },
            cursor: next,
        };
    }
    if mods.range {
        // A range starts at the anchor of a set already made, else at the cursor.
        let from = (!selection.ids.is_empty())
            .then(|| selection.anchor.clone())
            .flatten()
            .or_else(|| cursor.map(str::to_string))
            .unwrap_or_else(|| id.to_string());
        let ids = range_of(order, &from, id);
        if ids.len() < 2 {
            return single(Some(id.to_string()));
        }
        return SelectResult {
            selection: TaskSelection {
                ids,
                anchor: Some(from),
            },
            cursor: Some(id.to_string()),
        };
    }
    single(Some(id.to_string()))
}

/// ⇧↑ / ⇧↓: the range to the task above or below the cursor.
pub fn extend_selection<S: AsRef<str>>(
    selection: &TaskSelection,
    cursor: Option<&str>,
    step: i32,
    order: &[S],
) -> Option<SelectResult> {
    let at = index_of(order, cursor?)?;
    let next = order.get(at.checked_add_signed(step as isize)?)?;
    Some(select_with(
        selection,
        cursor,
        next.as_ref(),
        SelectMods {
            range: true,
            toggle: false,
        },
        order,
    ))
}

/// ⌘A: every task the view shows. The cursor stays when it's among them.
pub fn select_all<S: AsRef<str>>(cursor: Option<&str>, order: &[S]) -> Option<SelectResult> {
    if order.len() < 2 {
        return None;
    }
    let first = order[0].as_ref().to_string();
    let keep = cursor
        .filter(|c| index_of(order, c).is_some())
        .map(str::to_string)
        .unwrap_or_else(|| first.clone());
    Some(SelectResult {
        selection: TaskSelection {
            ids: owned(order),
            anchor: Some(first),
        },
        cursor: Some(keep),
    })
}

/// Drop the tasks that left: one left alone is the cursor again. `None` when nothing changed.
pub fn prune_selection<S: AsRef<str>>(
    selection: &TaskSelection,
    cursor: Option<&str>,
    keep: impl Fn(&str) -> bool,
    order: &[S],
) -> Option<SelectResult> {
    if selection.ids.is_empty() {
        return None;
    }
    let ids: Vec<String> = selection.ids.iter().filter(|i| keep(i)).cloned().collect();
    if ids.len() == selection.ids.len() {
        return None;
    }
    if ids.len() >= 2 {
        let next = match cursor.filter(|c| ids.iter().any(|i| i == c)) {
            Some(c) => Some(c.to_string()),
            None => last_in_order(&ids, order),
        };
        return Some(SelectResult {
            selection: TaskSelection {
                ids,
                anchor: selection.anchor.clone(),
            },
            cursor: next,
        });
    }
    let left = ids.into_iter().next();
    Some(single(match cursor.filter(|c| keep(c)) {
        Some(c) => Some(c.to_string()),
        None => left,
    }))
}

/// The selected ids in the view's order; any it doesn't show come last.
pub fn in_view_order<S: AsRef<str>>(ids: &[String], order: &[S]) -> Vec<String> {
    let mut shown: Vec<String> = order
        .iter()
        .filter(|o| ids.iter().any(|i| i == o.as_ref()))
        .map(|o| o.as_ref().to_string())
        .collect();
    if shown.len() == ids.len() {
        return shown;
    }
    let rest: Vec<String> = ids.iter().filter(|i| !shown.contains(i)).cloned().collect();
    shown.extend(rest);
    shown
}

// ── the cursor ───────────────────────────────────────────────────────────────

/// ↓ j (`delta` 1) and ↑ k (-1) (`task-list-view.tsx` :1069): no cursor, or one the view doesn't
/// show, lands on the first row; a step stops at either end. `None` only with no rows.
pub fn step_cursor<S: AsRef<str>>(cursor: Option<&str>, delta: i32, order: &[S]) -> Option<String> {
    if order.is_empty() {
        return None;
    }
    let at = match cursor.and_then(|c| index_of(order, c)) {
        None => 0,
        Some(i) => (i as i64 + delta as i64).clamp(0, order.len() as i64 - 1) as usize,
    };
    Some(order[at].as_ref().to_string())
}

/// AC9: the selected task left the list. The row after it in the old order that the list still
/// shows, else the nearest one before it; `None` when none is left or it was never shown.
pub fn neighbour_pick<S: AsRef<str>, T: AsRef<str>>(
    gone: &str,
    before: &[S],
    now: &[T],
) -> Option<String> {
    let at = index_of(before, gone)?;
    let shown = |s: &S| index_of(now, s.as_ref()).is_some();
    before[at + 1..]
        .iter()
        .find(|s| shown(s))
        .or_else(|| before[..at].iter().rev().find(|s| shown(s)))
        .map(|s| s.as_ref().to_string())
}

// ── the cursor's backstop (the page's "keep the selection valid") ────────────

/// What the backstop reads.
pub struct BackstopInput<'a> {
    pub selected_id: Option<&'a str>,
    /// The selected task's parent, when it has one.
    pub selected_parent_id: Option<&'a str>,
    pub in_scope: &'a dyn Fn(&str) -> bool,
    /// While the List is in the centre: the task ids of its rows, in order.
    pub list_order: Option<&'a [&'a str]>,
    /// The scope's first task Display doesn't hide.
    pub first_in_scope: Option<&'a str>,
}

/// The task to select when the one selected left the scope or nothing is: `None` leaves the
/// selection as it is (TS `undefined`), `Some(None)` selects nothing (TS `null`). A subtask whose
/// parent is in scope stays. While the List is in the centre the pick is the first row it shows.
pub fn backstop_pick(input: &BackstopInput<'_>) -> Option<Option<String>> {
    let in_scope = input.in_scope;
    if input.selected_id.is_some_and(in_scope) || input.selected_parent_id.is_some_and(in_scope) {
        return None;
    }
    let pick = match input.list_order {
        Some(order) => order.iter().copied().find(|id| in_scope(id)),
        None => input.first_in_scope,
    };
    if pick == input.selected_id {
        return None;
    }
    Some(pick.map(str::to_string))
}
