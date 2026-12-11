//! What a health event may carry: an allowlist, applied to every event on its way out (the
//! SDK's `before_send` runs it on panics too). Anything else, a person, a workspace, text, is
//! dropped, and the distinct id is always the install id.

use serde_json::{Map, Value};

use crate::{Facts, HealthEvent};

/// A panic message is cut to this many characters.
pub const MESSAGE_LIMIT: usize = 200;

/// The events that may leave the app.
pub const EVENTS: [&str; 4] = [
    "$exception",
    "native_launch",
    "native_unclean_exit",
    "native_update_rejected",
];

/// The properties the SDK or this crate set that may leave the app, beside [`Facts`]'.
const KEPT: [&str; 14] = [
    "$exception_list",
    "$exception_level",
    "$exception_fingerprint",
    "$exception_panic_file",
    "$exception_panic_line",
    "$exception_panic_column",
    "$debug_images",
    "$lib",
    "$lib_version",
    "crash_report",
    "crash_report_file",
    "crashed_build",
    "rejected_build",
    "reason",
];

/// The event as it may leave the app, or None when it is not a health event.
pub fn shape(
    name: &str,
    mut properties: Map<String, Value>,
    facts: &Facts,
    install_id: &str,
) -> Option<HealthEvent> {
    if !EVENTS.contains(&name) {
        return None;
    }
    properties.retain(|key, _| KEPT.contains(&key.as_str()));
    if let Some(Value::Array(items)) = properties.get_mut("$exception_list") {
        for item in items {
            if let Some(Value::String(value)) = item.get_mut("value") {
                cut(value, MESSAGE_LIMIT);
            }
        }
    }
    facts.write_into(&mut properties);
    Some(HealthEvent {
        name: name.to_string(),
        distinct_id: install_id.to_string(),
        properties,
    })
}

/// Keeps the first `limit` characters.
fn cut(text: &mut String, limit: usize) {
    if let Some((at, _)) = text.char_indices().nth(limit) {
        text.truncate(at);
    }
}

impl Facts {
    fn write_into(&self, properties: &mut Map<String, Value>) {
        properties.insert("version".into(), self.version.clone().into());
        properties.insert("build".into(), self.build.into());
        properties.insert("git_sha".into(), self.git_sha.clone().into());
        properties.insert("channel".into(), self.channel.clone().into());
        properties.insert("arch".into(), self.arch.clone().into());
        properties.insert("os_version".into(), self.os_version.clone().into());
    }
}

/// `text` with the home folder written as `~`, plain and JSON-escaped (`.ips` reports write
/// `\/Users\/name`): crash reports and stack frames quote paths under it.
pub fn without_home(text: &str, home: Option<&std::path::Path>) -> String {
    let Some(home) = home
        .and_then(|h| h.to_str())
        .map(|h| h.trim_end_matches('/'))
        .filter(|h| h.len() > 1)
    else {
        return text.to_string();
    };
    text.replace(home, "~")
        .replace(&home.replace('/', "\\/"), "~")
}

/// Every string in `value` [`without_home`] (a panic's frames and loaded images name files).
pub fn redact_home(value: &mut Value, home: Option<&std::path::Path>) {
    match value {
        Value::String(text) => {
            if home.is_some() {
                *text = without_home(text, home);
            }
        }
        Value::Array(items) => items.iter_mut().for_each(|v| redact_home(v, home)),
        Value::Object(map) => map.values_mut().for_each(|v| redact_home(v, home)),
        _ => {}
    }
}

/// Identifiers in an `.ips` report that outlive this install (one per Mac, or per boot): their
/// values are blanked so the report can't be linked beyond the install id.
const MACHINE_IDS: [&str; 3] = ["crashReporterKey", "bootSessionUUID", "sleepWakeUUID"];

/// `text` with [`MACHINE_IDS`]' values blanked (`"key" : "value"` in the report's JSON).
pub fn without_machine_ids(text: &str) -> String {
    let mut out = text.to_string();
    for key in MACHINE_IDS {
        let quoted = format!("\"{key}\"");
        let mut from = 0;
        while let Some(found) = out[from..].find(&quoted) {
            let after_key = from + found + quoted.len();
            let rest = &out[after_key..];
            let value_at = rest
                .find(|c: char| !c.is_whitespace() && c != ':')
                .map(|i| after_key + i);
            from = after_key;
            let Some(open) = value_at.filter(|&i| out[i..].starts_with('"')) else {
                continue;
            };
            let Some(len) = out[open + 1..].find('"') else {
                break;
            };
            out.replace_range(open + 1..open + 1 + len, "");
            from = open + 2;
        }
    }
    out
}
