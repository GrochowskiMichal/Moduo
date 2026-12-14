//! The sync kernel (specs/native-tasks.md NT-3): the Rust twin of `apps/app/src/lib/sync/kernel/`.
//! Stamps, keyset deltas with lookback, the landing rule and delete marks, op-keyed overlays,
//! the outbox and its two policies, the synced collection and the per-person registry. Storage is
//! a trait here (`CopyStore`); the SQLite one is NT-4. No GPUI: plain `cargo test`.

pub mod collection;
pub mod delta;
pub mod journal;
pub mod landing;
pub mod network;
pub mod outbox;
pub mod overlay;
pub mod registry;
pub mod stamps;

pub use collection::*;
pub use delta::*;
pub use journal::*;
pub use landing::*;
pub use network::*;
pub use outbox::*;
pub use overlay::*;
pub use registry::*;
pub use stamps::*;
