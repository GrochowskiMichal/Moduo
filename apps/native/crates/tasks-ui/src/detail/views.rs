//! The pane's drawing: stubs until the drawing agents lay them out from the facts in this module.

use moduo_ui::rune::{self, El};

use crate::host::TasksHost;
use crate::ui::TasksUi;

/// Draws the right pane: bulk, task, project panel or the empty hint (old `detail.rs` `Render for TaskDetail`).
pub fn detail_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `detail.rs` `Render for TaskDetail`).
    rune::text("detail_view")
}

/// Draws "Select a task" and `DetailState::empty_hint` (old `detail.rs` `empty`).
pub fn empty_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `detail.rs` `empty`).
    rune::text("empty_view")
}

/// Draws "Private item" with its lock (old `detail.rs` `private`).
pub fn private_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `detail.rs` `private`).
    rune::text("private_view")
}

/// Draws the task: title row, crumbs, title block, files, props, collections, feed, composer; `page` lays it out as the full page (old `detail.rs` `panel`).
pub fn panel_view<S: TasksHost>(_t: &TasksUi, _page: bool) -> El {
    // TODO(rune-port): draw (old `detail.rs` `panel`).
    rune::text("panel_view")
}

/// Draws "Details ▾" and the task's actions (old `detail_header.rs` `title_row`).
pub fn title_row_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `detail_header.rs` `title_row`).
    rune::text("title_row_view")
}

/// Draws the full page's header end: Focus, ⤡, ⋯ (old `detail.rs` `page_actions`, `detail_header.rs` `task_actions`).
pub fn page_actions_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `detail.rs` `page_actions`, `detail_header.rs` `task_actions`).
    rune::text("page_actions_view")
}

/// Draws the crumbs and the handle (old `detail_header.rs` `crumb_line`).
pub fn crumb_line_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `detail_header.rs` `crumb_line`).
    rune::text("crumb_line_view")
}

/// Draws `TopFacts::rows`, the tags and the quiet line (old `detail_props.rs` `top_parts`).
pub fn props_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `detail_props.rs` `top_parts`).
    rune::text("props_view")
}

/// Draws `DescFacts` or the source box `desc_editing` (old `detail_description.rs` `description_view`, `blocks_view`).
pub fn description_view<S: TasksHost>(_t: &TasksUi, _page: bool) -> El {
    // TODO(rune-port): draw (old `detail_description.rs` `description_view`, `blocks_view`).
    rune::text("description_view")
}

/// Draws `attachments::tiles` and the + tile (old `detail_attachments.rs` `strip`).
pub fn attachments_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `detail_attachments.rs` `strip`).
    rune::text("attachments_view")
}

/// Draws `SubtasksFacts` and the add line (old `detail_subtasks.rs` `subtasks_section`).
pub fn subtasks_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `detail_subtasks.rs` `subtasks_section`).
    rune::text("subtasks_view")
}

/// Draws `RelationsFacts` (old `relations.rs` `Render for RelationsPanel`).
pub fn relations_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `relations.rs` `Render for RelationsPanel`).
    rune::text("relations_view")
}

/// Draws the Repeat row's value and `RepeatState` under it (old `repeat_editor.rs` `Render`, `detail_extras.rs` `repeat_value`).
pub fn repeat_editor_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `repeat_editor.rs` `Render`, `detail_extras.rs` `repeat_value`).
    rune::text("repeat_editor_view")
}

/// Draws the header with All · Comments and `feed_lines` (old `feed.rs` `feed_view`).
pub fn feed_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `feed.rs` `feed_view`).
    rune::text("feed_view")
}

/// Draws the comment box: `composer`, @ and send (old `detail_fields.rs` `composer_box`).
pub fn composer_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `detail_fields.rs` `composer_box`).
    rune::text("composer_view")
}

/// Draws `bulk::bulk_facts` (old `detail_bulk.rs` `bulk_panel`).
pub fn bulk_panel_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `detail_bulk.rs` `bulk_panel`).
    rune::text("bulk_panel_view")
}

/// Draws `agent_session::pane_agent_lines` above the pane (old `agent_session.rs` `agent_session_lines`, app `tasks_open.rs` `agent_panel`).
pub fn agent_session_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `agent_session.rs` `agent_session_lines`, app `tasks_open.rs` `agent_panel`).
    rune::text("agent_session_view")
}

/// Draws a row's agent mark (old `agent_session.rs` `row_agent_mark`; the List's rows call it).
pub fn row_agent_mark_view<S: TasksHost>(_id: &str, mark: &str) -> El {
    // TODO(rune-port): draw (old `agent_session.rs` `row_agent_mark`); words from `row_agent_words`.
    rune::text(mark.to_string())
}
