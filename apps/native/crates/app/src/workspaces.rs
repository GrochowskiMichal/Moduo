//! Workspaces after sign-in (`workspace-provider.tsx`, `workspace-mappers.ts`,
//! `remembered-workspaces.ts`): the person's workspaces with their module access, the one that
//! opens (the last selected, else the first), and the list kept on this device so the app opens
//! offline. An empty answer proves nothing (a request without the person's token reads as none),
//! so it never replaces a remembered list. Every call is the signed-in person's.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use moduo_supabase::{Client, Error};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The modules a workspace can open, in rail order.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Module {
    Tasks,
    Notes,
    Calendar,
    Contacts,
    Chat,
}

impl Module {
    pub const ALL: [Module; 5] = [
        Self::Tasks,
        Self::Notes,
        Self::Calendar,
        Self::Contacts,
        Self::Chat,
    ];

    fn key(self) -> &'static str {
        match self {
            Self::Tasks => "tasks",
            Self::Notes => "notes",
            Self::Calendar => "calendar",
            Self::Contacts => "contacts",
            Self::Chat => "chat",
        }
    }
}

/// What a person may do in one module.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Access {
    None,
    View,
    Edit,
    Admin,
}

/// One workspace as this person sees it. Names, role and access only: never a token.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Workspace {
    pub id: String,
    pub name: String,
    /// owner, admin, editor or viewer.
    pub role: String,
    pub access: HashMap<Module, Access>,
}

impl Workspace {
    pub fn access(&self, module: Module) -> Access {
        self.access.get(&module).copied().unwrap_or(Access::None)
    }

    /// The modules this person can open; "none" hides one.
    pub fn visible_modules(&self) -> Vec<Module> {
        Module::ALL
            .into_iter()
            .filter(|m| self.access(*m) != Access::None)
            .collect()
    }
}

fn normalize_role(role: Option<&str>) -> String {
    match role {
        Some("member") => "editor".into(),
        Some(r @ ("owner" | "admin" | "editor" | "viewer")) => r.into(),
        _ => "viewer".into(),
    }
}

/// A member row from before per-key permissions (`legacyPerms`): a lane of view or edit, capped
/// at view for a viewer; never admin for anyone but the owner.
fn legacy_lane(perm: Option<&str>, viewer: bool) -> Access {
    match perm {
        Some("none") => Access::None,
        Some("read" | "view") => Access::View,
        _ if viewer => Access::View,
        _ => Access::Edit,
    }
}

/// A `workspaces` row with its `workspace_members(*)` (`mapWorkspace`).
pub fn map_workspace(row: &Value, user_id: &str) -> Option<Workspace> {
    let id = row.get("id")?.as_str()?.to_string();
    let name = row
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let members = row.get("workspace_members").and_then(Value::as_array);
    let mine = members.and_then(|m| {
        m.iter()
            .find(|m| m.get("user_id").and_then(Value::as_str) == Some(user_id))
    });
    let is_owner = row.get("owner_id").and_then(Value::as_str) == Some(user_id);
    // A bare row with no roster (a create's answer) is its creating owner's.
    let owner_like = is_owner || (mine.is_none() && members.is_none());
    let mut access = HashMap::new();
    for module in Module::ALL {
        let lane = if owner_like {
            Access::Admin
        } else if let Some(m) = mine {
            match m.get("perms").and_then(Value::as_array) {
                Some(perms) => {
                    let has = |a: &str| {
                        perms
                            .iter()
                            .any(|p| p.as_str() == Some(&format!("{}.{a}", module.key())))
                    };
                    if has("create") || has("edit") || has("delete") {
                        Access::Edit
                    } else if has("view") {
                        Access::View
                    } else {
                        Access::None
                    }
                }
                None => {
                    // Before per-key permissions: the notes lane for notes, the tasks lane for
                    // tasks, calendar and contacts; chat follows the role.
                    let viewer = normalize_role(m.get("role").and_then(Value::as_str)) == "viewer";
                    match module {
                        Module::Notes => {
                            legacy_lane(m.get("permissions_notes").and_then(Value::as_str), viewer)
                        }
                        Module::Chat => {
                            if viewer {
                                Access::View
                            } else {
                                Access::Edit
                            }
                        }
                        _ => {
                            legacy_lane(m.get("permissions_tasks").and_then(Value::as_str), viewer)
                        }
                    }
                }
            }
        } else {
            Access::None
        };
        access.insert(module, lane);
    }
    let role = if is_owner {
        "owner".into()
    } else {
        normalize_role(
            mine.and_then(|m| m.get("role"))
                .and_then(Value::as_str)
                .or(Some("owner")),
        )
    };
    Some(Workspace {
        id,
        name,
        role,
        access,
    })
}

/// A workspace's task key and its earlier keys (`task_key`, `task_key_aliases`): "MOD-142" names
/// a task by them. Kept with the list, so a handle opens from what's loaded offline too (NT-55).
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct TaskKey {
    pub key: Option<String>,
    #[serde(default)]
    pub aliases: Vec<String>,
}

/// The task key of a `workspaces` row.
pub fn task_key_of(row: &Value) -> TaskKey {
    TaskKey {
        key: row
            .get("task_key")
            .and_then(Value::as_str)
            .filter(|k| !k.is_empty())
            .map(str::to_string),
        aliases: row
            .get("task_key_aliases")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|v| v.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default(),
    }
}

#[derive(Default, Serialize, Deserialize)]
struct PersonEntry {
    selected: Option<String>,
    list: Vec<Workspace>,
    /// Each workspace's task key, by id.
    #[serde(default)]
    keys: HashMap<String, TaskKey>,
}

/// `workspaces.json` in the data folder: each person's selection and remembered list, keyed by user
/// id (one file for the device; a person only ever reads their own entry).
pub struct WorkspaceStore {
    path: PathBuf,
    lock: Mutex<()>,
}

impl WorkspaceStore {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            path: data_dir.join("workspaces.json"),
            lock: Mutex::new(()),
        }
    }

    /// Everyone's entries. A file that does not read is moved aside, never silently overwritten.
    fn read(&self) -> HashMap<String, PersonEntry> {
        let Ok(text) = std::fs::read_to_string(&self.path) else {
            return HashMap::new();
        };
        serde_json::from_str(&text).unwrap_or_else(|_| {
            let _ = std::fs::rename(&self.path, self.path.with_extension("json.unreadable"));
            HashMap::new()
        })
    }

    fn write(&self, all: &HashMap<String, PersonEntry>) -> std::io::Result<()> {
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let tmp = self.path.with_extension("json.tmp");
        std::fs::write(
            &tmp,
            serde_json::to_vec(all).map_err(std::io::Error::other)?,
        )?;
        std::fs::rename(tmp, &self.path)
    }

    fn update(&self, user_id: &str, f: impl FnOnce(&mut PersonEntry)) -> std::io::Result<()> {
        let _held = self
            .lock
            .lock()
            .map_err(|_| std::io::Error::other("store lock"))?;
        let mut all = self.read();
        f(all.entry(user_id.to_string()).or_default());
        self.write(&all)
    }

    pub fn select(&self, user_id: &str, workspace_id: &str) -> std::io::Result<()> {
        self.update(user_id, |e| e.selected = Some(workspace_id.to_string()))
    }

    pub fn selected(&self, user_id: &str) -> Option<String> {
        self.read().remove(user_id).and_then(|e| e.selected)
    }

    /// This person's remembered list (another person's is never read).
    pub fn remembered(&self, user_id: &str) -> Option<Vec<Workspace>> {
        self.read()
            .remove(user_id)
            .map(|e| e.list)
            .filter(|l| !l.is_empty())
    }

    fn remember(
        &self,
        user_id: &str,
        list: &[Workspace],
        keys: HashMap<String, TaskKey>,
    ) -> std::io::Result<()> {
        self.update(user_id, |e| {
            e.list = list.to_vec();
            e.keys = keys;
        })
    }

    /// A workspace's task key as last read (none known: the default).
    pub fn task_key(&self, user_id: &str, workspace_id: &str) -> TaskKey {
        self.read()
            .remove(user_id)
            .and_then(|mut e| e.keys.remove(workspace_id))
            .unwrap_or_default()
    }

    /// Forgets this person (sign-out, NF-31).
    pub fn forget(&self, user_id: &str) -> std::io::Result<()> {
        let _held = self
            .lock
            .lock()
            .map_err(|_| std::io::Error::other("store lock"))?;
        let mut all = self.read();
        all.remove(user_id);
        self.write(&all)
    }
}

/// The list and the workspace that opens.
#[derive(Clone, Debug, PartialEq)]
pub struct WorkspaceState {
    pub list: Vec<Workspace>,
    /// None: no workspace yet, onboarding creates the first.
    pub selected: Option<Workspace>,
}

async fn read_rows(client: &Client) -> Result<Vec<Value>, Error> {
    client
        .from("workspaces")
        .select("*,workspace_members(*)")
        .is_null("deleted_at")
        .fetch()
        .await
}

fn list_of(rows: &[Value], user_id: &str) -> Vec<Workspace> {
    rows.iter()
        .filter_map(|r| map_workspace(r, user_id))
        .collect()
}

async fn read_list(client: &Client, user_id: &str) -> Result<Vec<Workspace>, Error> {
    Ok(list_of(&read_rows(client).await?, user_id))
}

/// Reads the workspaces, keeps a non-empty answer, and picks the one that opens.
pub async fn load(
    client: &Client,
    user_id: &str,
    store: &WorkspaceStore,
) -> Result<WorkspaceState, Error> {
    let remembered = store.remembered(user_id);
    let list = match read_rows(client)
        .await
        .map(|rows| (list_of(&rows, user_id), rows))
    {
        Ok((list, rows)) if !list.is_empty() => {
            let keys = rows
                .iter()
                .filter_map(|r| Some((r.get("id")?.as_str()?.to_string(), task_key_of(r))))
                .collect();
            let _ = store.remember(user_id, &list, keys);
            list
        }
        // An empty answer proves nothing: keep what this device has.
        Ok(_) => remembered.unwrap_or_default(),
        Err(Error::Network) => remembered.ok_or(Error::Network)?,
        Err(e) => return Err(e),
    };
    let last = store.selected(user_id);
    let selected = last
        .and_then(|id| list.iter().find(|w| w.id == id).cloned())
        .or_else(|| list.first().cloned());
    if let Some(w) = &selected {
        let _ = store.select(user_id, &w.id);
    }
    Ok(WorkspaceState { list, selected })
}

/// Creates the first workspace, only while the person still has none. False when one appeared.
pub async fn create_first(client: &Client, user_id: &str, name: &str) -> Result<bool, Error> {
    if !read_list(client, user_id).await?.is_empty() {
        return Ok(false);
    }
    let name = match name.trim() {
        "" => "My workspace",
        n => n,
    };
    client
        .from("workspaces")
        .insert(serde_json::json!({ "name": name, "owner_id": user_id }))
        .await?;
    Ok(true)
}
