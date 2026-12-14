//! NV-17 contract (AC13, the dialogs part): the time report draws `time-report-sheet.tsx`: a header
//! ("Time report", "<project> · <period>"), a toolbar (the period Select, By task · By day as a
//! segmented control, a "Round to 15 min" switch), the lines, and a footer with "Total …", a ghost
//! Export CSV and Export PDF.

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::rows::TimeReportRow;
use moduo_tasks_core::time_report::ReportPeriod;
use moduo_tasks_ui::time_view::{TimeIntent, TimeReportView};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};
use serde_json::{json, Value};
use std::cell::RefCell;
use std::rc::Rc;

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

fn row(over: Value) -> TimeReportRow {
    let mut row = json!({
        "entry_id": format!("r-{}", over), "task_id": "t1", "task_title": "Redesign the pricing page",
        "project_id": "p1", "project_name": "Website", "project_is_inbox": false, "user_id": "u1",
        "is_mine": true, "entry_day": "2026-10-06", "seconds": 5700, "kind": "manual",
        "reason": null, "note": null,
    });
    if let (Some(row), Value::Object(over)) = (row.as_object_mut(), over) {
        row.extend(over);
    }
    serde_json::from_value(row).unwrap()
}

struct Host {
    view: Entity<TimeReportView>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(672.)).h(px(840.)).child(self.view.clone())
    }
}

type Seen = Rc<RefCell<Vec<TimeIntent>>>;

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Seen) {
    cx.update(moduo_ui::init);
    let seen: Seen = Rc::default();
    let k = seen.clone();
    let window = cx.add_window(move |_, cx| {
        let view = cx.new(|_| {
            let mut v = TimeReportView::new(clock());
            v.set_scope("Website", "Oct 1 – Oct 31");
            v.set_rows(vec![row(json!({}))]);
            v.on_intent(move |i, _, _| k.borrow_mut().push(i));
            v
        });
        Host { view }
    });
    let h: AnyWindowHandle = window.into();
    cx.update_window(h, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (h, seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> Option<String> {
    let id = id.to_string();
    cx.update_window(h, move |_, w, cx| {
        w.render_frame(cx);
        w.try_find(gpui::ElementId::Name(id.into()))
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

#[gpui::test]
fn the_report_draws_reacts_header_toolbar_and_footer(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    for (id, want) in [
        ("time-report-title", "Time report"),
        ("time-report-description", "Website · Oct 1 – Oct 31"),
        ("time-report-period", "This month"),
        ("time-report-group-task", "By task"),
        ("time-report-group-day", "By day"),
        ("time-report-round", "Round to 15 min"),
        ("time-report-footer-total", "Total 1h 35m"),
        ("time-report-export", "Export CSV"),
        ("time-report-export-pdf", "Export PDF"),
    ] {
        assert_eq!(label(cx, h, id).as_deref(), Some(want), "{id}");
    }
    assert_eq!(label(cx, h, "time-report-total").as_deref(), Some("1h 35m"));
}

#[gpui::test]
fn the_round_switch_rounds_the_total_up_to_quarters(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    act(cx, h, |w, cx| w.click("time-report-round", cx));
    assert_eq!(
        label(cx, h, "time-report-footer-total").as_deref(),
        Some("Total 1h 45m")
    );
}

#[gpui::test]
fn a_period_is_asked_of_the_owner(cx: &mut TestAppContext) {
    let (h, seen) = mount(cx);
    cx.update_window(h, |_, w, cx| {
        let host = w.root::<Host>().flatten().expect("the host");
        host.read(cx)
            .view
            .clone()
            .update(cx, |v, cx| v.pick_period(ReportPeriod::LastWeek, cx));
    })
    .unwrap();
    cx.run_until_parked();
    assert_eq!(
        seen.borrow().last(),
        Some(&TimeIntent::Period(ReportPeriod::LastWeek))
    );
    assert_eq!(
        label(cx, h, "time-report-period").as_deref(),
        Some("Last week")
    );
}
