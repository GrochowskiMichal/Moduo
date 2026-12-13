//! A task's repeat from presets or a custom rule, its history, and moving one occurrence asks
//! "this one or the series" (old `tests/repeat.rs`, NT-42). The trap: the server computes the next
//! occurrence; the editor only writes the rule.

use crate::detail_support;

use detail_support::*;
use moduo_tasks_core::repeat::history::{CycleKind, TaskCycle};
use moduo_tasks_core::repeat::recurrence::RecurrenceRule;
use moduo_tasks_core::repeat::{RecurrencePreset, RepeatFrequency, WeekdayCode};
use moduo_tasks_ui::detail::repeat::presets;
use moduo_tasks_ui::detail::RepeatState;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::intent::MoveScope;
use moduo_tasks_ui::TasksUi;
use moduo_ui::rune::TextEdit;

/// The pane on t1, Wed 14 Oct 2026 10:00 UTC, its repeat editor open.
fn editor() -> TasksUi {
    let mut t = mount_with(snapshot(vec![task(1)]), clock_at(2026, 10, 14, 10));
    open(&mut t, "t1");
    t.act(|t| t.detail.open_repeat(&t.ctx));
    t.take_intents();
    assert!(t.detail.repeat.is_some());
    t
}

fn rep(t: &mut TasksUi, f: impl FnOnce(&mut RepeatState, &mut TasksUi)) {
    let mut r = t.detail.repeat.take().expect("the editor");
    t.act(|t| f(&mut r, t));
    t.detail.repeat = Some(r);
}

fn last_rule(t: &mut TasksUi) -> String {
    match edits(t).pop() {
        Some(TaskEdit::SetRepeat { rule: Some(v), .. }) => {
            RecurrenceRule::from_value(&v).expect("a rule").rrule
        }
        other => panic!("expected a rule, got {other:?}"),
    }
}

#[test]
fn each_preset_writes_its_rule() {
    let mut t = editor();
    let ids: Vec<String> = presets().into_iter().map(|(id, ..)| id).collect();
    assert_eq!(
        ids,
        [
            "repeat-preset-daily",
            "repeat-preset-weekdays",
            "repeat-preset-weekly",
            "repeat-preset-monthly"
        ]
    );
    for (p, want) in [
        (RecurrencePreset::Daily, "FREQ=DAILY"),
        (RecurrencePreset::Weekdays, "BYDAY=MO,TU,WE,TH,FR"),
        (RecurrencePreset::Weekly, "FREQ=WEEKLY"),
        (RecurrencePreset::Monthly, "FREQ=MONTHLY"),
    ] {
        rep(&mut t, |r, t| r.preset(p, &t.ctx, &mut t.out));
        let rule = last_rule(&mut t);
        assert!(rule.contains(want), "{p:?}: {rule}");
    }
    rep(&mut t, |r, t| r.none(&t.ctx, &mut t.out));
    assert_eq!(
        edits(&mut t),
        vec![TaskEdit::SetRepeat {
            id: "t1".into(),
            rule: None
        }]
    );
}

#[test]
fn custom_every_n_weekdays_monthly_by_day() {
    let mut t = editor();
    // Every 2 weeks on Monday and Wednesday.
    rep(&mut t, |r, t| {
        r.frequency(RepeatFrequency::Weekly, &t.ctx);
        r.interval = TextEdit::new("2");
        r.interval_changed();
        r.toggle_day(WeekdayCode::Mo);
        r.toggle_day(WeekdayCode::We);
    });
    let days = t.detail.repeat.as_ref().unwrap().days();
    assert!(days
        .iter()
        .any(|(id, w, _)| id == "repeat-custom-day-mo" && w == "MO"));
    assert!(days
        .iter()
        .any(|(id, w, _)| id == "repeat-custom-day-tu" && w == "tu"));
    rep(&mut t, |r, t| r.save(&t.ctx, &mut t.out));
    let rule = last_rule(&mut t);
    assert!(
        rule.contains("FREQ=WEEKLY") && rule.contains("INTERVAL=2"),
        "{rule}"
    );
    assert!(rule.contains("MO") && rule.contains("WE"), "{rule}");

    // Monthly on the anchor's day of the month.
    rep(&mut t, |r, t| {
        r.frequency(RepeatFrequency::Monthly, &t.ctx);
        r.save(&t.ctx, &mut t.out);
    });
    let rule = last_rule(&mut t);
    assert!(
        rule.contains("FREQ=MONTHLY") && rule.contains("BYMONTHDAY=14"),
        "{rule}"
    );
}

#[test]
fn a_bad_interval_keeps_the_last_good_one() {
    let mut t = editor();
    rep(&mut t, |r, _| {
        r.interval = TextEdit::new("3");
        r.interval_changed();
        r.interval = TextEdit::new("0");
        r.interval_changed();
        r.interval = TextEdit::new("x");
        r.interval_changed();
    });
    assert_eq!(t.detail.repeat.as_ref().unwrap().spec.interval, 3);
}

#[test]
fn history_lists_past_cycles() {
    let mut t = editor();
    t.detail.set_history(
        "t1",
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
    );
    let lines = t.detail.repeat.as_ref().unwrap().history_lines(&t.ctx);
    assert!(lines[0].starts_with("Yesterday · Done by you"), "{lines:?}");
    assert!(lines[1].contains("Skipped"), "{lines:?}");
}

#[test]
fn moving_an_occurrence_offers_this_one_or_the_series() {
    let mut t = editor();
    t.act(|t| t.detail.ask_move("2026-10-20".into(), &t.ctx));
    assert_eq!(
        t.detail.repeat.as_ref().unwrap().moving.as_deref(),
        Some("2026-10-20")
    );
    rep(&mut t, |r, t| {
        r.answer_move(MoveScope::ThisOne, &t.ctx, &mut t.out)
    });
    assert_eq!(
        edits(&mut t),
        vec![TaskEdit::MoveOccurrence {
            id: "t1".into(),
            due_on: "2026-10-20".into()
        }]
    );
    assert!(t.detail.repeat.as_ref().unwrap().moving.is_none());

    t.act(|t| t.detail.ask_move("2026-10-21".into(), &t.ctx));
    rep(&mut t, |r, t| {
        r.answer_move(MoveScope::Series, &t.ctx, &mut t.out)
    });
    match edits(&mut t).as_slice() {
        [TaskEdit::Patch { id, change }] => {
            assert_eq!(id, "t1");
            assert_eq!(change.due_on, Some(Some("2026-10-21".into())));
        }
        other => panic!("the series moves the task's due day: {other:?}"),
    }
}
