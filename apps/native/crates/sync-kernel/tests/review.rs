//! NT-3 review: a damaged stamp reads as unreadable instead of panicking (a cursor read back from a
//! broken device copy must not crash every launch), and tracking a store twice counts it once.

use moduo_sync_kernel::stamps::timestamp_micros;

fn parse_stamp(s: &str) -> Option<i64> {
    timestamp_micros(Some(s))
}

#[test]
fn damaged_stamps_are_unreadable_never_a_panic() {
    for s in [
        "2026-10-08T25:00:00Z",
        "2026-10-08T23:61:00Z",
        "2026-10-08T23:59:60Z",
        "2026-10-08T20:05:2\u{e9}",
        "2026-10-08T20:05:25+0\u{e9}0",
        "2026-02-30T10:00:00Z",
    ] {
        assert_eq!(parse_stamp(s), None, "{s}");
    }
    assert!(parse_stamp("2026-10-08T20:05:25.123456+00:00").is_some());
}
