//! The Timeline model (NT-46): rows, the time axis and the keys, ported from
//! `timeline-rows.ts`, `timeline-scale.ts` and `timeline-keys.ts`. No GPUI.

mod build;
pub mod drag;
pub mod keys;
pub mod rows;
pub mod scale;

pub use build::build_timeline_rows;
pub use keys::*;
pub use rows::*;
pub use scale::*;
