//! The Board's drawing: stubs until the drawing agents lay it out from `BoardState`'s facts.

use moduo_tasks_core::board::{BoardColumn, BoardMark};
use moduo_ui::rune::{self, El};

use crate::host::TasksHost;
use crate::ui::TasksUi;

/// The whole Board: columns, or the lane board (`.on_key(on_key::<S>(BOARD_SCOPES))`).
pub fn board_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `board.rs` `impl Render for TaskBoard`).
    rune::text("board")
}

/// One column without lanes (`BoardColumnView`): its header, then its own virtual scroller.
pub fn column_view<S: TasksHost>(_t: &TasksUi, _c: &BoardColumn) -> El {
    // TODO(rune-port): draw (old `board.rs` `fn column` and `fn cards`).
    rune::text("column")
}

/// The board with lanes (`LaneBoard`): column headers, then each lane's header and cells.
pub fn lane_board_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `board.rs` `fn lane_board`).
    rune::text("lanes")
}

/// One card from its facts (`TaskCard`); a press calls `press_card` then `select`.
pub fn card_view<S: TasksHost>(_t: &TasksUi, _id: &str) -> El {
    // TODO(rune-port): draw (old `board_parts.rs` `fn card_el`, `board.rs` `fn card_slot`).
    rune::text("card")
}

/// What a column or lane leads with (`BoardMarkView`).
pub fn mark_view(_mark: &Option<BoardMark>) -> El {
    // TODO(rune-port): draw (old `board_parts.rs` `fn mark_el`).
    rune::text("")
}

/// A column's header: mark · name · count · "+" · ⋯ → Fold (`toggle_fold`).
pub fn header_view<S: TasksHost>(_t: &TasksUi, _c: &BoardColumn) -> El {
    // TODO(rune-port): draw (old `board_parts.rs` `fn header`).
    rune::text("header")
}

/// A folded column: a narrow button of mark (or `initials`), count and chevron.
pub fn folded_column_view<S: TasksHost>(_t: &TasksUi, _c: &BoardColumn) -> El {
    // TODO(rune-port): draw (old `board_parts.rs` `fn folded_column`).
    rune::text("folded")
}

/// "Drop tasks here" or "Empty" (`empty_words`).
pub fn empty_cell_view<S: TasksHost>(_t: &TasksUi, _c: &BoardColumn) -> El {
    // TODO(rune-port): draw (old `board_parts.rs` `fn empty_cell`).
    rune::text("empty")
}

/// While dragging, a layer over the window takes the pointer (`drag_move`, `drag_up`).
pub fn drag_capture_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `board_drag.rs` `fn drag_capture`).
    rune::text("")
}
