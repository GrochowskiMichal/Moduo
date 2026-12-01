//! The Tasks structure ops (NT-34, `runtime.web.structure.ts`): areas, project fields, filing a
//! project into an area, deleting, Recently deleted and access, plus the small reads that carry
//! the structure. Each runs as the signed-in person; every write is an op (`*_op_*`).
//!
//! The traps it exists for: argument names are `p_*` and copied from the web client; a project
//! op never sends an owner, a workspace or an Inbox flag; the server stamps the archive time ("now");
//! a missing op fails loudly, never saves some other way; and a row this build can't read is left
//! out of a list, never thrown.

use std::collections::BTreeMap;

use jiff::{Timestamp, ToSpan};
use moduo_contracts::model::{Area, Bucket, Section, TaskWaitingEntry, Team, TeamMember};
use moduo_contracts::task_rows::{
    area_row_to_model, bucket_row_to_model, iso_string, section_row_to_model,
    task_waiting_row_to_model, team_member_row_to_model, team_row_to_model, RowError,
};
use moduo_supabase::{Client, Error, Order};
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
    fn as_str(self) -> &'static str {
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
/// The cap of one structure read.
const CAP: usize = 2000;

fn unreadable(e: RowError) -> Error {
    Error::Decode(e.to_string())
}

fn rows(data: Value) -> Vec<Value> {
    match data {
        Value::Array(r) => r,
        Value::Null => vec![],
        one => vec![one],
    }
}

fn known<T>(data: Value, map: impl Fn(&Value) -> Result<T, RowError>) -> Vec<T> {
    rows(data).iter().filter_map(|r| map(r).ok()).collect()
}

fn n(v: &Value) -> i64 {
    v.as_i64().unwrap_or(0)
}

/// The structure ops of one signed-in person.
pub struct StructureOps<'a> {
    client: &'a Client,
    user_id: &'a str,
}

impl<'a> StructureOps<'a> {
    pub fn new(client: &'a Client, user_id: &'a str) -> Self {
        Self { client, user_id }
    }

    async fn rpc(&self, f: &str, args: Value) -> Result<Value, Error> {
        self.client.rpc::<Value>(f, args).await
    }

    async fn one_bucket(&self, f: &str, args: Value) -> Result<Bucket, Error> {
        let row = rows(self.rpc(f, args).await?)
            .into_iter()
            .next()
            .ok_or_else(|| Error::Decode("The operation returned nothing.".into()))?;
        bucket_row_to_model(&row).map_err(unreadable)
    }

    async fn live(&self, table: &str, ws: &str, order: &str) -> Result<Vec<Value>, Error> {
        self.client
            .from(table)
            .select("*")
            .eq("workspace_id", ws)
            .is_null("deleted_at")
            .order(order, Order::Asc)
            .order("id", Order::Asc)
            .limit(CAP)
            .fetch()
            .await
    }

    // ── reads ──────────────────────────────────────────────────────────────

    pub async fn list_areas(&self, ws: &str) -> Result<Vec<Area>, Error> {
        Ok(known(
            Value::Array(self.live("areas", ws, "position").await?),
            area_row_to_model,
        ))
    }

    /// Areas, sections, teams and members in one go.
    pub async fn list_structure(&self, ws: &str) -> Result<Structure, Error> {
        let (a, s, t, m) = futures::try_join!(
            self.live("areas", ws, "position"),
            self.live("sections", ws, "position"),
            self.live("teams", ws, "name"),
            self.live("team_members", ws, "created_at"),
        )?;
        Ok(Structure {
            areas: known(Value::Array(a), area_row_to_model),
            sections: known(Value::Array(s), section_row_to_model),
            teams: known(Value::Array(t), team_row_to_model),
            team_members: known(Value::Array(m), team_member_row_to_model),
        })
    }

    pub async fn list_waiting(&self, ws: &str) -> Result<Vec<TaskWaitingEntry>, Error> {
        let r = self.live("task_waiting", ws, "since").await?;
        Ok(known(Value::Array(r), task_waiting_row_to_model))
    }

    /// My time blocks for the workspace (each person's own).
    pub async fn time_blocks(&self, ws: &str) -> Result<BTreeMap<String, String>, Error> {
        let r: Vec<Value> = self
            .client
            .from("user_preferences")
            .select("task_time_blocks")
            .eq("user_id", self.user_id)
            .limit(1)
            .fetch()
            .await?;
        let map = r
            .first()
            .and_then(|row| row["task_time_blocks"][ws].as_object().cloned())
            .unwrap_or_default();
        Ok(map
            .into_iter()
            .filter(|(k, _)| matches!(k.as_str(), "morning" | "afternoon" | "evening"))
            .filter_map(|(k, v)| v.as_str().map(|s| (k, s.to_string())))
            .collect())
    }

    // ── areas ──────────────────────────────────────────────────────────────

    pub async fn create_area(&self, ws: &str, name: &str) -> Result<Vec<Area>, Error> {
        let d = self
            .rpc(
                "areas_op_create",
                json!({"p_workspace_id": ws, "p_name": name, "p_color": null}),
            )
            .await?;
        Ok(known(d, area_row_to_model))
    }

    /// Rename (`name`) or delete (`deleted`) an area; its projects become area-less.
    pub async fn update_area(
        &self,
        ws: &str,
        area_id: &str,
        name: Option<&str>,
        deleted: Option<bool>,
    ) -> Result<Vec<Area>, Error> {
        let mut patch = Map::new();
        if let Some(n) = name {
            patch.insert("name".into(), json!(n));
        }
        if let Some(d) = deleted {
            let at = if d {
                json!(iso_string(Timestamp::now()))
            } else {
                Value::Null
            };
            patch.insert("deleted_at".into(), at);
        }
        let d = self
            .rpc(
                "areas_op_update",
                json!({"p_workspace_id": ws, "p_area_id": area_id, "p_patch": patch}),
            )
            .await?;
        Ok(known(d, area_row_to_model))
    }

    pub async fn move_area(
        &self,
        ws: &str,
        area_id: &str,
        after: Option<&str>,
    ) -> Result<Vec<Area>, Error> {
        let d = self
            .rpc(
                "areas_op_move",
                json!({"p_workspace_id": ws, "p_area_id": area_id, "p_after": after}),
            )
            .await?;
        Ok(known(d, area_row_to_model))
    }

    // ── projects ───────────────────────────────────────────────────────────

    pub async fn create_project(
        &self,
        ws: &str,
        id: Option<&str>,
        fields: &ProjectFields,
    ) -> Result<Bucket, Error> {
        let mut p = project_fields_to_op(fields);
        if let Some(id) = id {
            p.insert("id".into(), json!(id));
        }
        self.one_bucket(
            "projects_op_create",
            json!({"p_workspace_id": ws, "p_project": p}),
        )
        .await
    }

    pub async fn update_project(
        &self,
        ws: &str,
        project_id: &str,
        patch: &ProjectFields,
    ) -> Result<Bucket, Error> {
        self.update_project_raw(ws, project_id, &project_fields_to_op(patch))
            .await
    }

    pub async fn update_project_raw(
        &self,
        ws: &str,
        project_id: &str,
        patch: &Map<String, Value>,
    ) -> Result<Bucket, Error> {
        self.one_bucket(
            "projects_op_update",
            json!({"p_workspace_id": ws, "p_project_id": project_id, "p_patch": patch}),
        )
        .await
    }

    pub async fn move_project(
        &self,
        ws: &str,
        project_id: &str,
        area_id: Option<&str>,
        position: Option<&str>,
    ) -> Result<Bucket, Error> {
        self.one_bucket(
            "projects_op_move",
            json!({"p_workspace_id": ws, "p_project_id": project_id, "p_area_id": area_id, "p_position": position}),
        )
        .await
    }

    /// File a project under an area by name (None takes it out); the areas you can see now when
    /// the server made a new one.
    pub async fn set_project_area(
        &self,
        ws: &str,
        project: &Bucket,
        area_name: Option<&str>,
        areas: &[Area],
    ) -> Result<(Bucket, Option<Vec<Area>>), Error> {
        let name = area_name.map(str::trim).filter(|s| !s.is_empty());
        let moved = self
            .one_bucket(
                "projects_op_file",
                json!({"p_workspace_id": ws, "p_project_id": project.id, "p_area_name": name}),
            )
            .await?;
        let area = moved.area_id.clone().flatten();
        let is_known = area
            .as_ref()
            .is_none_or(|a| areas.iter().any(|x| &x.id == a));
        let made = if is_known {
            None
        } else {
            Some(self.list_areas(ws).await?)
        };
        Ok((moved, made))
    }

    pub async fn delete_project(
        &self,
        ws: &str,
        project_id: &str,
    ) -> Result<ProjectDeleted, Error> {
        let d = self
            .rpc(
                "projects_op_delete",
                json!({"p_workspace_id": ws, "p_project_id": project_id}),
            )
            .await?;
        Ok(ProjectDeleted {
            moved: n(&d["moved"]),
            deleted: n(&d["deleted"]),
            notified: n(&d["notified"]),
            restorable: true,
        })
    }

    pub async fn restore_trash(
        &self,
        ws: &str,
        entity: TrashEntity,
        id: &str,
    ) -> Result<(), Error> {
        self.rpc(
            "tasks_op_trash_restore",
            json!({"p_workspace_id": ws, "p_entity_type": entity.as_str(), "p_entity_id": id}),
        )
        .await
        .map(|_| ())
    }

    pub async fn purge_trash(&self, ws: &str, entity: TrashEntity, id: &str) -> Result<(), Error> {
        self.rpc(
            "tasks_op_trash_purge",
            json!({"p_workspace_id": ws, "p_entity_type": entity.as_str(), "p_entity_id": id}),
        )
        .await
        .map(|_| ())
    }

    /// Recently deleted: projects (never an Inbox) and tasks deleted in the last 30 days.
    pub async fn list_trash(&self, ws: &str) -> Result<Trash, Error> {
        let since = iso_string(Timestamp::now() - (TRASH_DAYS * 24).hours());
        let read = |table: &'static str| {
            self.client
                .from(table)
                .select("*")
                .eq("workspace_id", ws)
                .gte("deleted_at", &since)
                .order("deleted_at", Order::Desc)
                .limit(CAP)
                .fetch::<Value>()
        };
        let (b, t) = futures::try_join!(read("buckets"), read("tasks"))?;
        let buckets = b
            .iter()
            .filter(|r| r["is_system"] != json!(true))
            .filter_map(|r| {
                Some(TrashBucket {
                    bucket: bucket_row_to_model(r).ok()?,
                    batch_id: r["deleted_batch_id"].as_str().map(String::from),
                    moved_task_ids: r["trash_moved_task_ids"]
                        .as_array()
                        .map(|a| {
                            a.iter()
                                .filter_map(|v| v.as_str().map(String::from))
                                .collect()
                        })
                        .unwrap_or_default(),
                })
            })
            .collect();
        let task_ids = t
            .iter()
            .filter_map(|r| r["id"].as_str().map(String::from))
            .collect();
        Ok(Trash { buckets, task_ids })
    }

    /// Whether you have Full access to a project (archive, delete, restore).
    pub async fn project_access(&self, project_id: &str) -> Result<bool, Error> {
        let d = self
            .rpc(
                "share_op_state",
                json!({"p_type": "bucket", "p_id": project_id}),
            )
            .await?;
        Ok(d["visible"] != json!(false) && d["canManage"] == json!(true))
    }
}
