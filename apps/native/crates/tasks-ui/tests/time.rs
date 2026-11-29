//! NT-41 contract (AC16 its part): time on a task (start the timer, add an entry from a typed
//! length, edit one, remove one) and the time report (grouped by task or by day, rounded to 15
//! minutes, exported as CSV). React: `task-time-entries.tsx`, `time-report-sheet.tsx`.
//!
//! The trap: entries are read on demand, never kept in the store; the views report and the owner
//! runs the time commands.

use std::cell::RefCell;
use std::rc::Rc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::rows::{TaskTimeEntryRow, TimeReportRow};
use moduo_tasks_ui::time_view::{TimeEntriesView, TimeIntent, TimeReportView};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyView, AnyWindowHandle, App, Context, TestAppContext, Window,
};
use serde_json::json;

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 14)
            .at(10, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

fn entry(id: &str, seconds: f64) -> TaskTimeEntryRow {
    serde_json::from_value(json!({
        "id": id, "task_id": "t1", "kind": "manual", "seconds": seconds,
        "entry_on": "2026-10-13", "note": null, "reason": null, "created_at": "2026-10-13T10:00:00Z"
    }))
    .unwrap()
}

fn report_row(id: &str, task: &str, title: &str, day: &str, seconds: f64) -> TimeReportRow {
    serde_json::from_value(json!({
        "entry_id": id, "task_id": task, "task_title": title, "project_id": "p1",
        "project_name": "Website", "project_is_inbox": false, "user_id": "u1", "is_mine": true,
        "entry_day": day, "seconds": seconds, "kind": "manual"
    }))
    .unwrap()
}

struct Host {
    view: AnyView,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(700.)).h(px(800.)).child(self.view.clone())
    }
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
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

#[gpui::test]
fn track_edit_report(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    let seen: Rc<RefCell<Vec<TimeIntent>>> = Rc::default();
    // ── track and edit ──
    let s = seen.clone();
    let window = cx.add_window(move |_, cx| {
        let view = cx.new(|_| {
            let mut v = TimeEntriesView::new("t1".into(), clock());
            v.set_entries(vec![entry("e1", 1800.0)]);
            v.on_intent(move |i, _, _| s.borrow_mut().push(i));
            v
        });
        Host { view: view.into() }
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    act(cx, h, |w, cx| w.click("time-start", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(TimeIntent::Start {
            task_id: "t1".into()
        })
    );

    act(cx, h, |w, cx| w.click("time-add", cx));
    act(cx, h, |w, cx| w.input("1h 30m", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(TimeIntent::Add {
            task_id: "t1".into(),
            seconds: 5400,
            day: "2026-10-14".into(),
            note: None
        })
    );

    assert!(
        label(cx, h, "time-entry-e1").is_some(),
        "the entry is listed"
    );
    act(cx, h, |w, cx| w.click("time-entry-e1-edit", cx));
    act(cx, h, |w, cx| w.press("cmd-a", cx));
    act(cx, h, |w, cx| w.input("45m", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(TimeIntent::Edit {
            task_id: "t1".into(),
            entry_id: "e1".into(),
            seconds: 2700,
            was: 1800
        })
    );
    act(cx, h, |w, cx| w.click("time-entry-e1-remove", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(TimeIntent::Remove {
            task_id: "t1".into(),
            entry_id: "e1".into(),
            seconds: 1800
        })
    );

    // ── report ──
    let s = seen.clone();
    let window = cx.add_window(move |_, cx| {
        let view = cx.new(|_| {
            let mut v = TimeReportView::new(clock());
            v.set_rows(vec![
                report_row("r1", "t1", "Brief", "2026-10-12", 3000.0),
                report_row("r2", "t2", "Design", "2026-10-13", 1800.0),
            ]);
            v.on_intent(move |i, _, _| s.borrow_mut().push(i));
            v
        });
        Host { view: view.into() }
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    assert_eq!(label(cx, h, "time-report-total").as_deref(), Some("1h 20m"));
    act(cx, h, |w, cx| w.click("time-report-round", cx));
    assert_eq!(
        label(cx, h, "time-report-total").as_deref(),
        Some("1h 30m"),
        "rounded up per line"
    );
    act(cx, h, |w, cx| w.click("time-report-group-day", cx));
    assert!(
        label(cx, h, "time-report-section-2026-10-12").is_some(),
        "a section per day"
    );
    act(cx, h, |w, cx| w.click("time-report-export", cx));
    let last = seen.borrow().last().cloned();
    match last {
        Some(TimeIntent::Export { csv, .. }) => {
            assert!(csv.contains("Brief") && csv.contains("Design"), "{csv}")
        }
        other => panic!("expected an export, got {other:?}"),
    }
}
