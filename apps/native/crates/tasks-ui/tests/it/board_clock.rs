//! The Board across midnight (native perf plan, step 4): a card's date reads the day, so a new
//! day relabels every card ("Today" becomes "Yesterday"), shown or hidden behind the List, and a
//! minute crossing a scheduled time drifts its card, as the List's rows do.

use crate::board_fixtures;

use board_fixtures::*;
use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::Task;
use moduo_tasks_core::display::{tasks_display_base, BoardLanes, TaskLayout};
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{Reply, TasksUi, UiRequest};

fn at(d: i8, h: i8, m: i8, s: i8) -> Clock {
    Clock {
        now: date(2026, 10, d)
            .at(h, m, s, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

fn cards() -> Vec<Task> {
    let mut due = card("t1", "a", "s-todo");
    due.due_date = Some("2026-10-09T00:00:00.000Z".into());
    let mut later = card("t2", "b", "s-todo");
    later.scheduled_at = Some("2026-10-10T08:00:00Z".into());
    vec![due, later]
}

fn label(t: &TasksUi, id: &str) -> Option<(String, bool)> {
    t.board
        .facts(id)
        .and_then(|f| f.date.clone())
        .map(|d| (d.label, d.drifted))
}

/// A Board mounted fresh at `clock`: what every card reads then.
fn fresh(clock: Clock) -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock);
    t.set_snapshot(snap(cards()));
    t.pick("p1");
    board_layout(&mut t, BoardLanes::None);
    t
}

fn layout(t: &mut TasksUi, layout: TaskLayout) {
    let mut d = tasks_display_base();
    d.layout = layout;
    let place = t.place().to_string();
    t.reply(Reply::Display {
        place,
        display: Some(d),
    });
    t.act(|t| t.out.request(UiRequest::DisplayChanged));
}

#[test]
fn midnight_relabels_the_cards() {
    let mut t = mount(cards());
    assert_eq!(
        label(&t, "t1").map(|l| l.0),
        label(&fresh(clock()), "t1").map(|l| l.0)
    );
    assert!(t.set_clock(at(10, 0, 0, 30)));
    let want = fresh(at(10, 0, 0, 30));
    assert_ne!(
        label(&want, "t1"),
        label(&fresh(clock()), "t1"),
        "the label moves at midnight"
    );
    assert_eq!(
        label(&t, "t1"),
        label(&want, "t1"),
        "a new day relabels the card"
    );
    assert_eq!(label(&t, "t2"), label(&want, "t2"));
}

#[test]
fn a_board_hidden_at_midnight_shows_the_new_day() {
    let mut t = mount(cards());
    layout(&mut t, TaskLayout::List);
    assert!(t.set_clock(at(10, 0, 0, 30)));
    layout(&mut t, TaskLayout::Board);
    let want = fresh(at(10, 0, 0, 30));
    assert_eq!(label(&t, "t1"), label(&want, "t1"));
}

#[test]
fn a_minute_crossing_a_scheduled_time_drifts_its_card() {
    let mut t = TasksUi::new("w", None, None, at(10, 7, 59, 0));
    t.set_snapshot(snap(cards()));
    t.pick("p1");
    board_layout(&mut t, BoardLanes::None);
    assert_eq!(label(&t, "t2").map(|l| l.1), Some(false));
    assert!(t.set_clock(at(10, 8, 0, 30)));
    assert_eq!(
        label(&t, "t2").map(|l| l.1),
        Some(true),
        "its time passed this minute"
    );
}
