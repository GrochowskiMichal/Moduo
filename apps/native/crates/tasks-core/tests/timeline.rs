//! NT-46: the Timeline's time axis and keys, ported one to one from `timeline-scale.test.ts` (21)
//! and `timeline-keys.test.ts` (6). The rows' 19 cases are in `timeline_rows.rs`. None skipped.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_tasks_core::timeline::*;

fn tz() -> TimeZone {
    TimeZone::get("Europe/Warsaw").expect("tzdb")
}

fn local_iso(y: i16, m0: i8, d: i8, h: i8) -> String {
    date(y, m0 + 1, d)
        .at(h, 0, 0, 0)
        .to_zoned_datetime(tz())
        .unwrap()
        .timestamp()
        .to_string()
}

fn oct_13() -> Day {
    day_num_of(2026, 9, 13) // a Tuesday
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < 0.005
}

// ── day numbers ─────────────────────────────────────────────────────────────

#[test]
fn reads_keys_local_dates_and_instants_as_the_same_calendar_day() {
    assert_eq!(day_num_of_key(Some("2026-10-13")), Some(oct_13()));
    assert_eq!(day_num_of_date(date(2026, 10, 13)), oct_13());
    assert_eq!(
        day_num_of_instant(Some(&local_iso(2026, 9, 13, 0)), &tz()),
        Some(oct_13())
    );
    assert_eq!(
        day_num_of_instant(Some(&local_iso(2026, 9, 13, 23)), &tz()),
        Some(oct_13())
    );
    assert_eq!(day_num_of_key(Some("not a date")), None);
    assert_eq!(day_num_of_instant(None, &tz()), None);
}

#[test]
fn round_trips_through_keys_and_local_midnights() {
    assert_eq!(key_of_day(oct_13()), "2026-10-13");
    assert_eq!(date_of_day(oct_13()), date(2026, 10, 13));
}

#[test]
fn knows_weekdays_and_week_starts() {
    assert_eq!(weekday_of(oct_13()), 2);
    assert_eq!(week_start_of(oct_13(), 1), day_num_of(2026, 9, 12));
    assert_eq!(week_start_of(oct_13(), 0), day_num_of(2026, 9, 11));
    assert_eq!(
        week_start_of(day_num_of(2026, 9, 11), 1),
        day_num_of(2026, 9, 5)
    );
}

#[test]
fn isnt_moved_by_a_dst_change() {
    assert_eq!(day_num_of(2026, 10, 2) - day_num_of(2026, 9, 24), 9);
}

// ── the range ───────────────────────────────────────────────────────────────

#[test]
fn opens_around_today_and_every_dated_item() {
    let t = oct_13();
    let range = initial_range(
        t,
        Some(Extent {
            min: t - 30,
            max: t + 90,
        }),
    );
    assert!(range.start < t - 30 - 300);
    assert!(range.start + range.days - 1 > t + 90 + 300);
}

#[test]
fn never_lets_a_typod_year_stretch_it_past_five_years() {
    let t = oct_13();
    let range = initial_range(
        t,
        Some(Extent {
            min: t,
            max: t + 365 * 100,
        }),
    );
    assert!(range.start + range.days - 1 - t < 365 * 7);
}

#[test]
fn grows_at_the_start_near_the_left_edge() {
    let t = oct_13();
    let range = TimelineRange {
        start: t - 100,
        days: 200,
    };
    let grown = extend_range(
        range,
        DayWindow {
            from: t - 95,
            to: t - 60,
        },
        30,
    )
    .unwrap();
    assert_eq!(grown.shift, RANGE_EXTEND_DAYS);
    assert_eq!(grown.range.start, t - 100 - RANGE_EXTEND_DAYS);
    assert_eq!(grown.range.days, 200 + RANGE_EXTEND_DAYS);
}

#[test]
fn grows_at_the_end_without_moving_the_scroll_and_stays_put_in_the_middle() {
    let t = oct_13();
    let range = TimelineRange {
        start: t - 100,
        days: 200,
    };
    let grown = extend_range(
        range,
        DayWindow {
            from: t + 60,
            to: t + 90,
        },
        30,
    )
    .unwrap();
    assert_eq!(grown.shift, 0);
    assert_eq!(grown.range.days, 200 + RANGE_EXTEND_DAYS);
    assert_eq!(
        extend_range(
            range,
            DayWindow {
                from: t - 20,
                to: t + 20
            },
            30
        ),
        None
    );
}

#[test]
fn maps_days_to_x_and_back() {
    let t = oct_13();
    let range = TimelineRange {
        start: t - 10,
        days: 100,
    };
    let dw = TimelineZoom::Month.day_width();
    assert_eq!(x_of_day(range, dw, t), 10.0 * dw);
    assert_eq!(day_center_x(range, dw, t), 10.5 * dw);
    assert_eq!(day_at_x(range, dw, 10.0 * dw + 1.0), t);
    assert_eq!(day_at_x(range, dw, -50.0), range.start);
    assert_eq!(day_at_x(range, dw, 1e9), range.start + range.days - 1);
}

#[test]
fn puts_today_a_quarter_of_the_way_across() {
    let t = oct_13();
    let range = TimelineRange {
        start: t - 100,
        days: 400,
    };
    let dw = TimelineZoom::Quarter.day_width();
    let left = scroll_left_for(range, dw, t, 800.0, 0.25);
    let shown = visible_days(range, dw, left, 800.0);
    assert!((19..=21).contains(&(t - shown.from)));
}

#[test]
fn redraws_the_header_only_when_the_scroll_crosses_a_block() {
    let a = draw_window(DayWindow {
        from: 1001,
        to: 1041,
    });
    let b = draw_window(DayWindow {
        from: 1003,
        to: 1043,
    });
    assert_eq!(a, b);
    assert!(a.from <= 1001 - 40);
    assert!(a.to >= 1041 + 40);
}

#[test]
fn steps_zoom_in_and_out_stopping_at_the_ends() {
    use TimelineZoom::*;
    assert_eq!(step_zoom(Month, 1), Quarter);
    assert_eq!(step_zoom(Month, -1), Week);
    assert_eq!(step_zoom(Week, -1), Week);
    assert_eq!(step_zoom(Year, 1), Year);
}

// ── the header ──────────────────────────────────────────────────────────────

fn header_window() -> DayWindow {
    DayWindow {
        from: day_num_of(2026, 9, 28),
        to: day_num_of(2026, 10, 5),
    }
}

#[test]
fn names_months_on_top_with_the_year_only_when_it_isnt_this_one() {
    let top = top_tier(TimelineZoom::Month, header_window(), oct_13());
    let starts: Vec<Day> = top.iter().map(|c| c.start).collect();
    assert_eq!(
        starts,
        vec![day_num_of(2026, 9, 1), day_num_of(2026, 10, 1)]
    );
    assert!(top[0].today);
    let next = top_tier(
        TimelineZoom::Month,
        DayWindow {
            from: day_num_of(2027, 0, 3),
            to: day_num_of(2027, 0, 9),
        },
        oct_13(),
    );
    assert!(next[0].label.contains("2027"));
    let years: Vec<String> = top_tier(TimelineZoom::Year, header_window(), oct_13())
        .into_iter()
        .map(|c| c.label)
        .collect();
    assert_eq!(years, vec!["2026"]);
}

#[test]
fn shows_days_at_week_and_month_weekends_marked_today_marked() {
    let t = oct_13();
    let days = bottom_tier(TimelineZoom::Month, DayWindow { from: t - 3, to: t }, t, 1);
    let labels: Vec<&str> = days.iter().map(|c| c.label.as_str()).collect();
    assert_eq!(labels, vec!["10", "11", "12", "13"]);
    let weekends: Vec<bool> = days.iter().map(|c| c.weekend).collect();
    assert_eq!(weekends, vec![true, true, false, false]);
    assert_eq!(days.iter().find(|c| c.today).map(|c| c.start), Some(t));
    let week = bottom_tier(TimelineZoom::Week, DayWindow { from: t, to: t }, t, 1);
    assert!(week[0].label.ends_with("13"));
}

#[test]
fn starts_the_quarters_weeks_on_the_persons_week_start() {
    let t = oct_13();
    let monday = bottom_tier(
        TimelineZoom::Quarter,
        DayWindow {
            from: t,
            to: t + 14,
        },
        t,
        1,
    );
    assert_eq!(monday[0].start, day_num_of(2026, 9, 12));
    assert_eq!(monday[0].label, "12");
    let sunday = bottom_tier(
        TimelineZoom::Quarter,
        DayWindow {
            from: t,
            to: t + 14,
        },
        t,
        0,
    );
    assert_eq!(sunday[0].start, day_num_of(2026, 9, 11));
    assert!(sunday[0].today);
}

#[test]
fn shows_months_at_year_and_stronger_lines_where_months_or_years_start() {
    let months = bottom_tier(
        TimelineZoom::Year,
        DayWindow {
            from: day_num_of(2026, 0, 10),
            to: day_num_of(2026, 2, 2),
        },
        oct_13(),
        1,
    );
    assert_eq!(months.len(), 3);
    assert_eq!(
        strong_lines(TimelineZoom::Month, header_window()),
        vec![day_num_of(2026, 10, 1)]
    );
    assert_eq!(
        strong_lines(
            TimelineZoom::Year,
            DayWindow {
                from: day_num_of(2026, 5, 1),
                to: day_num_of(2027, 5, 1)
            }
        ),
        vec![day_num_of(2027, 0, 1)]
    );
}

// ── Due per week (AC2.7) ────────────────────────────────────────────────────

#[test]
fn counts_each_due_day_in_its_week_by_the_persons_week_start() {
    let t = oct_13();
    let sunday = day_num_of(2026, 9, 18);
    let counts = week_counts([t, t + 1, sunday], 1);
    assert_eq!(counts.get(&day_num_of(2026, 9, 12)), Some(&3));
    let from_sunday = week_counts([t, t + 1, sunday], 0);
    assert_eq!(from_sunday.get(&day_num_of(2026, 9, 11)), Some(&2));
    assert_eq!(from_sunday.get(&sunday), Some(&1));
}

// ── what a zoom holds still ─────────────────────────────────────────────────

const TRACK: f64 = 545.0;

fn zoom_setup() -> (TimelineRange, f64, f64, f64) {
    let range = TimelineRange {
        start: oct_13() - 200,
        days: 600,
    };
    let quarter = TimelineZoom::Quarter.day_width();
    let month = TimelineZoom::Month.day_width();
    let scroll = scroll_left_for(range, quarter, oct_13(), TRACK, 0.25);
    (range, quarter, month, scroll)
}

#[test]
fn keeps_today_where_it_was_when_the_control_zooms_in() {
    let (range, quarter, month, scroll) = zoom_setup();
    let anchor = zoom_anchor(range, quarter, scroll, TRACK, oct_13(), None);
    assert_eq!(anchor.day, oct_13() as f64 + 0.5);
    assert!(close(anchor.at, TRACK / 4.0));
    let next_scroll = (anchor.day - range.start as f64) * month - anchor.at;
    let today_at = day_center_x(range, month, oct_13()) - next_scroll;
    assert!(close(today_at, TRACK / 4.0));
}

#[test]
fn would_have_pushed_today_off_the_left_edge_with_the_old_middle_anchor() {
    let (range, quarter, month, scroll) = zoom_setup();
    let middle = range.start as f64 + (scroll + TRACK / 2.0) / quarter;
    let next_scroll = (middle - range.start as f64) * month - TRACK / 2.0;
    assert!(day_center_x(range, month, oct_13()) - next_scroll < 0.0);
}

#[test]
fn holds_the_middle_when_today_is_off_screen() {
    let (range, quarter, _, scroll) = zoom_setup();
    let away = scroll + 100.0 * quarter;
    let anchor = zoom_anchor(range, quarter, away, TRACK, oct_13(), None);
    assert_eq!(anchor.at, TRACK / 2.0);
    assert!(close(
        anchor.day,
        range.start as f64 + (away + TRACK / 2.0) / quarter
    ));
}

#[test]
fn holds_the_day_under_the_pointer_for_a_cmd_scroll() {
    let (range, quarter, _, scroll) = zoom_setup();
    let anchor = zoom_anchor(range, quarter, scroll, TRACK, oct_13(), Some(400.0));
    assert_eq!(anchor.at, 400.0);
    assert!(close(
        anchor.day,
        range.start as f64 + (scroll + 400.0) / quarter
    ));
    assert_eq!(
        zoom_anchor(range, quarter, scroll, TRACK, oct_13(), Some(900.0)).at,
        TRACK
    );
}

// ── timelineKeyAction ───────────────────────────────────────────────────────

fn key(k: &str) -> TimelineKey<'_> {
    TimelineKey {
        key: k,
        ..TimelineKey::default()
    }
}
fn shift(k: &str) -> TimelineKey<'_> {
    TimelineKey {
        shift: true,
        ..key(k)
    }
}
fn alt(k: &str) -> TimelineKey<'_> {
    TimelineKey {
        alt: true,
        ..key(k)
    }
}
fn meta(k: &str) -> TimelineKey<'_> {
    TimelineKey {
        meta: true,
        ..key(k)
    }
}
fn act(k: TimelineKey) -> Option<TimelineKeyAction> {
    timeline_key_action(&k)
}

#[test]
fn moves_folds_opens_completes() {
    use TimelineKeyAction::*;
    assert_eq!(act(key("ArrowDown")), Some(Next));
    assert_eq!(act(key("j")), Some(Next));
    assert_eq!(act(key("k")), Some(Prev));
    assert_eq!(act(key("ArrowLeft")), Some(Fold));
    assert_eq!(act(key("ArrowRight")), Some(Unfold));
    assert_eq!(act(key("Enter")), Some(Open));
    assert_eq!(act(key(" ")), Some(Toggle));
    assert_eq!(act(key("Escape")), Some(Clear));
}

#[test]
fn t_is_today_bare_minus_and_equals_zoom_shift_bracket_hides_the_name_column() {
    use TimelineKeyAction::*;
    assert_eq!(act(key("t")), Some(Today));
    assert_eq!(act(key("-")), Some(ZoomOut));
    assert_eq!(act(key("=")), Some(ZoomIn));
    assert_eq!(
        act(TimelineKey {
            code: "BracketLeft",
            ..shift("{")
        }),
        Some(NameColumn)
    );
}

#[test]
fn leaves_other_modified_keys_to_the_app() {
    assert_eq!(act(meta("=")), None);
    assert_eq!(act(alt("ArrowDown")), None);
    assert_eq!(
        act(TimelineKey {
            shift: true,
            ..meta("a")
        }),
        None
    );
    assert_eq!(act(shift("J")), None);
}

#[test]
fn tv_tl2_alt_arrows_move_a_date_d_shift_d_shift_t_fits_shift_arrows_extend_cmd_a() {
    use TimelineKeyAction::*;
    assert_eq!(act(alt("ArrowRight")), Some(ShiftLater));
    assert_eq!(act(alt("ArrowLeft")), Some(ShiftEarlier));
    assert_eq!(
        act(TimelineKey {
            shift: true,
            ..alt("ArrowRight")
        }),
        Some(ShiftLaterWeek)
    );
    assert_eq!(
        act(TimelineKey {
            shift: true,
            ..alt("ArrowLeft")
        }),
        Some(ShiftEarlierWeek)
    );
    assert_eq!(shift_days_of(ShiftLater), 1);
    assert_eq!(shift_days_of(ShiftEarlierWeek), -7);
    assert_eq!(shift_days_of(Today), 0);
    assert_eq!(act(key("d")), Some(Date));
    assert_eq!(act(shift("D")), Some(ClearDate));
    assert_eq!(act(shift("T")), Some(Fit));
    assert_eq!(act(shift("ArrowDown")), Some(ExtendNext));
    assert_eq!(act(shift("ArrowUp")), Some(ExtendPrev));
    assert_eq!(act(meta("a")), Some(SelectAll));
    assert_eq!(
        act(TimelineKey {
            ctrl: true,
            ..key("a")
        }),
        Some(SelectAll)
    );
}

#[test]
fn shift_l_opens_a_late_tasks_mark_a_bare_l_stays_free() {
    assert_eq!(act(shift("L")), Some(TimelineKeyAction::Late));
    assert_eq!(act(key("l")), None);
}

#[test]
fn knows_a_field_keeps_its_own_keys() {
    assert!(is_typing_target(Some(KeyTarget::Input)));
    assert!(!is_typing_target(Some(KeyTarget::Other)));
    assert!(!is_typing_target(None));
}

// ── NT-47: working on the canvas, one to one from `timeline-drag.test.ts` (11) ─────────────

mod drag_cases {
    use super::*;
    use moduo_contracts::model::Task;
    use moduo_tasks_core::timeline::drag::*;

    fn now() -> jiff::ZonedDateTime {
        date(2026, 10, 13)
            .at(10, 0, 0, 0)
            .to_zoned_datetime(tz())
            .unwrap()
    }

    fn task(id: &str) -> Task {
        Task {
            id: id.into(),
            workspace_id: "w".into(),
            title: "Write the brief".into(),
            bucket_id: "p".into(),
            position: "a".into(),
            ..Task::default()
        }
    }

    fn due(id: &str, on: &str) -> Task {
        Task {
            due_on: Some(on.into()),
            ..task(id)
        }
    }

    fn day(key: &str) -> Day {
        day_num_of_key(Some(key)).unwrap()
    }

    fn sp(start: Day, end: Day) -> DaySpan {
        DaySpan { start, end }
    }

    fn local_day(iso: &str) -> jiff::ZonedDateTime {
        iso.parse::<jiff::Timestamp>()
            .unwrap()
            .to_zoned_datetime(tz())
    }

    #[test]
    fn moves_as_a_whole_and_resizes_from_either_end_without_turning_inside_out() {
        let span = sp(10, 20);
        assert_eq!(move_span(span, SpanEdge::Move, 3), sp(13, 23));
        assert_eq!(move_span(span, SpanEdge::Start, -2), sp(8, 20));
        assert_eq!(move_span(span, SpanEdge::Start, 15), sp(20, 20));
        assert_eq!(move_span(span, SpanEdge::End, 4), sp(10, 24));
        assert_eq!(move_span(span, SpanEdge::End, -30), sp(10, 10));
    }

    #[test]
    fn draws_between_two_days_whichever_way_the_pointer_went() {
        assert_eq!(drawn_span(12, 5), sp(5, 12));
        assert_eq!(drawn_span(5, 12), sp(5, 12));
    }

    #[test]
    fn a_click_places_a_bar_as_long_as_the_zoom_suggests() {
        let days: Vec<Day> = TIMELINE_ZOOMS.iter().map(|z| new_bar_days(*z)).collect();
        assert_eq!(days, vec![7, 14, 30, 90]);
        assert_eq!(new_bar_span(100, TimelineZoom::Month), sp(100, 113));
        assert_eq!(new_bar_span(100, TimelineZoom::Week), sp(100, 106));
    }

    #[test]
    fn says_a_spans_days_as_the_server_keeps_them() {
        assert_eq!(
            span_keys(sp(day("2026-10-13"), day("2026-10-24"))),
            ("2026-10-13".to_string(), "2026-10-24".to_string())
        );
    }

    #[test]
    fn edge_scroll_is_still_in_the_middle_and_speeds_up_towards_an_edge() {
        let b = ScrollBox {
            left: 300.0,
            right: 1300.0,
            top: 100.0,
            bottom: 800.0,
        };
        let step = |x: f64| auto_scroll_step((x, 400.0), b, EDGE_ZONE, EDGE_MAX);
        assert_eq!(step(800.0), (0.0, 0.0));
        let near = step(1290.0).0;
        let nearer = step(1299.0).0;
        assert!(near > 0.0);
        assert!(nearer > near);
        assert!(step(305.0).0 < 0.0);
        // Past the edge: as fast as it goes.
        assert_eq!(step(1400.0).0, 24.0);
    }

    #[test]
    fn fit_keeps_the_zoom_when_the_span_fits_else_zooms_out_never_in() {
        use TimelineZoom::*;
        assert_eq!(fit_zoom(sp(0, 0), 900.0, Quarter), Quarter);
        assert_eq!(fit_zoom(sp(0, 20), 900.0, Week), Month);
        assert_eq!(fit_zoom(sp(0, 60), 900.0, Month), Quarter);
        assert_eq!(fit_zoom(sp(0, 2000), 900.0, Month), Year);
    }

    #[test]
    fn moves_a_due_date_by_days_and_names_the_day_for_one_task() {
        let plan = plan_shift(
            &[due("t1", "2026-10-14")].map(Arc::new),
            2,
            RepeatChoice::One,
            &now(),
        );
        assert_eq!(plan.writes.len(), 1);
        let write = &plan.writes[0];
        assert_eq!(write.task_id, "t1");
        let at = write.due_date.clone().flatten().unwrap();
        assert_eq!(local_day(&at).day(), 16);
        assert!((plan.label)(1).starts_with("Moved to "));
    }

    #[test]
    fn moves_a_selection_together_and_says_how_far_when_their_days_differ() {
        let tasks = [due("a", "2026-10-14"), due("b", "2026-10-20")].map(Arc::new);
        let plan = plan_shift(&tasks, -7, RepeatChoice::One, &now());
        let ids: Vec<&str> = plan.writes.iter().map(|w| w.task_id.as_str()).collect();
        assert_eq!(ids, vec!["a", "b"]);
        assert_eq!((plan.label)(2), "Moved 2 tasks a week earlier");
    }

    #[test]
    fn moves_a_session_only_tasks_session_its_time_kept_leaves_undated_ones() {
        let at = date(2026, 10, 15)
            .at(14, 30, 0, 0)
            .to_zoned_datetime(tz())
            .unwrap()
            .timestamp()
            .to_string();
        let session = Task {
            scheduled_at: Some(at.clone()),
            ..task("s")
        };
        let plan = plan_shift(
            &[session, task("none")].map(Arc::new),
            1,
            RepeatChoice::One,
            &now(),
        );
        assert_eq!(plan.writes.len(), 1);
        let moved = local_day(plan.writes[0].scheduled_at.as_deref().unwrap());
        assert_eq!(moved.day(), 16);
        assert_eq!(moved.hour(), 14);
        assert_eq!(moved.minute(), 30);
        assert_eq!(shift_instant(&at, 0, &tz()), at);
    }

    #[test]
    fn a_repeat_moves_just_this_occurrence_or_its_pattern() {
        let rule = serde_json::json!({ "rrule": "FREQ=WEEKLY;BYDAY=WE", "nextOccurrence": null });
        let repeat = Arc::new(Task {
            recurrence: Some(rule),
            ..due("t1", "2026-10-14")
        });
        assert!(asks_about_repeat(&repeat, &now()));
        assert!(!asks_about_repeat(&due("t1", "2026-10-14"), &now()));
        let one = plan_shift(std::slice::from_ref(&repeat), 1, RepeatChoice::One, &now());
        assert_eq!(one.writes[0].task_id, "t1");
        assert_eq!(one.writes[0].occurrence_on.as_deref(), Some("2026-10-15"));
        assert_eq!(one.writes[0].due_date, None);
        let pattern = plan_shift(&[repeat], 1, RepeatChoice::Pattern, &now());
        let rec = pattern.writes[0].recurrence.clone().flatten().unwrap();
        assert!(rec["rrule"].as_str().unwrap().contains("BYDAY=TH"));
        assert!(pattern.writes[0].due_date.clone().flatten().is_some());
    }

    #[test]
    fn puts_a_task_on_a_day_and_does_nothing_when_its_due_then_already() {
        assert_eq!(
            plan_day(&task("t1"), "2026-10-20", RepeatChoice::One, &now())
                .writes
                .len(),
            1
        );
        assert!(plan_day(
            &due("t1", "2026-10-20"),
            "2026-10-20",
            RepeatChoice::One,
            &now()
        )
        .writes
        .is_empty());
        let plan = plan_day(&task("t1"), "2026-10-20", RepeatChoice::One, &now());
        assert!((plan.label)(1).starts_with("Due "));
    }
}
