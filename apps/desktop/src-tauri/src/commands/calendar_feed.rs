//! Outlook's change feed for the desktop sync (macro-calendar-change-feed): the
//! Rust twin of `supabase/functions/_shared/calendar-feed.ts` and
//! `microsoftCalendarFeed` in `_shared/microsoft-calendar.ts`, writing the same
//! cursor JSON so the web and the desktop carry on from each other's cursor.
//!
//! Per calendar: with a deltaLink whose range still covers the sync window, read
//! one Graph delta round (only what changed); otherwise walk
//! `calendarView/delta` over the snapshot range (the window plus a month), which
//! may infer deletions only inside that range (a scope). An `@removed` entry also
//! means "left the view", so each is read back: only a 404 is a deletion. 410, or
//! a 400 naming a stale sync state, drops the deltaLink for one full snapshot.

use std::collections::{BTreeMap, HashSet};

use chrono::{DateTime, Duration, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;

const GRAPH: &str = "https://graph.microsoft.com/v1.0";
/// How far past the sync window a snapshot reaches (SNAPSHOT_SLACK_DAYS on the web).
const SNAPSHOT_SLACK_DAYS: i64 = 30;
const DELTA_PAGE_CAP: usize = 200;
const EVENT_FIELDS: &str =
    "id,subject,start,end,isAllDay,isCancelled,bodyPreview,location,recurrence,onlineMeeting";
const GONE_CODES: [&str; 4] = [
    "syncstatenotfound",
    "resyncrequired",
    "syncstateinvalid",
    "invaliddeltatoken",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorEntry {
    pub token: String,
    pub time_min: String,
    pub time_max: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedScope {
    pub calendar_id: String,
    pub time_min: String,
    pub time_max: String,
}

/// An event Graph says is gone, on the calendar that said so.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedRemoval {
    pub calendar_id: String,
    pub id: String,
}

/// The app's `ProviderChanges`.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedAnswer {
    pub events: Vec<Value>,
    pub removed: Vec<FeedRemoval>,
    pub scopes: Vec<FeedScope>,
    pub cursor: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct CursorJson {
    v: u8,
    calendars: BTreeMap<String, CursorEntry>,
}

fn parse_instant(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|d| d.with_timezone(&Utc))
}

fn iso(value: DateTime<Utc>) -> String {
    value.to_rfc3339_opts(SecondsFormat::Millis, true)
}

/// The stored cursor by calendar tag; anything unreadable is no cursor (a full snapshot).
pub fn read_cursor(raw: Option<&str>) -> BTreeMap<String, CursorEntry> {
    let Some(raw) = raw.filter(|r| !r.is_empty()) else {
        return BTreeMap::new();
    };
    match serde_json::from_str::<CursorJson>(raw) {
        Ok(parsed)
            if parsed.v == 1
                && parsed.calendars.values().all(|e| {
                    !e.token.is_empty()
                        && parse_instant(&e.time_min).is_some()
                        && parse_instant(&e.time_max).is_some()
                }) =>
        {
            parsed.calendars
        }
        _ => BTreeMap::new(),
    }
}

/// The cursor to store; None when no calendar has one.
pub fn write_cursor(entries: BTreeMap<String, CursorEntry>) -> Option<String> {
    if entries.is_empty() {
        return None;
    }
    serde_json::to_string(&CursorJson {
        v: 1,
        calendars: entries,
    })
    .ok()
}

/// The range a full snapshot enumerates for a sync window.
pub fn snapshot_range(time_min: DateTime<Utc>, time_max: DateTime<Utc>) -> (String, String) {
    (
        iso(time_min),
        iso(time_max + Duration::days(SNAPSHOT_SLACK_DAYS)),
    )
}

/// Whether a cursor's range still covers the window, so its delta round is enough.
pub fn covers(entry: &CursorEntry, time_min: DateTime<Utc>, time_max: DateTime<Utc>) -> bool {
    match (
        parse_instant(&entry.time_min),
        parse_instant(&entry.time_max),
    ) {
        (Some(min), Some(max)) => min <= time_min && max >= time_max,
        _ => false,
    }
}

/// Only Graph links are followed: the bearer token never goes anywhere else.
fn on_graph(link: &str) -> bool {
    link.starts_with(&format!("{GRAPH}/"))
}

enum DeltaError {
    Gone,
    Failed(String),
}

struct Round {
    items: Vec<Value>,
    removed: Vec<String>,
    delta_link: String,
}

async fn delta_get(
    client: &reqwest::Client,
    access_token: &str,
    url: &str,
) -> Result<Value, DeltaError> {
    let resp = client
        .get(url)
        .bearer_auth(access_token)
        .header("Prefer", "outlook.timezone=\"UTC\", odata.maxpagesize=250")
        .send()
        .await
        .map_err(|e| DeltaError::Failed(format!("microsoft_events_request_failed:{e}")))?;
    let status = resp.status();
    if status.is_success() {
        return resp
            .json::<Value>()
            .await
            .map_err(|e| DeltaError::Failed(format!("microsoft_events_parse_failed:{e}")));
    }
    if status.as_u16() == 410 {
        return Err(DeltaError::Gone);
    }
    let body = resp.text().await.unwrap_or_default().to_lowercase();
    if status.as_u16() == 400 && GONE_CODES.iter().any(|code| body.contains(code)) {
        return Err(DeltaError::Gone);
    }
    Err(DeltaError::Failed(format!(
        "microsoft_events_failed:{}",
        status.as_u16()
    )))
}

async fn delta_round(
    client: &reqwest::Client,
    access_token: &str,
    first: String,
) -> Result<Round, DeltaError> {
    let mut items = Vec::new();
    let mut removed = Vec::new();
    let mut next = first;
    for _ in 0..DELTA_PAGE_CAP {
        let page = delta_get(client, access_token, &next).await?;
        for item in page
            .get("value")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
        {
            let Some(id) = item
                .get("id")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            if item.get("@removed").is_some_and(|v| !v.is_null()) {
                removed.push(id.to_string());
            } else {
                items.push(item);
            }
        }
        if let Some(link) = page.get("@odata.deltaLink").and_then(Value::as_str) {
            if on_graph(link) {
                return Ok(Round {
                    items,
                    removed,
                    delta_link: link.to_string(),
                });
            }
        }
        match page.get("@odata.nextLink").and_then(Value::as_str) {
            Some(link) if on_graph(link) => next = link.to_string(),
            _ => return Err(DeltaError::Failed("microsoft_delta_incomplete".into())),
        }
    }
    // A round cut short must never read as complete.
    Err(DeltaError::Failed(
        "calendar_feed_too_large:microsoft_delta".into(),
    ))
}

/// One event read back on its calendar; None when Graph no longer has it there.
async fn event_or_none(
    client: &reqwest::Client,
    access_token: &str,
    cal_id: &str,
    id: &str,
) -> Result<Option<Value>, String> {
    let url = format!(
        "{GRAPH}/me/calendars/{}/events/{}?$select={EVENT_FIELDS}",
        urlencoding_component(cal_id),
        urlencoding_component(id)
    );
    let resp = client
        .get(&url)
        .bearer_auth(access_token)
        .header("Prefer", "outlook.timezone=\"UTC\"")
        .send()
        .await
        .map_err(|e| format!("microsoft_event_request_failed:{e}"))?;
    if resp.status().as_u16() == 404 {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!("microsoft_event_failed:{}", resp.status().as_u16()));
    }
    resp.json::<Value>()
        .await
        .map(Some)
        .map_err(|e| format!("microsoft_event_parse_failed:{e}"))
}

/// Percent-encode one path segment (Graph ids carry `=`, `/` and `+`).
fn urlencoding_component(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn tagged(mut event: Value, tag: &str) -> Value {
    if let Some(obj) = event.as_object_mut() {
        obj.insert("calendarId".into(), Value::String(tag.to_string()));
    }
    event
}

/// A new delta round over the snapshot range.
async fn snapshot_round(
    client: &reqwest::Client,
    access_token: &str,
    cal_id: &str,
    min: &str,
    max: &str,
) -> Result<Round, String> {
    let mut url = reqwest::Url::parse(&format!(
        "{GRAPH}/me/calendars/{}/calendarView/delta",
        urlencoding_component(cal_id)
    ))
    .map_err(|e| format!("microsoft_delta_url:{e}"))?;
    url.query_pairs_mut()
        .append_pair("startDateTime", min)
        .append_pair("endDateTime", max);
    match delta_round(client, access_token, url.to_string()).await {
        Ok(r) => Ok(r),
        Err(DeltaError::Gone) => Err("microsoft_delta_gone".into()),
        Err(DeltaError::Failed(e)) => Err(e),
    }
}

/// Every calendar of one Outlook login, as one answer for the sync.
pub async fn outlook_changes(
    client: &reqwest::Client,
    access_token: &str,
    account_id: &str,
    calendar_ids: Vec<String>,
    time_min: DateTime<Utc>,
    time_max: DateTime<Utc>,
    cursor: Option<&str>,
) -> Result<FeedAnswer, String> {
    let previous = read_cursor(cursor);
    let mut next = BTreeMap::new();
    let mut answer = FeedAnswer::default();
    let mut listed = HashSet::new();
    for cal_id in calendar_ids {
        let tag = format!("{account_id}:{cal_id}");
        listed.insert(tag.clone());
        let entry = previous.get(&tag).filter(|e| on_graph(&e.token));
        // A window the cursor no longer covers still drains its round first, so
        // an event moved out of the new snapshot's range since is read back.
        let drained = match entry {
            Some(e) => match delta_round(client, access_token, e.token.clone()).await {
                Ok(r) => Some(r),
                Err(DeltaError::Gone) => None,
                Err(DeltaError::Failed(err)) => return Err(err),
            },
            None => None,
        };
        let incremental = drained.is_some() && entry.is_some_and(|e| covers(e, time_min, time_max));
        let (min, max, round) = if incremental {
            let e = entry.expect("incremental has an entry");
            (
                e.time_min.clone(),
                e.time_max.clone(),
                drained.expect("incremental has a round"),
            )
        } else {
            let (min, max) = snapshot_range(time_min, time_max);
            let snapshot = snapshot_round(client, access_token, &cal_id, &min, &max).await?;
            answer.scopes.push(FeedScope {
                calendar_id: tag.clone(),
                time_min: min.clone(),
                time_max: max.clone(),
            });
            let round = match drained {
                Some(old) => Round {
                    items: old.items.into_iter().chain(snapshot.items).collect(),
                    removed: old.removed.into_iter().chain(snapshot.removed).collect(),
                    delta_link: snapshot.delta_link,
                },
                None => snapshot,
            };
            (min, max, round)
        };
        for item in round.items {
            answer.events.push(tagged(item, &tag));
        }
        for id in round.removed {
            match event_or_none(client, access_token, &cal_id, &id).await? {
                Some(still) => answer.events.push(tagged(still, &tag)),
                None => answer.removed.push(FeedRemoval {
                    calendar_id: tag.clone(),
                    id,
                }),
            }
        }
        next.insert(
            tag,
            CursorEntry {
                token: round.delta_link,
                time_min: min,
                time_max: max,
            },
        );
    }
    // A calendar the login no longer lists: its mirrored events go, as before.
    for tag in previous.keys().filter(|t| !listed.contains(*t)) {
        answer.scopes.push(FeedScope {
            calendar_id: tag.clone(),
            time_min: "1970-01-01T00:00:00.000Z".into(),
            time_max: "9999-12-31T00:00:00.000Z".into(),
        });
    }
    answer.cursor = write_cursor(next);
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(s: &str) -> DateTime<Utc> {
        parse_instant(s).unwrap()
    }

    #[test]
    fn cursor_round_trips_and_reads_junk_as_empty() {
        let mut entries = BTreeMap::new();
        entries.insert(
            "outlook:jo@example.com:cal-1".to_string(),
            CursorEntry {
                token: format!("{GRAPH}/me/calendars/cal-1/calendarView/delta?$deltatoken=d"),
                time_min: "2026-11-01T00:00:00.000Z".into(),
                time_max: "2027-04-30T00:00:00.000Z".into(),
            },
        );
        let written = write_cursor(entries.clone()).unwrap();
        assert_eq!(read_cursor(Some(&written)), entries);
        assert!(read_cursor(None).is_empty());
        assert!(read_cursor(Some("not json")).is_empty());
        assert!(read_cursor(Some(r#"{"v":2,"calendars":{}}"#)).is_empty());
        assert!(read_cursor(Some(
            r#"{"v":1,"calendars":{"x":{"token":"","timeMin":"a","timeMax":"b"}}}"#
        ))
        .is_empty());
        assert_eq!(write_cursor(BTreeMap::new()), None);
    }

    #[test]
    fn the_web_cursor_reads_here() {
        // What supabase/functions/_shared/calendar-feed.ts writeFeedCursor stores.
        let web = r#"{"v":1,"calendars":{"outlook:jo@example.com:cal-1":{"token":"https://graph.microsoft.com/v1.0/x","timeMin":"2026-11-01T00:00:00.000Z","timeMax":"2027-04-30T00:00:00.000Z"}}}"#;
        assert_eq!(read_cursor(Some(web)).len(), 1);
    }

    #[test]
    fn a_snapshot_reaches_a_month_past_the_window_and_covers_it_until_the_window_moves_past() {
        let (min, max) = snapshot_range(at("2026-11-01T00:00:00Z"), at("2027-03-31T00:00:00Z"));
        assert_eq!(min, "2026-11-01T00:00:00.000Z");
        assert_eq!(max, "2027-04-30T00:00:00.000Z");
        let entry = CursorEntry {
            token: "t".into(),
            time_min: min,
            time_max: max,
        };
        assert!(covers(
            &entry,
            at("2026-11-20T00:00:00Z"),
            at("2027-04-19T00:00:00Z")
        ));
        assert!(!covers(
            &entry,
            at("2026-12-15T00:00:00Z"),
            at("2027-05-14T00:00:00Z")
        ));
        assert!(!covers(
            &entry,
            at("2026-10-01T00:00:00Z"),
            at("2027-03-01T00:00:00Z")
        ));
    }

    #[test]
    fn links_off_graph_are_never_followed() {
        assert!(on_graph(
            "https://graph.microsoft.com/v1.0/me/calendarView/delta"
        ));
        assert!(!on_graph("https://graph.microsoft.com.evil.example/v1.0/x"));
        assert!(!on_graph("https://evil.example/delta"));
    }

    #[test]
    fn graph_ids_are_path_safe() {
        assert_eq!(urlencoding_component("AAMk=/+x"), "AAMk%3D%2F%2Bx");
    }
}
