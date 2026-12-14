//! NV-12 follow-up contract: a comment's time reads on the person's clock the way the web decides it
//! (`time-region.ts`): the saved hour cycle when there is one, else the device's locale; the
//! Tasks clock (`words::clock()`) follows the app's time region, never a fixed 24 hours.

use moduo_ui::gpui::{self, TestAppContext};
use moduo_ui::region::{hour12_for_locale, resolve_hour12, set_time_region, TimeRegion};

#[test]
fn the_device_clock_follows_the_locale_as_intl_does() {
    assert!(hour12_for_locale("en_US"));
    assert!(hour12_for_locale("en-US"));
    assert!(hour12_for_locale("en_AU"));
    assert!(!hour12_for_locale("en_GB"));
    assert!(!hour12_for_locale("pl_PL"));
    assert!(!hour12_for_locale("de-DE"));
    // macOS writes a region override after the language (`en_US@rg=plzzzz`): the region wins.
    assert!(!hour12_for_locale("en_US@rg=plzzzz"));
}

#[test]
fn a_saved_hour_cycle_wins_over_the_device() {
    assert!(resolve_hour12(Some("h12"), false));
    assert!(!resolve_hour12(Some("h23"), true));
    assert!(resolve_hour12(None, true));
    assert!(!resolve_hour12(None, false));
}

#[gpui::test]
fn the_tasks_clock_reads_the_time_region(cx: &mut TestAppContext) {
    cx.update(|cx| {
        set_time_region(
            cx,
            TimeRegion {
                hour12: true,
                ..TimeRegion::default()
            },
        )
    });
    assert!(moduo_tasks_ui::words::clock().hour12);
    cx.update(|cx| {
        set_time_region(
            cx,
            TimeRegion {
                hour12: false,
                ..TimeRegion::default()
            },
        )
    });
    assert!(!moduo_tasks_ui::words::clock().hour12);
}
