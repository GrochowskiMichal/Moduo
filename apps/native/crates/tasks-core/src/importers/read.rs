//! Which service an export file comes from, and its plan (`read.ts`). The file is read here, in the
//! app: nothing is sent anywhere before you press Import. A file too big, or one we don't
//! recognise, says so plainly.

use jiff::tz::TimeZone;
use jiff::{Timestamp, ZonedDateTime};

use super::asana::{looks_like_asana, read_asana};
use super::csv::parse_csv_rows;
use super::jira::{looks_like_jira, read_jira};
use super::linear::{looks_like_linear, read_linear};
use super::plan::{ImportPlan, IMPORT_MAX_BYTES};
use super::todoist::{looks_like_todoist, read_todoist};
use super::trello::{looks_like_trello, read_trello};

const MB: usize = 1024 * 1024;

/// A file's size against the limit, before reading it.
pub fn size_problem(bytes: usize) -> Option<String> {
    (bytes > IMPORT_MAX_BYTES).then(|| {
        format!(
            "This file is {:.1} MB. Moduo reads export files up to {} MB: export one project or board at a time.",
            bytes as f64 / MB as f64,
            IMPORT_MAX_BYTES / MB
        )
    })
}

/// A file's text → its plan, or why not. `zone` is Time & region's; `now` reads Todoist's dates
/// in words (None: now, in `zone`).
pub fn read_import_text(
    name: &str,
    text: &str,
    zone: &str,
    now: Option<&ZonedDateTime>,
) -> Result<ImportPlan, String> {
    if let Some(sized) = size_problem(text.len()) {
        return Err(sized);
    }
    let trimmed = text.trim_start();
    let trimmed = trimmed.strip_prefix('\u{feff}').unwrap_or(trimmed);
    if trimmed.starts_with('{') || trimmed.starts_with('[') {
        let Ok(data) = serde_json::from_str::<serde_json::Value>(trimmed) else {
            return Err("This JSON file can't be read. Export the board again from Trello.".into());
        };
        if looks_like_trello(&data) {
            return done(read_trello(&data, name, zone));
        }
        return Err(
            "This JSON isn't a Trello board export. Moduo reads Trello's board JSON.".into(),
        );
    }
    let first = trimmed.split(['\r', '\n']).next().unwrap_or("");
    let header: Vec<String> = parse_csv_rows(first)
        .into_iter()
        .next()
        .unwrap_or_default()
        .iter()
        .map(|h| h.trim().to_string())
        .collect();
    let fallback;
    let now = match now {
        Some(n) => n,
        None => {
            fallback =
                Timestamp::now().to_zoned_datetime(TimeZone::get(zone).unwrap_or(TimeZone::UTC));
            &fallback
        }
    };
    if looks_like_todoist(&header) {
        return done(read_todoist(trimmed, name, now));
    }
    if looks_like_linear(&header) {
        return done(read_linear(trimmed, name));
    }
    if looks_like_jira(&header) {
        return done(read_jira(trimmed, name));
    }
    if looks_like_asana(&header) {
        return done(read_asana(trimmed, name));
    }
    Err("We don't recognise this file. Moduo reads Todoist and Asana project CSVs, Trello board JSON, and Linear and Jira issue CSVs.".into())
}

fn done(plan: ImportPlan) -> Result<ImportPlan, String> {
    if plan.projects.is_empty() {
        return Err("There are no tasks in this file to bring in.".into());
    }
    Ok(plan)
}
