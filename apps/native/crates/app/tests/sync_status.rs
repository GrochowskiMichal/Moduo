//! NT-8 · AC18: the top bar's sync status, its wording and its order (`apps/app/src/components/app/
//! sync-status.tsx`, which has no test of its own): nothing while all is sent; offline first; then
//! a copy that couldn't be refreshed; then what is being sent.
//!
//! The trap: a copy that couldn't be refreshed must never read as live, and offline wins over it.

use moduo_app::sync_status::{status_of, waiting_label, Glyph, SyncInput};

fn input(offline: bool, pending: usize, sync_error: Option<&str>) -> SyncInput {
    SyncInput {
        offline,
        pending,
        sync_error: sync_error.map(str::to_string),
    }
}

#[test]
fn the_five_states_in_order() {
    // 1. All sent: nothing shows.
    assert_eq!(status_of(&input(false, 0, None)), None);

    // 2. Offline, nothing waiting.
    let s = status_of(&input(true, 0, None)).unwrap();
    assert_eq!(s.words, "Offline");
    assert_eq!(s.glyph, Glyph::CloudOff);
    assert_eq!(
        s.tip,
        "You're offline. Tasks show the copy on this device; captures and check-offs sync when you're back."
    );
    assert!(!s.retry);

    // 3. Offline with writes waiting: offline first, even over a copy that couldn't refresh.
    let s = status_of(&input(true, 2, Some("JWT expired"))).unwrap();
    assert_eq!(s.words, "Offline · 2 waiting to sync");
    assert_eq!(s.glyph, Glyph::CloudOff);
    assert!(!s.retry);

    // 4. Online, the copy couldn't be refreshed: never shown as if it were live.
    let s = status_of(&input(false, 2, Some("JWT expired"))).unwrap();
    assert_eq!(s.words, "Not up to date");
    assert_eq!(
        s.tip,
        "Tasks couldn't refresh (JWT expired). Click to try again."
    );
    assert_eq!(s.glyph, Glyph::CloudOff);
    assert!(s.retry);

    // 5. Online, sending what waited.
    let s = status_of(&input(false, 2, None)).unwrap();
    assert_eq!(s.words, "2 waiting to sync");
    assert_eq!(s.tip, "Sending what you did offline.");
    assert_eq!(s.glyph, Glyph::Syncing);
    assert!(!s.retry);
    // The words and the label say it in full.
    assert_eq!(
        s.label(),
        "2 waiting to sync. Sending what you did offline."
    );

    assert_eq!(waiting_label(1), "1 waiting to sync");
}
