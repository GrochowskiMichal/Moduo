//! Live Tasks over Supabase Realtime (NT-7, moved here by NB-3; `apps/app/src/features/tasks/live.ts`
//! and `realtime.ts`): `TasksLive`, the channels one store listens on, and the parsers that turn
//! a Realtime change into the store's `TasksLiveEvent`. The tables, the event and the row check
//! stay in the store (`moduo_tasks_store::live`); `pump_live` hands each event to
//! `Store::on_live`.
//!
//! The traps this file exists for:
//!   - **A channel naming an unpublished table reports subscribed and delivers nothing**, for every
//!     table on it: the side tables (published by later migrations) and the grant feed listen on
//!     channels of their own (`live.ts` :82-86).
//!   - **A delete carries only the old primary key, and reaches everyone**; an update reaches only
//!     those who can still see the row (`.claude/rules/supabase-access.md`). A delete names no
//!     workspace: one from elsewhere matches nothing here.
//!   - **Realtime is a latency layer.** Every rejoin after the first asks for a read
//!     (`Resync`): changes made while the socket was down are read, never lost.

use futures::stream::{select_all, SelectAll};
use futures::StreamExt;
use moduo_contracts::vocab::AccessChangeResource;
use moduo_realtime::{Change, Channel, ChannelEvent, Client, PostgresChanges};
use moduo_tasks_store::live::{
    row_reads, LiveTable, ResyncReason, TasksLiveEvent, LIVE_SIDE_TABLES, LIVE_TABLES,
};
use moduo_tasks_store::reads::AccessChange;
use moduo_tasks_store::store::{LiveChange, Store, TasksServer};
use serde_json::Value;

/// A Realtime payload → a change, or `None` when it can't be read (the next read carries the
/// truth). A delete carries only the primary key.
pub fn parse_live_change(table: LiveTable, change: &Change) -> Option<LiveChange> {
    match change.event_type.as_str() {
        "DELETE" => change
            .old
            .get("id")
            .and_then(Value::as_str)
            .map(|id| LiveChange::Delete(id.into())),
        "INSERT" | "UPDATE" => {
            row_reads(table, &change.new).then(|| LiveChange::Upsert(change.new.clone()))
        }
        _ => None,
    }
}

/// A grant feed row (`access_changes`) → the change, or `None` (`parseAccessChange`).
pub fn parse_access_change(change: &Change) -> Option<AccessChange> {
    if change.event_type != "INSERT" {
        return None;
    }
    let raw = &change.new;
    let kind = raw.get("resource_type")?.as_str()?;
    let resource_id = raw.get("resource_id")?.as_str()?;
    let id = match raw.get("id") {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(other) => other.to_string(),
    };
    Some(AccessChange {
        id,
        // One this build doesn't know reads as the whole workspace: check everything.
        resource_type: AccessChangeResource::normalize(kind),
        resource_id: resource_id.into(),
        changed_at: raw
            .get("changed_at")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .into(),
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Role {
    Main,
    Side,
    Access,
}

fn binding(table: &str, event: &str, ws: &str) -> PostgresChanges {
    PostgresChanges {
        event: event.into(),
        schema: "public".into(),
        table: table.into(),
        filter: Some(format!("workspace_id=eq.{ws}")),
    }
}

type Tagged =
    futures::stream::Map<Channel, Box<dyn FnMut(ChannelEvent) -> (Role, ChannelEvent) + Send>>;

/// The channels one store listens on: `tasks-db:<ws>:<me>` with every main table, one per side
/// table, and the grant feed. Dropping it leaves them all.
pub struct TasksLive {
    channels: SelectAll<Tagged>,
}

impl TasksLive {
    pub fn open(client: &Client, workspace_id: &str, self_id: &str) -> Self {
        let ws = workspace_id;
        let tag =
            |channel: Channel, role: Role| -> Tagged { channel.map(Box::new(move |e| (role, e))) };
        let main = client.channel(
            &format!("tasks-db:{ws}:{self_id}"),
            LIVE_TABLES
                .iter()
                .map(|t| binding(t.name(), "*", ws))
                .collect(),
        );
        let mut channels = vec![tag(main, Role::Main)];
        for t in LIVE_SIDE_TABLES {
            let side = client.channel(
                &format!("tasks-db:{}:{ws}:{self_id}", t.name()),
                vec![binding(t.name(), "*", ws)],
            );
            channels.push(tag(side, Role::Side));
        }
        // The grant feed: rows for you or for everyone in the workspace (row-level security).
        let access = client.channel(
            &format!("tasks-access:{ws}:{self_id}"),
            vec![binding("access_changes", "INSERT", ws)],
        );
        channels.push(tag(access, Role::Access));
        Self {
            channels: select_all(channels),
        }
    }

    /// The next event; `None` once the socket task is gone.
    pub async fn next(&mut self) -> Option<TasksLiveEvent> {
        loop {
            let (role, event) = self.channels.next().await?;
            match (role, event) {
                // The first join is the initial load's job; every later one may have missed changes.
                (Role::Main, ChannelEvent::Subscribed { rejoin: true }) => {
                    return Some(TasksLiveEvent::Resync(ResyncReason::Reconnect));
                }
                (Role::Access, ChannelEvent::Change(c)) => {
                    if let Some(change) = parse_access_change(&c) {
                        return Some(TasksLiveEvent::Access(change));
                    }
                }
                // The server couldn't send a change: read what it was.
                (_, ChannelEvent::Missed(_)) => {
                    return Some(TasksLiveEvent::Resync(ResyncReason::Reconnect));
                }
                (_, ChannelEvent::Change(c)) => {
                    let Some(table) = LiveTable::from_name(&c.table) else {
                        continue;
                    };
                    if let Some(change) = parse_live_change(table, &c) {
                        return Some(TasksLiveEvent::Change(table, change));
                    }
                }
                _ => {}
            }
        }
    }
}

/// Lands what Realtime hears in a store until the socket task is gone: each event goes to
/// `Store::on_live`, then `Store::run` does what it asked (a read after a rejoin or a project
/// change). The app runs it beside the store on the window's executor; that wiring comes with
/// the Tasks frame (NT-14).
pub async fn pump_live<S: TasksServer>(store: &Store<S>, live: &mut TasksLive) {
    while let Some(event) = live.next().await {
        if store.is_disposed() {
            return;
        }
        store.on_live(event);
        store.run().await;
    }
}

/// The app's auth refresh calls this with the new access token: open channels get it now, and
/// every later join carries it (a channel holding an expired token is closed by the server).
/// Wired into the auth refresh with the Tasks frame (NT-14).
pub fn token_refreshed(client: &Client, access_token: &str) {
    client.set_auth(access_token.to_string());
}
