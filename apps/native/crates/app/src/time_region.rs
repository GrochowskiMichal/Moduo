//! The person's time region (`time-region.ts` `syncTimeRegion`): read at each sign-in from
//! `user_time_region`; its saved hour cycle, else the device's, sets the app's clock (NV-12).

use moduo_supabase::Client;
use moduo_ui::gpui::App;
use moduo_ui::region::{device_hour12, resolve_hour12, set_time_region, time_region};
use serde_json::{json, Value};

/// Reads the saved region and applies its clock; keeps the device's when it can't be read.
pub fn load(client: Client, cx: &mut App) {
    let read = crate::runtime::spawn_io(cx, async move {
        client
            .rpc::<Value>("user_time_region", json!({}))
            .await
            .ok()
    });
    cx.spawn(async move |cx| {
        let Some(row) = read.await else { return };
        // One row or a bare object, as PostgREST hands a jsonb back.
        let row = row
            .as_array()
            .and_then(|a| a.first().cloned())
            .unwrap_or(row);
        let saved = row
            .get("hour_cycle")
            .and_then(Value::as_str)
            .map(String::from);
        cx.update(|cx| {
            let hour12 = resolve_hour12(saved.as_deref(), device_hour12());
            let region = time_region(cx);
            if region.hour12 != hour12 {
                set_time_region(cx, moduo_ui::region::TimeRegion { hour12, ..region });
            }
        });
    })
    .detach();
}
