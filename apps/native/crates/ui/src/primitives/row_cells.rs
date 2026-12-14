//! A row's title cell width, as the List last laid it out: what React's `@container/title`
//! queries read (an agent's mark says less as the cell narrows, MOD-125). The `Row` measures it;
//! what it draws next frame reads it.

use std::collections::HashMap;

use gpui_kit::{App, Global, Pixels, SharedString, Window};

#[derive(Default)]
struct RowCells(HashMap<SharedString, Pixels>);

impl Global for RowCells {}

/// The title cell's width of the row with this id, once it has been drawn.
pub fn row_cell_width(row_id: &str, cx: &App) -> Option<Pixels> {
    cx.try_global::<RowCells>()
        .and_then(|c| c.0.get(row_id).copied())
}

/// Records a row's title cell width; a change draws again so the readers catch up.
pub(crate) fn set_row_cell_width(
    row_id: SharedString,
    w: Pixels,
    window: &mut Window,
    cx: &mut App,
) {
    let cells = &mut cx.default_global::<RowCells>().0;
    if cells.get(&row_id) != Some(&w) {
        cells.insert(row_id, w);
        window.refresh();
    }
}
