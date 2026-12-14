//! NT-10 review: an `UNTIL` without its `Z`, or a bare date, reads as UTC (as the server's
//! `tasks__rrule_next_in` does) instead of making the rule unreadable.

use jiff::Timestamp;
use moduo_tasks_core::repeat::recurrence::{occurrence_after, RecurrenceRule};

fn rule(rrule: &str) -> RecurrenceRule {
    serde_json::from_value(serde_json::json!({"rrule": rrule, "dtstart": "2026-12-10T09:00:00Z"}))
        .unwrap()
}

fn at(s: &str) -> Timestamp {
    s.parse().unwrap()
}

#[test]
fn until_without_z_reads_as_utc() {
    for zone in ["UTC", "Europe/Warsaw", "America/Los_Angeles"] {
        let r = rule("FREQ=DAILY;UNTIL=20261215T235959");
        assert!(
            occurrence_after(&r, at("2026-12-12T12:00:00Z"), None, zone).is_some(),
            "{zone}"
        );
        assert!(
            occurrence_after(&r, at("2026-12-16T12:00:00Z"), None, zone).is_none(),
            "{zone}"
        );
        let with_z = rule("FREQ=DAILY;UNTIL=20261215T235959Z");
        assert_eq!(
            occurrence_after(&r, at("2026-12-12T12:00:00Z"), None, zone),
            occurrence_after(&with_z, at("2026-12-12T12:00:00Z"), None, zone),
            "{zone}"
        );
    }
}

#[test]
fn a_bare_until_date_still_repeats() {
    let r = rule("FREQ=DAILY;UNTIL=20261215");
    assert!(occurrence_after(&r, at("2026-12-12T12:00:00Z"), None, "UTC").is_some());
}
