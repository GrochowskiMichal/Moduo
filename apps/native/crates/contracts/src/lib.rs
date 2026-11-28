//! The Tasks contract (specs/native-tasks.md NT-1): closed vocabularies and row shapes, generated
//! from `supabase/functions/_shared/contracts/` by `scripts/native/export-contracts.ts` and
//! drift-tested against `tasks-native.json`. A vocabulary lives once, in the contracts folder: never
//! add a value here first. No GPUI: plain `cargo test`.

pub mod vocab {
    include!("vocab_gen.rs");
}

pub mod rows {
    include!("rows_gen.rs");
}

mod status;
