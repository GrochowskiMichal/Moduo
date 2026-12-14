//! The date menus late in the evening: "Later today" needs an hour that still fits in the day.
//! A 22:xx session slot used to end at 24:00, and `Date::at` panics on that (the app crashed
//! on opening a task after 10 pm).

use crate::list_support;

use jiff::civil::date;
use jiff::tz::TimeZone;
use list_support::*;
use moduo_tasks_ui::date_pickers::{add_session_menu, schedule_menu};
use moduo_tasks_ui::words::Clock;

fn at(hour: i8, minute: i8) -> Clock {
    Clock {
        now: date(2026, 12, 8)
            .at(hour, minute, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: false,
    }
}

#[test]
fn the_session_menu_drops_later_today_once_it_no_longer_fits() {
    let t = task(0);
    // 21:30: 22:00-23:00 still fits.
    assert!(add_session_menu(&t, &at(21, 30))
        .find("session-add-later-today")
        .is_some());
    // 22:30 and 23:30: the slot would end at or after midnight, so only Tomorrow is offered.
    for (h, m) in [(22, 30), (23, 30), (23, 59)] {
        let menu = add_session_menu(&t, &at(h, m));
        assert!(
            menu.find("session-add-later-today").is_none(),
            "{h}:{m} offers no later-today slot"
        );
        assert!(menu.find("session-add-tomorrow").is_some());
    }
}

#[test]
fn the_schedule_menu_builds_late_at_night() {
    let t = task(0);
    for (h, m) in [(22, 30), (23, 0), (23, 59)] {
        assert!(schedule_menu(&t, &at(h, m))
            .find("schedule-tomorrow")
            .is_some());
    }
}
