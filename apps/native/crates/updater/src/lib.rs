//! The native app's updater, plain Rust with no UI in it (specs/native-distribution.md).
//!
//! ND-3 is the trust half: the signed manifest an update ships with ([`manifest`]), the
//! channel key sets compiled into the app ([`keys`]) and the checks an offer and its download
//! must pass before anything is applied ([`verify`]). The network, the download and the
//! apply protocol come later (ND-6, ND-7).

pub mod keys;
pub mod manifest;
pub mod verify;

pub use manifest::{Manifest, MANIFEST_KIND, MANIFEST_SCHEMA};
pub use verify::{
    verify_download, verify_file, verify_offer, Context, Offer, Refusal, MAX_FILE_BYTES,
};

/// An update channel. Each has its own key set and its own builds on the update server.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Channel {
    Staging,
    Production,
}

impl Channel {
    /// The channel's name in manifests and update-server paths.
    pub fn as_str(self) -> &'static str {
        match self {
            Channel::Staging => "staging",
            Channel::Production => "production",
        }
    }

    /// The channel a name stands for, or `None`.
    pub fn parse(name: &str) -> Option<Channel> {
        match name {
            "staging" => Some(Channel::Staging),
            "production" => Some(Channel::Production),
            _ => None,
        }
    }
}
