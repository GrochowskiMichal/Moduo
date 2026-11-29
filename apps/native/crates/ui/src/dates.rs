//! The one way to write and read dates (`time-format.ts`, REPLAN rule 41). A due day is a civil
//! date, never an instant: nothing here goes through a time zone.

use jiff::civil::Date;
use jiff::ToSpan;

use crate::region::DateOrder;

const MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];
const DAYS: [&str; 7] = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
];

pub fn month_name(month: i8) -> &'static str {
    MONTHS[(month.clamp(1, 12) - 1) as usize]
}

/// 0 = Sunday … 6 = Saturday.
pub fn weekday_index(d: Date) -> u8 {
    d.weekday().to_sunday_zero_offset() as u8
}

pub fn weekday_name(index: u8) -> &'static str {
    DAYS[(index % 7) as usize]
}

/// "Oct 16", with the year when it is not this year's ("Oct 16, 2027").
pub fn format_date(d: Date, today: Date) -> String {
    let short = &month_name(d.month())[..3];
    if d.year() == today.year() {
        format!("{short} {}", d.day())
    } else {
        format!("{short} {}, {}", d.day(), d.year())
    }
}

/// "Today", "Tomorrow", "Yesterday", the weekday within the week ahead, else the date.
pub fn format_day(d: Date, today: Date) -> String {
    let offset = (d - today).get_days();
    match offset {
        0 => "Today".into(),
        1 => "Tomorrow".into(),
        -1 => "Yesterday".into(),
        2..=6 => weekday_name(weekday_index(d))[..3].to_string(),
        _ => format_date(d, today),
    }
}

/// "Monday, October 26, 2026": a day's full name, for a screen reader.
pub fn spoken_day(d: Date) -> String {
    format!(
        "{}, {} {}, {}",
        weekday_name(weekday_index(d)),
        month_name(d.month()),
        d.day(),
        d.year()
    )
}

/// Reads a typed time: "15:00", "1530", "3pm", "3:30 PM", "9", "noon", "midnight".
pub fn parse_time(input: &str) -> Option<(u8, u8)> {
    let text = input.trim().to_lowercase().replace('.', "");
    match text.as_str() {
        "noon" => return Some((12, 0)),
        "midnight" => return Some((0, 0)),
        _ => {}
    }
    let (body, meridiem) = ["am", "pm", "a", "p"]
        .iter()
        .find_map(|m| {
            text.strip_suffix(m)
                .map(|b| (b.trim_end().to_string(), Some(m.starts_with('p'))))
        })
        .unwrap_or((text.clone(), None));
    let (h, m) = if let Some((h, m)) = body.split_once(':') {
        if m.len() != 2 {
            return None;
        }
        (h.to_string(), m.to_string())
    } else if body.len() >= 3 && body.len() <= 4 && body.chars().all(|c| c.is_ascii_digit()) {
        let split = body.len() - 2;
        (body[..split].to_string(), body[split..].to_string())
    } else {
        (body.clone(), "00".to_string())
    };
    if h.is_empty()
        || h.len() > 2
        || !h.chars().all(|c| c.is_ascii_digit())
        || !m.chars().all(|c| c.is_ascii_digit())
    {
        return None;
    }
    let mut hours: u8 = h.parse().ok()?;
    let minutes: u8 = m.parse().ok()?;
    if minutes > 59 {
        return None;
    }
    match meridiem {
        Some(pm) => {
            if !(1..=12).contains(&hours) {
                return None;
            }
            if pm && hours < 12 {
                hours += 12;
            }
            if !pm && hours == 12 {
                hours = 0;
            }
        }
        None if hours > 23 => return None,
        None => {}
    }
    Some((hours, minutes))
}

/// "3:00 PM" on a 12-hour clock, "15:00" on a 24-hour one.
pub fn format_time(hours: u8, minutes: u8, hour12: bool) -> String {
    if !hour12 {
        return format!("{hours:02}:{minutes:02}");
    }
    let suffix = if hours < 12 { "AM" } else { "PM" };
    let h = if hours.is_multiple_of(12) {
        12
    } else {
        hours % 12
    };
    format!("{h}:{minutes:02} {suffix}")
}

fn month_from(word: &str) -> Option<i8> {
    if word.len() < 3 {
        return None;
    }
    MONTHS
        .iter()
        .position(|m| m.to_lowercase().starts_with(word))
        .map(|i| i as i8 + 1)
}

fn weekday_from(word: &str) -> Option<u8> {
    if word.len() < 2 {
        return None;
    }
    DAYS.iter()
        .position(|d| d.to_lowercase().starts_with(word))
        .map(|i| i as u8)
}

/// Reads a typed date: the words the field shows ("Today", "Tomorrow", "Fri"), an ISO date,
/// "Dec 3" or "3 Dec" (this year unless given), or numbers in the region's order.
pub fn parse_date(input: &str, today: Date, order: DateOrder) -> Option<Date> {
    let text = input.trim().to_lowercase().replace(',', " ");
    match text.as_str() {
        "" => return None,
        "today" => return Some(today),
        "tomorrow" => return today.checked_add(1.day()).ok(),
        "yesterday" => return today.checked_sub(1.day()).ok(),
        _ => {}
    }
    if let Some(wd) = weekday_from(&text) {
        let now = weekday_index(today);
        let ahead = ((wd + 7 - now) % 7).max(1);
        return today.checked_add(i64::from(ahead).days()).ok();
    }
    if let Ok(d) = text.parse::<Date>() {
        return Some(d);
    }
    let words: Vec<&str> = text.split_whitespace().collect();
    let num = |s: &str| s.parse::<i16>().ok();
    let named = match words.as_slice() {
        [m, d] if month_from(m).is_some() => Some((month_from(m)?, num(d)?, today.year())),
        [m, d, y] if month_from(m).is_some() => Some((month_from(m)?, num(d)?, num(y)?)),
        [d, m] if month_from(m).is_some() => Some((month_from(m)?, num(d)?, today.year())),
        [d, m, y] if month_from(m).is_some() => Some((month_from(m)?, num(d)?, num(y)?)),
        _ => None,
    };
    if let Some((m, d, y)) = named {
        return Date::new(y, m, i8::try_from(d).ok()?).ok();
    }
    let parts: Vec<i16> = text
        .split(['/', '.', '-'])
        .map(|p| p.trim().parse::<i16>())
        .collect::<Result<_, _>>()
        .ok()?;
    let (y, m, d) = match (order, parts.as_slice()) {
        (DateOrder::Mdy, [m, d]) => (today.year(), *m, *d),
        (DateOrder::Mdy, [m, d, y]) => (*y, *m, *d),
        (DateOrder::Dmy, [d, m]) => (today.year(), *m, *d),
        (DateOrder::Dmy, [d, m, y]) => (*y, *m, *d),
        (DateOrder::Ymd, [y, m, d]) => (*y, *m, *d),
        (DateOrder::Ymd, [m, d]) => (today.year(), *m, *d),
        _ => return None,
    };
    let y = if y < 100 { 2000 + y } else { y };
    Date::new(y, i8::try_from(m).ok()?, i8::try_from(d).ok()?).ok()
}

/// The first day of `d`'s month.
pub fn month_start(d: Date) -> Date {
    d.first_of_month()
}

/// The six-week grid's first day for a month, starting the week on `week_start`.
pub fn grid_start(month: Date, week_start: u8) -> Date {
    let first = month.first_of_month();
    let back = (weekday_index(first) + 7 - week_start % 7) % 7;
    first.checked_sub(i64::from(back).days()).unwrap_or(first)
}
