//! NT-2 review: a whole task re-saved through `editable_task_fields` sends the fields the mapper
//! always sets (due time, status id, status category) even when they are null, so a re-save clears
//! them, as `editableTaskFields` does.

use jiff::tz::TimeZone;
use moduo_contracts::task_rows::{editable_task_fields, task_patch_to_columns, task_row_to_model};

#[test]
fn a_resave_sends_null_due_time_and_status() {
    let tz = TimeZone::get("America/Los_Angeles").unwrap();
    let row = serde_json::json!({
        "id": "t1", "workspace_id": "ws", "bucket_id": "p1", "title": "A", "status": "todo",
        "due_time": null, "status_id": null, "status_category": null,
        "created_at": "2026-10-11T10:00:00Z", "updated_at": "2026-10-11T10:00:00Z"
    });
    let task = task_row_to_model(&row, &tz).unwrap();
    let patch = editable_task_fields(&task);
    assert_eq!(patch.due_time, Some(None));
    assert_eq!(patch.status_id, Some(None));
    assert_eq!(patch.status_category, Some(None));
    let cols = task_patch_to_columns(&patch, "2026-10-11T11:00:00Z");
    assert!(cols.contains_key("title"));
}
