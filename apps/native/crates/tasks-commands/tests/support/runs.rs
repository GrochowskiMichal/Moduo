//! The fake's Focus runs (NT-56): `focus_op_run_*` and the table reads, as
//! `supabase/migrations/20261013130000_focus_runs_v3.sql` does them for one person. Split from
//! `mod.rs` to keep each file small.

use super::*;

fn apply(row: &mut Value, state: &Value) {
    if let Value::Object(st) = state {
        for (k, v) in st {
            row[k] = v.clone();
        }
    }
}

impl Fake {
    /// One run op, answered as the SQL would.
    pub(crate) fn run_op(&self, op: FocusRunOp) -> Result<Option<FocusRun>, ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        let now = moduo_contracts::task_rows::iso_string(jiff::Timestamp::now());
        let mut runs = self.0.runs.borrow_mut();
        let row = match op {
            FocusRunOp::Latest => runs.last().cloned(),
            FocusRunOp::Get { run_id } => runs.iter().find(|r| s(r, "id") == run_id).cloned(),
            FocusRunOp::Start {
                workspace_id,
                device,
                mode,
                state,
            } => {
                // Any open run of mine ends first; its device and control stay as they were.
                for r in runs.iter_mut().filter(|r| s(r, "status") != "ended") {
                    r["status"] = json!("ended");
                    r["ended_at"] = json!(now);
                    r["paused_at"] = Value::Null;
                }
                let mut row = json!({
                    "id": format!("00000000-0000-4000-8000-{:012}", runs.len() + 1),
                    "workspace_id": workspace_id, "user_id": ME, "status": "running",
                    "mode": mode.as_str(), "started_at": now, "ended_at": null,
                    "now_task_id": null, "phase": "work", "phase_started_at": now,
                    "phase_seconds": null, "paused_at": null, "blocks_completed": 0,
                    "focused_seconds": 0, "done_task_ids": [], "device_id": device,
                    "control_at": now, "seen_at": now,
                });
                apply(&mut row, &state);
                runs.push(row.clone());
                Some(row)
            }
            FocusRunOp::Save {
                run_id,
                device,
                take,
                state,
            } => runs.iter_mut().find(|r| s(r, "id") == run_id).map(|r| {
                if s(r, "status") == "ended" || (s(r, "device_id") != device && !take) {
                    return r.clone();
                }
                apply(r, &state);
                if s(r, "device_id") != device {
                    r["control_at"] = json!(now);
                }
                r["device_id"] = json!(device);
                r["seen_at"] = json!(now);
                r.clone()
            }),
            FocusRunOp::End {
                run_id,
                device,
                mut state,
            } => runs.iter_mut().find(|r| s(r, "id") == run_id).map(|r| {
                if s(r, "status") == "ended" {
                    return r.clone();
                }
                if let Value::Object(st) = &mut state {
                    st.remove("status");
                }
                apply(r, &state);
                // `control_at = CASE WHEN r.device_id <> p_device THEN now() ELSE r.control_at END`
                if s(r, "device_id") != device {
                    r["control_at"] = json!(now);
                }
                r["status"] = json!("ended");
                r["ended_at"] = json!(now);
                r["paused_at"] = Value::Null;
                r["device_id"] = json!(device);
                r["seen_at"] = json!(now);
                r.clone()
            }),
        };
        Ok(row.as_ref().and_then(focus_run_row_to_model))
    }
}
