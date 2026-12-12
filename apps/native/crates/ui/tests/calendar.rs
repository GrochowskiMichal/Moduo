//! NF-20 Calendar: the week starts on the region's day; arrows move by day and week, PageUp and
//! PageDown by month, Enter picks.

use moduo_ui::civil::{date, Date};
use moduo_ui::primitives::{Calendar, CalendarState};
use moduo_ui::region::{set_time_region, TimeRegion};
use moduo_ui::rune::{col, Cx, El, Env, Key, KeyEvent, Mods, Runtime};

#[derive(Default)]
struct State {
    cal: CalendarState,
    picked: Option<Date>,
}

fn view(s: &State, _: &mut Cx<State>) -> El {
    col().child(
        Calendar::new("cal", Some(date(2026, 11, 18)), &s.cal, |s: &mut State| {
            &mut s.cal
        })
        .today(date(2026, 11, 28))
        .on_select(|s: &mut State, d, _| s.picked = Some(d))
        .build(),
    )
}

fn mount(week_start: u8) -> Runtime<State> {
    set_time_region(TimeRegion {
        week_start,
        ..TimeRegion::default()
    });
    let mut rt = Runtime::new(State::default(), view, (400.0, 400.0), Env::new(true, 2.0));
    rt.frame(0.0);
    rt
}

fn label(rt: &Runtime<State>, key: &str) -> Option<String> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
        .and_then(|e| e.label)
}

fn press(rt: &mut Runtime<State>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
}

#[test]
fn the_week_starts_on_the_regions_day() {
    let mut rt = mount(1);
    assert_eq!(
        label(&rt, "cal-wd-0").as_deref(),
        Some("Mo"),
        "Monday first"
    );
    assert_eq!(label(&rt, "cal-wd-6").as_deref(), Some("Su"));
    // November 2026 starts on a Sunday: a Monday grid opens on Oct 26.
    assert_eq!(
        label(&rt, "cal-cell-0").as_deref(),
        Some("Monday, October 26, 2026")
    );

    set_time_region(TimeRegion {
        week_start: 0,
        ..TimeRegion::default()
    });
    rt.invalidate();
    rt.frame(1.0 / 60.0);
    assert_eq!(
        label(&rt, "cal-wd-0").as_deref(),
        Some("Su"),
        "Sunday first"
    );
    assert_eq!(
        label(&rt, "cal-cell-0").as_deref(),
        Some("Sunday, November 1, 2026")
    );
}

#[test]
fn arrows_move_by_day_and_week_page_keys_by_month() {
    let mut rt = mount(1);
    // Focus the grid without picking a day: a press on its caption.
    rt.click("cal-caption");
    rt.frame(1.0 / 60.0);
    assert!(rt.state.cal.focused, "a press inside focuses the grid");
    // From the selected Nov 18: → +1, ↓ +7, ↓ +7, ← -1 … then Enter.
    for key in [Key::Right, Key::Down, Key::Down, Key::Left] {
        press(&mut rt, key);
    }
    press(&mut rt, Key::Enter);
    assert_eq!(rt.state.picked, Some(date(2026, 12, 2)), "18 +1 +7 +7 -1");
    press(&mut rt, Key::Up);
    press(&mut rt, Key::Enter);
    assert_eq!(rt.state.picked, Some(date(2026, 11, 25)));

    press(&mut rt, Key::PageDown);
    assert_eq!(
        label(&rt, "cal-caption").as_deref(),
        Some("December 2026"),
        "PageDown shows the next month"
    );
    press(&mut rt, Key::Enter);
    assert_eq!(
        rt.state.picked,
        Some(date(2026, 12, 25)),
        "on the same day of it"
    );
    press(&mut rt, Key::PageUp);
    press(&mut rt, Key::PageUp);
    assert_eq!(label(&rt, "cal-caption").as_deref(), Some("October 2026"));
}

#[test]
fn home_and_end_go_to_the_weeks_ends_and_a_press_picks() {
    let mut rt = mount(1);
    rt.click("cal-caption");
    rt.frame(1.0 / 60.0);
    press(&mut rt, Key::Home);
    press(&mut rt, Key::Enter);
    assert_eq!(
        rt.state.picked,
        Some(date(2026, 11, 16)),
        "Monday of the week"
    );
    press(&mut rt, Key::End);
    press(&mut rt, Key::Enter);
    assert_eq!(rt.state.picked, Some(date(2026, 11, 22)), "its Sunday");

    rt.click("cal-next");
    rt.frame(1.0 / 60.0);
    assert_eq!(label(&rt, "cal-caption").as_deref(), Some("December 2026"));
    // Dec 2026 on a Monday grid opens on Nov 30: cell 1 is Dec 1.
    rt.click("cal-cell-1");
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.picked, Some(date(2026, 12, 1)));
}
