//! NT-42 contract (AC16 its part): a task's repeat from presets or a custom rule, its history, and
//! moving one occurrence asks "this one or the series". React: `task-detail-pickers.tsx`
//! `RepeatValue` :879, `RepeatHistory` :986, `CustomRepeat` :1128, `repeat-move-dialog.tsx`. The engine's cases are
//! NT-10's.
//!
//! The trap: the server computes the next occurrence; the editor only writes the rule.

use std::cell::RefCell;
use std::rc::Rc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_tasks_core::recurrence::RecurrenceRule;
use moduo_tasks_core::repeat_history::{CycleKind, TaskCycle};
use moduo_tasks_ui::repeat_editor::{MoveScope, RepeatEditor, RepeatIntent};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 14)
            .at(10, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

struct Host {
    editor: Entity<RepeatEditor>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(600.)).h(px(800.)).child(self.editor.clone())
    }
}

type Seen = Rc<RefCell<Vec<RepeatIntent>>>;

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Entity<RepeatEditor>, Seen) {
    cx.update(moduo_ui::init);
    let window = cx.add_window(|_, cx| Host {
        editor: cx.new(|_| RepeatEditor::new("t1".into(), None, None, clock())),
    });
    let host = window.root(cx).unwrap();
    let editor = cx.update(|cx| host.read(cx).editor.clone());
    let seen: Seen = Rc::default();
    let s = seen.clone();
    editor.update(cx, |e, _| {
        e.on_intent(move |i, _, _| s.borrow_mut().push(i))
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), editor, seen)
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

fn last_rule(seen: &Seen) -> String {
    match seen.borrow().last().cloned() {
        Some(RepeatIntent::Set { rule: Some(v), .. }) => {
            RecurrenceRule::from_value(&v).expect("a rule").rrule
        }
        other => panic!("expected a rule, got {other:?}"),
    }
}

#[gpui::test]
fn each_preset_writes_its_rule(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx);
    for (id, want) in [
        ("repeat-preset-daily", "FREQ=DAILY"),
        ("repeat-preset-weekdays", "BYDAY=MO,TU,WE,TH,FR"),
        ("repeat-preset-weekly", "FREQ=WEEKLY"),
        ("repeat-preset-monthly", "FREQ=MONTHLY"),
    ] {
        act(cx, h, |w, cx| w.click(id, cx));
        let rule = last_rule(&seen);
        assert!(rule.contains(want), "{id}: {rule}");
    }
    act(cx, h, |w, cx| w.click("repeat-none", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(RepeatIntent::Set {
            task_id: "t1".into(),
            rule: None
        })
    );
}

#[gpui::test]
fn custom_every_n_weekdays_monthly_by_day(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx);
    // Every 2 weeks on Monday and Wednesday.
    act(cx, h, |w, cx| w.click("repeat-custom-weekly", cx));
    act(cx, h, |w, cx| w.click("repeat-custom-interval", cx));
    act(cx, h, |w, cx| w.press("cmd-a", cx));
    act(cx, h, |w, cx| w.input("2", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    act(cx, h, |w, cx| w.click("repeat-custom-day-mo", cx));
    act(cx, h, |w, cx| w.click("repeat-custom-day-we", cx));
    act(cx, h, |w, cx| w.click("repeat-custom-save", cx));
    let rule = last_rule(&seen);
    assert!(
        rule.contains("FREQ=WEEKLY") && rule.contains("INTERVAL=2"),
        "{rule}"
    );
    assert!(rule.contains("MO") && rule.contains("WE"), "{rule}");
    // Monthly on the anchor's day of the month.
    act(cx, h, |w, cx| w.click("repeat-custom-monthly", cx));
    act(cx, h, |w, cx| w.click("repeat-custom-save", cx));
    let rule = last_rule(&seen);
    assert!(
        rule.contains("FREQ=MONTHLY") && rule.contains("BYMONTHDAY=14"),
        "{rule}"
    );
}

#[gpui::test]
fn history_lists_past_cycles(cx: &mut TestAppContext) {
    let (h, editor, _) = mount(cx);
    editor.update(cx, |e, cx| {
        e.set_history(
            vec![
                TaskCycle {
                    kind: CycleKind::Done,
                    at: "2026-10-13T09:00:00Z".into(),
                    cycle: None,
                    by: Some("u1".into()),
                    my_seconds: 1500,
                },
                TaskCycle {
                    kind: CycleKind::Skipped,
                    at: "2026-10-06T09:00:00Z".into(),
                    cycle: None,
                    by: None,
                    my_seconds: 0,
                },
            ],
            Some("u1".into()),
            cx,
        )
    });
    cx.run_until_parked();
    let first = label(cx, h, "repeat-history-0").unwrap_or_default();
    assert!(first.starts_with("Yesterday · Done by you"), "{first}");
    let second = label(cx, h, "repeat-history-1").unwrap_or_default();
    assert!(second.contains("Skipped"), "{second}");
}

#[gpui::test]
fn moving_an_occurrence_offers_this_one_or_the_series(cx: &mut TestAppContext) {
    let (h, editor, seen) = mount(cx);
    editor.update(cx, |e, cx| e.ask_move("2026-10-20".into(), cx));
    cx.run_until_parked();
    assert!(
        label(cx, h, "repeat-move-this").is_some() && label(cx, h, "repeat-move-series").is_some()
    );
    act(cx, h, |w, cx| w.click("repeat-move-this", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(RepeatIntent::MoveOccurrence {
            task_id: "t1".into(),
            day: "2026-10-20".into(),
            scope: MoveScope::ThisOne
        })
    );
    editor.update(cx, |e, cx| e.ask_move("2026-10-21".into(), cx));
    cx.run_until_parked();
    act(cx, h, |w, cx| w.click("repeat-move-series", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(RepeatIntent::MoveOccurrence {
            task_id: "t1".into(),
            day: "2026-10-21".into(),
            scope: MoveScope::Series
        })
    );
}
