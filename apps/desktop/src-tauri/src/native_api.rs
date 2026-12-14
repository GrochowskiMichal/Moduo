//! The shell's native API level (specs/ship-fast.md, SF-3).
//!
//! An OTA UI bundle names the lowest level it runs on (`minNativeApi` in its
//! signed manifest), and a shell below it never serves that bundle; the native
//! updater offers the shell update instead.
//!
//! Bump it whenever what the UI can call changes: the `generate_handler!`
//! command list, the capabilities, or the plugins. `native-api.lock` holds a
//! hash of those, and `scripts/ci/native-api.test.ts` fails when the hash
//! changes without a bump. After bumping, refresh the lock with
//! `bun scripts/ci/native-api.ts --write`.

/// This shell's native API level.
pub const NATIVE_API: u32 = 10;
