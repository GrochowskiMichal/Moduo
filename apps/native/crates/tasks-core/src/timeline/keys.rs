//! The Timeline's keys (`timeline-keys.ts`, TV-TL1/TL2, keymap.md "Timeline") as a pure map from
//! a keydown to an action. Modified keys belong to the app or the OS.

/// What a key asks the Timeline to do.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum TimelineKeyAction {
    Next,
    Prev,
    Fold,
    Unfold,
    Open,
    Toggle,
    Today,
    ZoomIn,
    ZoomOut,
    NameColumn,
    Clear,
    ShiftEarlier,
    ShiftLater,
    ShiftEarlierWeek,
    ShiftLaterWeek,
    Date,
    ClearDate,
    Fit,
    ExtendNext,
    ExtendPrev,
    SelectAll,
    Late,
}

/// A keydown, as the web's `KeyboardEvent` reads it (`key` is the logical key, `code` the physical).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TimelineKey<'a> {
    pub key: &'a str,
    pub code: &'a str,
    pub meta: bool,
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
}

/// How many days a ⌥ arrow moves a date (⇧ a week), signed; 0 when it isn't one.
pub fn shift_days_of(action: TimelineKeyAction) -> i64 {
    match action {
        TimelineKeyAction::ShiftEarlier => -1,
        TimelineKeyAction::ShiftLater => 1,
        TimelineKeyAction::ShiftEarlierWeek => -7,
        TimelineKeyAction::ShiftLaterWeek => 7,
        _ => 0,
    }
}

/// The Timeline action a keydown asks for, or None when the key isn't the view's.
pub fn timeline_key_action(e: &TimelineKey) -> Option<TimelineKeyAction> {
    use TimelineKeyAction as A;
    if e.alt && !e.meta && !e.ctrl {
        return match e.key {
            "ArrowLeft" => Some(if e.shift {
                A::ShiftEarlierWeek
            } else {
                A::ShiftEarlier
            }),
            "ArrowRight" => Some(if e.shift {
                A::ShiftLaterWeek
            } else {
                A::ShiftLater
            }),
            _ => None,
        };
    }
    if (e.meta || e.ctrl) && !e.alt && !e.shift {
        return matches!(e.key, "a" | "A").then_some(A::SelectAll);
    }
    if e.meta || e.ctrl || e.alt {
        return None;
    }
    if e.shift {
        if e.code == "BracketLeft" {
            return Some(A::NameColumn);
        }
        match e.key {
            "D" | "d" => return Some(A::ClearDate),
            "T" | "t" => return Some(A::Fit),
            "L" | "l" => return Some(A::Late),
            _ => {}
        }
    }
    let unshifted = |a| (!e.shift).then_some(a);
    match e.key {
        "ArrowDown" => Some(if e.shift { A::ExtendNext } else { A::Next }),
        "ArrowUp" => Some(if e.shift { A::ExtendPrev } else { A::Prev }),
        "j" | "J" => unshifted(A::Next),
        "k" | "K" => unshifted(A::Prev),
        "ArrowLeft" => unshifted(A::Fold),
        "ArrowRight" => unshifted(A::Unfold),
        "Enter" => unshifted(A::Open),
        " " => unshifted(A::Toggle),
        "t" => Some(A::Today),
        "d" => Some(A::Date),
        "-" | "_" => Some(A::ZoomOut),
        "=" | "+" => Some(A::ZoomIn),
        "Escape" => Some(A::Clear),
        _ => None,
    }
}

/// Where a keydown came from (the DOM's target, as the native shell names it).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KeyTarget {
    Input,
    TextArea,
    Select,
    ContentEditable,
    Other,
}

/// Whether a keydown came from somewhere that keeps its own keys (a field, an editor).
pub fn is_typing_target(target: Option<KeyTarget>) -> bool {
    matches!(
        target,
        Some(
            KeyTarget::Input | KeyTarget::TextArea | KeyTarget::Select | KeyTarget::ContentEditable
        )
    )
}
