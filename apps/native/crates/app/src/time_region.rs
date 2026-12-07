//! The person's time region (`time-region.ts` `syncTimeRegion`): read at each sign-in from
//! `user_time_region`; its saved hour cycle, else the device's, sets the app's clock (NV-12).
//! The read runs on tokio; its answer arrives as a session message and [`apply`] sets it on the UI
//! thread, where `moduo_ui::region` lives.

use moduo_supabase::Client;
use moduo_ui::region::{device_hour12, resolve_hour12, set_time_region, time_region, TimeRegion};
use serde_json::{json, Value};

/// Reads the saved region (None when it can't be read: the device's stays).
pub async fn read(client: Client) -> Option<Value> {
    client
        .rpc::<Value>("user_time_region", json!({}))
        .await
        .ok()
}

/// The saved hour cycle in an answer: one row or a bare object, as PostgREST hands jsonb back.
pub fn saved_hour_cycle(row: &Value) -> Option<String> {
    let row = row.as_array().and_then(|a| a.first()).unwrap_or(row);
    row.get("hour_cycle")
        .and_then(Value::as_str)
        .map(String::from)
}

/// Applies an answer; true when the clock changed.
pub fn apply(row: &Value) -> bool {
    let hour12 = resolve_hour12(saved_hour_cycle(row).as_deref(), device_hour12());
    let region = time_region();
    if region.hour12 == hour12 {
        return false;
    }
    set_time_region(TimeRegion { hour12, ..region });
    true
}
