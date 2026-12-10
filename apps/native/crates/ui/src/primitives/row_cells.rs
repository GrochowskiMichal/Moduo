//! A row's title cell width, as the List last laid it out: what React's `@container/title`
//! queries read (an agent's mark says less as the cell narrows, MOD-125). The `Row` measures it
//! (an `on_layout` handler); what it draws next pass reads it.

use std::cell::RefCell;
use std::collections::HashMap;

thread_local! {
    static ROW_CELLS: RefCell<HashMap<String, f32>> = RefCell::new(HashMap::new());
}

/// The title cell's width of the row with this id, once it has been drawn.
pub fn row_cell_width(row_id: &str) -> Option<f32> {
    ROW_CELLS.with(|c| c.borrow().get(row_id).copied())
}

/// Records a row's title cell width. True when it changed: the caller asks for another view pass
/// (`tx.invalidate()` or a state change) so the readers catch up.
pub fn set_row_cell_width(row_id: impl Into<String>, w: f32) -> bool {
    ROW_CELLS.with(|c| {
        let mut cells = c.borrow_mut();
        let row_id = row_id.into();
        if cells.get(&row_id) == Some(&w) {
            return false;
        }
        cells.insert(row_id, w);
        true
    })
}
