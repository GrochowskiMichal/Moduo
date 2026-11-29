//! NF-20 Calendar: the week starts on the region's day; arrows move by day and week, PageUp and
//! PageDown by month, Enter picks.

use std::cell::Cell;
use std::rc::Rc;

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::civil::{date, Date};
use moduo_ui::gpui::{self, div, prelude::*, Context, TestAppContext, Window};
use moduo_ui::primitives::Calendar;
use moduo_ui::region::{set_time_region, TimeRegion};

struct Harness {
    picked: Rc<Cell<Option<Date>>>,
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let picked = self.picked.clone();
        div().child(
            Calendar::new("cal", Some(date(2026, 11, 18)))
                .today(date(2026, 11, 28))
                .on_select(move |d, window, _| {
                    picked.set(Some(d));
                    window.refresh();
                }),
        )
    }
}

fn mount(cx: &mut TestAppContext, week_start: u8) -> (AnyWindowHandle, Rc<Cell<Option<Date>>>) {
    cx.update(moduo_ui::init);
    cx.update(|cx| {
        set_time_region(
            cx,
            TimeRegion {
                week_start,
                ..TimeRegion::default()
            },
        )
    });
    let picked = Rc::new(Cell::new(None));
    let p = picked.clone();
    let window = cx.add_window(move |_, _| Harness { picked: p });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    (window.into(), picked)
}

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> Option<String> {
    cx.update_window(h, move |_, window, cx| {
        window.render_frame(cx);
        window.find(id).label().map(|l| l.to_string())
    })
    .unwrap()
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, window, cx| f(window, cx)).unwrap();
    cx.run_until_parked();
}

#[gpui::test]
fn the_week_starts_on_the_regions_day(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, 1);
    assert_eq!(
        label(cx, h, "cal-wd-0").as_deref(),
        Some("Mo"),
        "Monday first"
    );
    assert_eq!(label(cx, h, "cal-wd-6").as_deref(), Some("Su"));
    // November 2026 starts on a Sunday: a Monday grid opens on Oct 26.
    assert_eq!(
        label(cx, h, "cal-cell-0").as_deref(),
        Some("Monday, October 26, 2026")
    );

    cx.update(|cx| {
        set_time_region(
            cx,
            TimeRegion {
                week_start: 0,
                ..TimeRegion::default()
            },
        )
    });
    cx.run_until_parked();
    assert_eq!(
        label(cx, h, "cal-wd-0").as_deref(),
        Some("Su"),
        "Sunday first"
    );
    assert_eq!(
        label(cx, h, "cal-cell-0").as_deref(),
        Some("Sunday, November 1, 2026")
    );
}

#[gpui::test]
fn arrows_move_by_day_and_week_page_keys_by_month(cx: &mut TestAppContext) {
    let (h, picked) = mount(cx, 1);
    // Focus the grid without picking a day: a press on its caption.
    act(cx, h, |w, cx| w.click("cal-caption", cx));
    // From the selected Nov 18: → +1, ↓ +7, ← -1, ↑ -7 … then Enter.
    for key in ["right", "down", "down", "left"] {
        act(cx, h, move |w, cx| w.press(key, cx));
    }
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(picked.get(), Some(date(2026, 12, 2)), "18 +1 +7 +7 -1");
    act(cx, h, |w, cx| w.press("up", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(picked.get(), Some(date(2026, 11, 25)));

    act(cx, h, |w, cx| w.press("pagedown", cx));
    assert_eq!(
        label(cx, h, "cal-caption").as_deref(),
        Some("December 2026"),
        "PageDown shows the next month"
    );
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        picked.get(),
        Some(date(2026, 12, 25)),
        "on the same day of it"
    );
    act(cx, h, |w, cx| w.press("pageup", cx));
    act(cx, h, |w, cx| w.press("pageup", cx));
    assert_eq!(label(cx, h, "cal-caption").as_deref(), Some("October 2026"));
}
