//! The Tasks contract (specs/native-tasks.md NT-1): closed vocabularies and row shapes, generated
//! from `supabase/functions/_shared/contracts/` by `scripts/native/export-contracts.ts` and
//! drift-tested against `tasks-native.json`. A vocabulary lives once, in the contracts folder: never
//! add a value here first. No GPUI: plain `cargo test`.

/// One closed vocabulary: the enum, its wire words (serde), `ALL`, `as_str`, strict `parse` and,
/// when the contract has a fallback, lax `normalize`.
macro_rules! vocab {
    ($ty:ident { $($variant:ident = $word:literal),+ $(,)? } $(; lax $fallback:ident)?) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
        pub enum $ty {
            $(#[serde(rename = $word)] $variant),+
        }

        impl $ty {
            pub const ALL: &'static [$ty] = &[$($ty::$variant),+];

            /// Every wire word, in order.
            pub fn words() -> Vec<&'static str> {
                Self::ALL.iter().map(|v| v.as_str()).collect()
            }

            /// The wire word.
            pub const fn as_str(self) -> &'static str {
                match self { $($ty::$variant => $word),+ }
            }

            /// Strict: writes and untrusted input. Unknown is refused.
            #[allow(clippy::should_implement_trait)]
            pub fn parse(s: &str) -> Option<Self> {
                match s { $($word => Some($ty::$variant),)+ _ => None }
            }

            $(
            /// Lax: reads. Unknown reads as the contract's fallback.
            pub fn normalize(s: &str) -> Self {
                Self::parse(s).unwrap_or($ty::$fallback)
            }
            )?
        }
    };
}

/// An enum's words, read back from it.
pub type WordsFn = fn() -> Vec<&'static str>;
/// A lax reader, applied to input.
pub type ReadFn = fn(&str) -> &'static str;

pub mod vocab {
    include!("vocab_gen.rs");
}

pub mod rows {
    include!("rows_gen.rs");
}

mod status;

mod days;
pub mod model;
mod patch;
pub mod task_rows;
