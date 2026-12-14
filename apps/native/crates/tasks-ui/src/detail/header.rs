//! The pane's top (NV-11): the "Details ▾" title row with Add to Focus, Open full page and ⋯
//! (`right-panel.tsx` ViewMenu, `task-detail-header.tsx` :206-228), and the crumb line with the
//! task's handle at its end (`task-detail-header.tsx` :156-204). On the full page the same
//! actions end the page's header, with ⤡ for ↗ (old `detail_header.rs`).

use moduo_ui::IconName;

use crate::choices::{Choice, Choices};
use crate::intent::HeaderIntent;
use crate::ui::TasksUi;

/// Add to Focus's label: "In Focus" once queued.
pub fn focus_label(queued: bool) -> &'static str {
    if queued {
        "In Focus"
    } else {
        "Add to Focus"
    }
}

/// ↗ on the pane, ⤡ on the full page: its element id and label.
pub fn page_button(page: bool) -> (&'static str, &'static str) {
    if page {
        ("detail-close-page", "Back to the panel")
    } else {
        ("detail-open-page", "Open full page")
    }
}

/// What ↗ or ⤡ asks for.
pub fn page_intent(id: &str, page: bool) -> HeaderIntent {
    if page {
        HeaderIntent::ClosePage
    } else {
        HeaderIntent::OpenPage { id: id.into() }
    }
}

/// The handle's label at the crumb line's end ("Copy PAR-1"); a press copies it.
pub fn handle_label(handle: &str) -> String {
    format!("Copy {handle}")
}

/// ⋯: Track time and Save as template… (with edit rights; none without).
pub fn more_menu(id: &str, can_edit: bool) -> Choices {
    let mut items = Vec::new();
    if can_edit {
        items.push(
            Choice::action("detail-track-time", "Track time")
                .icon(IconName::Timer)
                .ui(header_pick(HeaderIntent::TrackTime { id: id.into() })),
        );
        items.push(
            Choice::action("detail-save-template", "Save as template…")
                .icon(IconName::LayoutTemplate)
                .after_close()
                .ui(header_pick(HeaderIntent::SaveAsTemplate { id: id.into() })),
        );
    }
    Choices::new(items)
}

/// A pick that runs a header ask through the pane (`DetailState::header`).
pub fn header_pick(intent: HeaderIntent) -> impl Fn(&mut TasksUi) + 'static {
    move |t: &mut TasksUi| t.detail.header(intent.clone(), &t.ctx, &mut t.out)
}
