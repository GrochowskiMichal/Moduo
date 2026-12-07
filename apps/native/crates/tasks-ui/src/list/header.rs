//! The view header (`plan-view-header.tsx`, NT-29; old `list_header.rs`): the place's title and
//! open count, Search · Filter · Display · ⋯ | the view switch | + New, and the "Sorted by … ·
//! Back to manual order" line under a sort, where a drag is off (TV-U4). The List draws it; the
//! app draws the same over the Board and the Timeline.

use moduo_tasks_core::display::TaskLayout;
use moduo_tasks_core::order::{shows_sorted_note, sorted_by_label, TaskOrder};
use moduo_ui::rune::{self, El};
use moduo_ui::IconName;

use super::ListState;
use crate::host::TasksHost;
use crate::ui::{Ctx, Out, TasksUi};

/// One segment of the view switch.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ViewSwitchItem {
    /// The segment's value and element key (`view-<value>`).
    pub value: &'static str,
    pub label: &'static str,
    pub icon: IconName,
    pub layout: TaskLayout,
}

/// The view switch (`ViewSwitcher`): icon segments on the small rung.
pub const VIEW_SWITCH: [ViewSwitchItem; 3] = [
    ViewSwitchItem {
        value: "list",
        label: "List",
        icon: IconName::List,
        layout: TaskLayout::List,
    },
    ViewSwitchItem {
        value: "board",
        label: "Board",
        icon: IconName::Columns3,
        layout: TaskLayout::Board,
    },
    ViewSwitchItem {
        value: "timeline",
        label: "Timeline",
        icon: IconName::ChartGantt,
        layout: TaskLayout::Timeline,
    },
];

impl ListState {
    /// The header's title: the open view's name, else the place's.
    pub fn title(&self) -> &str {
        &self.title
    }

    /// Open tasks in the place, before Filter and search narrow it (`openCount`); a saved view
    /// counts what it shows.
    pub fn open_count(&self) -> usize {
        self.open_total
    }

    /// The count after the title, when there is one to show.
    pub fn count_label(&self) -> Option<String> {
        (self.open_total > 0).then(|| self.open_total.to_string())
    }

    /// "Sorted by due date" under a sort other than Manual, where a drag is off.
    pub fn sorted_line(&self) -> Option<String> {
        let order = self.display().order;
        if !shows_sorted_note(&self.place, order) {
            return None;
        }
        sorted_by_label(order)
    }

    /// "Back to manual order".
    pub fn back_to_manual(&mut self, ctx: &Ctx, out: &mut Out) {
        self.choose(|d| d.order = TaskOrder::Manual, ctx, out);
    }

    /// "+ New" (and a group's +, the empty state's "Add a task", c, ⌘N): quick add here.
    pub fn open_capture(&self, ctx: &Ctx, out: &mut Out) {
        super::open_capture(ctx, out);
    }
}

/// Draws the view header: title and count, then the controls in one wrapping row; under 576 px
/// Filter and Display are icons (`display_compact_below`).
pub fn view_header_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `list_header.rs` `view_header`, `ghost_trigger`).
    rune::text("view header")
}

/// Draws the view switch (also over the Board and the Timeline).
pub fn view_switch_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `list_header.rs` `view_switch`).
    rune::text("view switch")
}
