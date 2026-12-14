//! The Tasks structure ops' shapes (NT-34, `runtime.web.structure.ts`): the project fields an op
//! takes, what a delete did, Recently deleted and the structure read. The ops themselves (the
//! `p_*` names, the server functions and tables) live in `moduo_tasks_supabase::structure` (NB-2).

use moduo_contracts::model::{Area, Bucket, Section, Team, TeamMember};
use serde_json::{json, Map, Value};

/// The project fields an op takes; only the set ones are written.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ProjectFields {
    pub name: Option<String>,
    pub status: Option<String>,
    pub starts_on: Option<Option<String>>,
    pub target_on: Option<Option<String>>,
    pub lead_id: Option<Option<String>>,
    pub client_contact_id: Option<Option<String>>,
    pub client_company_id: Option<Option<String>>,
    pub area_id: Option<Option<String>>,
    pub position: Option<String>,
    /// A label hue name; None = neutral.
    pub color: Option<Option<String>>,
    /// Archive (true) or unarchive (false).
    pub archived: Option<bool>,
    pub description: Option<Option<String>>,
}

fn put(out: &mut Map<String, Value>, key: &str, v: &Option<Option<String>>) {
    if let Some(v) = v {
        out.insert(key.into(), v.clone().map_or(Value::Null, Value::String));
    }
}

/// Project fields as the ops take them (snake_case, only the keys given).
pub fn project_fields_to_op(f: &ProjectFields) -> Map<String, Value> {
    let mut out = Map::new();
    if let Some(n) = &f.name {
        out.insert("name".into(), json!(n));
    }
    if let Some(s) = &f.status {
        out.insert("status".into(), json!(s));
    }
    put(&mut out, "starts_on", &f.starts_on);
    put(&mut out, "target_on", &f.target_on);
    put(&mut out, "lead_id", &f.lead_id);
    put(&mut out, "client_contact_id", &f.client_contact_id);
    put(&mut out, "client_company_id", &f.client_company_id);
    put(&mut out, "area_id", &f.area_id);
    if let Some(p) = &f.position {
        out.insert("position".into(), json!(p));
    }
    put(&mut out, "color", &f.color);
    put(&mut out, "description", &f.description);
    // The server stamps the time; any value archives, null unarchives.
    if let Some(a) = f.archived {
        out.insert(
            "archived_at".into(),
            if a { json!("now") } else { Value::Null },
        );
    }
    out
}

/// What `projects_op_delete` did.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProjectDeleted {
    pub moved: i64,
    pub deleted: i64,
    pub notified: i64,
    pub restorable: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TrashEntity {
    Bucket,
    Task,
}

impl TrashEntity {
    pub fn as_str(self) -> &'static str {
        match self {
            TrashEntity::Bucket => "bucket",
            TrashEntity::Task => "task",
        }
    }
}

/// The structure the Tasks bundle carries.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Structure {
    pub areas: Vec<Area>,
    pub sections: Vec<Section>,
    pub teams: Vec<Team>,
    pub team_members: Vec<TeamMember>,
}

/// A project in Recently deleted, with its batch and the tasks its delete moved.
#[derive(Clone, Debug, PartialEq)]
pub struct TrashBucket {
    pub bucket: Bucket,
    pub batch_id: Option<String>,
    pub moved_task_ids: Vec<String>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Trash {
    pub buckets: Vec<TrashBucket>,
    pub task_ids: Vec<String>,
}

/// How far back Recently deleted reaches.
pub const TRASH_DAYS: i64 = 30;
