//! What Tasks keeps outside the store: on this device, where you left Tasks per person and
//! workspace (`tasks-places.json`) and the Display chosen per place (`tasks-display.json`); in the
//! synced preferences, the Inbox's snoozes (`tasksInbox.snoozed`), the folds
//! (`prefs::domain::tasks_folds`), the project order (MOD-38) and the first visit's stamps
//! (`firstVisit.tasks`, `tasksOnboarding.welcomeSeenAt`).
//!
//! The traps this file exists for:
//!   - **One person's place never leaks to another on the same device**: every device entry is
//!     keyed `<user>:<workspace>` (or `<user>:<display key>`).
//!   - **The first visit is decided once per person** (`first_visit_decision`), and only once the synced
//!     preferences have reconciled (`SyncedPrefs::ready`): before that a new device's copy says
//!     "never seen", and the stamp would outdate the account's copy.

use std::collections::HashMap;
use std::path::Path;

use moduo_contracts::vocab::TasksRole;
use moduo_tasks_core::display::{tasks_display_key, TasksDisplay};
use moduo_tasks_core::inbox::InboxSnooze;
use moduo_tasks_core::onboarding::{
    first_visit_decision, marks_seen, FirstVisitDecision, FirstVisitGate,
};
use moduo_tasks_store::store::Snapshot;
use serde_json::{json, Map, Value};

use crate::prefs::DeviceStore;

/// Where you left Tasks, per person and workspace, on this device.
pub type PlacesFile = HashMap<String, String>;
/// The Display chosen per place (`tasks_display_key`), per person, on this device.
pub type DisplaysFile = HashMap<String, Value>;

/// The device files, or none (a test, a scene).
#[derive(Default)]
pub struct TasksFiles {
    places: Option<DeviceStore<PlacesFile>>,
    displays: Option<DeviceStore<DisplaysFile>>,
}

fn place_key(user: &str, workspace: &str) -> String {
    format!("{user}:{workspace}")
}

impl TasksFiles {
    pub fn new(data_dir: Option<&Path>) -> Self {
        Self {
            places: data_dir.map(|d| DeviceStore::new(d.join("tasks-places.json"))),
            displays: data_dir.map(|d| DeviceStore::new(d.join("tasks-display.json"))),
        }
    }

    /// The place this person left this workspace on.
    pub fn remembered(&self, user: &str, workspace: &str) -> Option<String> {
        self.places
            .as_ref()
            .and_then(|p| p.load().get(&place_key(user, workspace)).cloned())
    }

    pub fn remember(&self, user: &str, workspace: &str, place: &str) {
        let Some(store) = &self.places else { return };
        let key = place_key(user, workspace);
        let mut all = store.load();
        if all.get(&key).map(String::as_str) != Some(place) {
            all.insert(key, place.to_string());
            store.save_soon(&all);
        }
    }

    /// The Display this person chose for a place, if any.
    pub fn display(&self, user: &str, workspace: &str, place: &str) -> Option<TasksDisplay> {
        let (store, key) = (
            self.displays.as_ref()?,
            tasks_display_key(workspace, place)?,
        );
        let raw = store.load().get(&format!("{user}:{key}")).cloned()?;
        serde_json::from_value(raw).ok()
    }

    pub fn save_display(&self, user: &str, workspace: &str, place: &str, d: &TasksDisplay) {
        let (Some(store), Some(key)) = (&self.displays, tasks_display_key(workspace, place)) else {
            return;
        };
        let mut all = store.load();
        if let Ok(v) = serde_json::to_value(d) {
            all.insert(format!("{user}:{key}"), v);
            store.save_soon(&all);
        }
    }
}

/// This person's snoozes in a workspace.
pub fn snoozes_of(value: &Value, workspace: &str) -> Vec<(String, InboxSnooze)> {
    value["tasksInbox"]["snoozed"][workspace]
        .as_object()
        .map(|o| {
            o.iter()
                .filter_map(|(id, e)| {
                    Some((
                        id.clone(),
                        InboxSnooze {
                            until: e["until"].as_str()?.to_string(),
                            stamp: e["stamp"].as_str().map(String::from),
                        },
                    ))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn object_at<'a>(v: &'a mut Value, key: &str) -> &'a mut Value {
    if !v.is_object() {
        *v = json!({});
    }
    let slot = &mut v[key];
    if !slot.is_object() {
        *slot = json!({});
    }
    slot
}

/// Out of the Inbox until `until` (a day key).
pub fn set_snooze(value: &mut Value, workspace: &str, id: &str, until: &str) {
    let mine = object_at(
        object_at(object_at(value, "tasksInbox"), "snoozed"),
        workspace,
    );
    mine[id] = json!({ "until": until, "stamp": null });
}

fn stamped(v: &Value, key: &str) -> bool {
    v.get(key)
        .and_then(Value::as_str)
        .is_some_and(|s| !s.is_empty())
}

fn onboarding(value: &Value) -> Value {
    value.get("tasksOnboarding").cloned().unwrap_or(Value::Null)
}

/// The role answered in onboarding's O3 (`tasksOnboarding.role`), if any.
pub fn tasks_role(value: &Value) -> Option<TasksRole> {
    onboarding(value)
        .get("role")
        .and_then(Value::as_str)
        .and_then(TasksRole::parse)
}

/// When this person saw Tasks' first-visit modal (`firstVisitSeenAt`): `firstVisit.tasks`, or
/// the older `tasksOnboarding.welcomeSeenAt`, which counts as its stamp.
pub fn tasks_visit_seen(value: &Value) -> bool {
    value.get("firstVisit").is_some_and(|v| stamped(v, "tasks"))
        || stamped(&onboarding(value), "welcomeSeenAt")
}

/// `markFirstVisitSeen("tasks")`: stamps `firstVisit.tasks` and, for devices on an older build,
/// `tasksOnboarding.welcomeSeenAt`; the first stamp of each stays.
pub fn mark_tasks_visit_seen(value: &mut Value, at: &str) {
    if !value.is_object() {
        return;
    }
    let visits = object_at(value, "firstVisit");
    if !stamped(visits, "tasks") {
        visits["tasks"] = json!(at);
    }
    if !stamped(&onboarding(value), "welcomeSeenAt") {
        patch_onboarding(value, json!({ "welcomeSeenAt": at }));
    }
}

/// `patchOnboarding`: the keys given, over what's there.
pub fn patch_onboarding(value: &mut Value, fields: Value) {
    let Some(root) = value.as_object_mut() else {
        return;
    };
    let slot = root
        .entry("tasksOnboarding")
        .or_insert_with(|| Value::Object(Map::new()));
    if !slot.is_object() {
        *slot = Value::Object(Map::new());
    }
    if let (Some(o), Value::Object(f)) = (slot.as_object_mut(), fields) {
        o.extend(f);
    }
}

/// What an on-purpose open of Tasks does for this person now (`firstVisitDecision` with Tasks'
/// facts: its tasks came from the server, tasks of their own here).
pub fn first_visit(
    value: &Value,
    prefs_ready: bool,
    snap: &Snapshot,
    user: &str,
) -> FirstVisitDecision {
    first_visit_decision(FirstVisitGate {
        prefs_ready,
        module_ready: snap.loaded && !snap.from_cache && snap.rest_loaded,
        seen: tasks_visit_seen(value),
        experienced: snap.tasks.iter().any(|t| t.creator_id == user),
    })
}

/// Whether a decision stamps the first visit (shown once, so seen the moment it shows).
pub fn stamps_seen(d: FirstVisitDecision) -> bool {
    marks_seen(d)
}

/// The workspace's people from `workspace_members` rows: user id and display name; your own row
/// without a name reads as your email's name ("dev" for dev@moduo.local).
pub fn people_of(rows: &[Value], me: &str, my_email: Option<&str>) -> Vec<(String, String)> {
    let local = my_email
        .and_then(|e| e.trim().split('@').next())
        .map(|l| l.replace(['.', '_', '-'], " ").trim().to_string())
        .filter(|l| !l.is_empty());
    rows.iter()
        .filter_map(|r| {
            let id = r.get("user_id")?.as_str()?.to_string();
            let name = r
                .get("profiles")
                .and_then(|p| p.get("display_name"))
                .and_then(Value::as_str)
                .map(str::trim)
                .unwrap_or_default()
                .to_string();
            let name = match (&local, name.is_empty() && id == me) {
                (Some(l), true) => l.clone(),
                _ => name,
            };
            Some((id, name))
        })
        .collect()
}

/// The workspace's people (`listMembers`); None when unreadable (avatars stay on "?").
pub async fn read_people(
    client: moduo_supabase::Client,
    workspace: String,
    me: String,
    email: Option<String>,
) -> Option<Vec<(String, String)>> {
    let rows: Vec<Value> = client
        .from("workspace_members")
        .select("user_id,profiles(display_name)")
        .eq("workspace_id", &workspace)
        .fetch()
        .await
        .ok()?;
    Some(people_of(&rows, &me, email.as_deref()))
}

/// The CSV as saved: a UTF-8 byte-order mark, then the text (as the web app's Blob).
pub fn csv_bytes(csv: &str) -> Vec<u8> {
    let mut out = vec![0xEF, 0xBB, 0xBF];
    out.extend_from_slice(csv.as_bytes());
    out
}

/// A picked import file, read.
#[derive(Debug, PartialEq)]
pub enum PickedFile {
    Text { name: String, text: String },
    TooBig(usize),
    Unreadable(String),
}

/// Read a picked file (off the UI thread): too big is said before reading it.
pub fn read_picked(path: &Path) -> PickedFile {
    use moduo_tasks_core::importers::plan::IMPORT_MAX_BYTES;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    match std::fs::metadata(path) {
        Ok(m) if m.len() as usize > IMPORT_MAX_BYTES => PickedFile::TooBig(m.len() as usize),
        Ok(_) => match std::fs::read(path) {
            Ok(bytes) => PickedFile::Text {
                name,
                text: String::from_utf8_lossy(&bytes).into_owned(),
            },
            Err(e) => PickedFile::Unreadable(e.to_string()),
        },
        Err(e) => PickedFile::Unreadable(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_come_from_profiles_and_yours_from_your_email() {
        let rows = vec![
            json!({"user_id": "u1", "profiles": {"display_name": ""}}),
            json!({"user_id": "u2", "profiles": {"display_name": "Ana Kowalska"}}),
            json!({"user_id": "u3", "profiles": null}),
        ];
        assert_eq!(
            people_of(&rows, "u1", Some("pat.morgan@moduo.local")),
            vec![
                ("u1".into(), "pat morgan".into()),
                ("u2".into(), "Ana Kowalska".into()),
                ("u3".into(), String::new()),
            ]
        );
    }

    #[test]
    fn a_snooze_is_kept_per_workspace_and_read_back() {
        let mut v = json!({});
        set_snooze(&mut v, "w1", "t1", "2026-10-20");
        assert_eq!(
            snoozes_of(&v, "w1"),
            vec![(
                "t1".to_string(),
                InboxSnooze {
                    until: "2026-10-20".into(),
                    stamp: None
                }
            )]
        );
        assert!(snoozes_of(&v, "w2").is_empty());
    }

    #[test]
    fn tasks_older_welcome_stamp_counts_as_its_first_visit_and_both_are_written() {
        // `first-visit.test.ts`: "Tasks' earlier welcome counts as its first visit, and Tasks
        // keeps writing it".
        let older = json!({ "tasksOnboarding": { "welcomeSeenAt": "2026-10-13T09:00:00Z" } });
        assert!(tasks_visit_seen(&older));
        assert!(!tasks_visit_seen(&json!({})));
        assert!(tasks_visit_seen(
            &json!({ "firstVisit": { "tasks": "2026-12-01T09:00:00Z" } })
        ));

        let mut v = json!({ "tasksOnboarding": { "role": "creator" } });
        mark_tasks_visit_seen(&mut v, "2026-12-10T09:00:00Z");
        assert_eq!(v["firstVisit"]["tasks"], "2026-12-10T09:00:00Z");
        assert_eq!(
            v["tasksOnboarding"]["welcomeSeenAt"],
            "2026-12-10T09:00:00Z"
        );
        assert_eq!(v["tasksOnboarding"]["role"], "creator", "the rest stays");
        // The first stamp stays.
        mark_tasks_visit_seen(&mut v, "2026-12-11T09:00:00Z");
        assert_eq!(v["firstVisit"]["tasks"], "2026-12-10T09:00:00Z");
    }

    #[test]
    fn reads_the_role_onboarding_answered() {
        let v = json!({ "tasksOnboarding": { "role": "personal", "roleAt": "2026-12-01" } });
        assert_eq!(tasks_role(&v), Some(TasksRole::Personal));
        // "Something else", or a joiner never asked: no role.
        assert_eq!(
            tasks_role(&json!({ "tasksOnboarding": { "role": null } })),
            None
        );
        // A word this build doesn't know (the removed "pm") is no role.
        assert_eq!(
            tasks_role(&json!({ "tasksOnboarding": { "role": "pm" } })),
            None
        );
    }

    #[test]
    fn the_csv_starts_with_a_byte_order_mark() {
        assert_eq!(csv_bytes("a,b"), b"\xEF\xBB\xBFa,b");
    }
}
