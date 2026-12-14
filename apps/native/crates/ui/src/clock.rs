//! Now, for every view: the wall clock, or the instant a parity capture froze it (NV-3,
//! `MODUO_NOW` and `MODUO_TZ`), so relative dates ("Today", "in 3 days") never drift between runs.

use std::sync::OnceLock;

use jiff::ZonedDateTime;

static FROZEN: OnceLock<ZonedDateTime> = OnceLock::new();

/// Stops the clock at `now` for the rest of the process. Once: a later call changes nothing and
/// says so.
pub fn freeze(now: ZonedDateTime) -> bool {
    FROZEN.set(now).is_ok()
}

/// Whether the clock is frozen.
pub fn is_frozen() -> bool {
    FROZEN.get().is_some()
}

/// Now in the device's zone, or the frozen instant in its own zone.
pub fn now() -> ZonedDateTime {
    FROZEN.get().cloned().unwrap_or_else(ZonedDateTime::now)
}
