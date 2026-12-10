//! Hand off (W on the Now card; `focus-hand-off.tsx`, old `focus_hand_off.rs`): the task waits on
//! someone or something, with an optional check-back (one of my reminders) and a note of where I
//! left off (a comment). Two steps, both on the keyboard: pick who or what (⏎), then ⏎ hands it off.
//!
//! The traps:
//!   - **It reports, the app writes**: Hand off pushes `TasksIntent::HandOff` (the waiting mark and
//!     its check-back, one command, one Undo) and the note as a `TaskEdit::PostComment`.
//!   - **The check-back is optional** (None by default); its time is read when you hand off.
//!   - **People to wait on need the workspace's members**, which the native app doesn't read yet:
//!     only "Something else" (what you type) is offered.

use jiff::civil::Weekday;
use jiff::{SignedDuration, Timestamp, ZonedDateTime};
use moduo_ui::rune::TextEdit;

/// The check-back choices (value, label): none by default.
pub const CHECK_BACKS: [(&str, &str); 5] = [
    ("none", "None"),
    ("30m", "30m"),
    ("2h", "2h"),
    ("tomorrow", "Tomorrow"),
    ("week", "Next week"),
];

/// The form's words.
pub const INTRO: &str = "Keep it going while you wait: it moves to In flight";
pub const QUERY_PLACEHOLDER: &str = "Waiting on…";
pub const NOTE_PLACEHOLDER: &str = "Where you left off (optional)";
pub const TYPE_HINT: &str = "Type what you’re waiting on.";

/// Element keys the form's fields carry (focus moves to them).
pub const QUERY_KEY: &str = "hand-off/query";
pub const NOTE_KEY: &str = "hand-off/note";

/// When a check-back lands (`checkBackAt`): in half an hour, in two hours, tomorrow at 9:00, or at
/// 9:00 on the first day of next week.
pub fn check_back_at(
    choice: &str,
    now: &ZonedDateTime,
    week_starts_on: Weekday,
) -> Option<Timestamp> {
    match choice {
        "30m" => {
            return now
                .timestamp()
                .checked_add(SignedDuration::from_mins(30))
                .ok()
        }
        "2h" => {
            return now
                .timestamp()
                .checked_add(SignedDuration::from_hours(2))
                .ok()
        }
        "tomorrow" | "week" => {}
        _ => return None,
    }
    let tomorrow = now.date().tomorrow().ok()?;
    let day = if choice == "week" {
        let ahead = (i16::from(week_starts_on.to_monday_zero_offset())
            - i16::from(tomorrow.weekday().to_monday_zero_offset())
            + 7)
            % 7;
        tomorrow.checked_add(jiff::Span::new().days(ahead)).ok()?
    } else {
        tomorrow
    };
    day.at(9, 0, 0, 0)
        .to_zoned_datetime(now.time_zone().clone())
        .ok()
        .map(|z| z.timestamp())
}

/// The open form (the old `HandOffForm` entity): the task, the two drafts, the step and the
/// check-back. `FocusState` runs its operations (`hand_off_*`).
#[derive(Clone, Default)]
pub struct HandOffForm {
    pub task_id: String,
    /// Who or what (step one).
    pub query: TextEdit,
    /// Where I left off (step two).
    pub note: TextEdit,
    /// The chosen target: None while picking.
    pub target: Option<String>,
    /// A `CHECK_BACKS` value.
    pub check_back: String,
}

impl HandOffForm {
    pub fn new(task_id: &str) -> Self {
        Self {
            task_id: task_id.into(),
            check_back: "none".into(),
            ..Self::default()
        }
    }

    /// What's typed in the query, trimmed (step one offers it as "Something else").
    pub fn typed(&self) -> String {
        self.query.text.trim().to_string()
    }

    /// The field that takes the keyboard on this step.
    pub fn field_key(&self) -> &'static str {
        if self.target.is_some() {
            NOTE_KEY
        } else {
            QUERY_KEY
        }
    }

    /// "Waiting on <target>".
    pub fn target_label(&self) -> Option<String> {
        self.target.as_ref().map(|t| format!("Waiting on {t}"))
    }
}
