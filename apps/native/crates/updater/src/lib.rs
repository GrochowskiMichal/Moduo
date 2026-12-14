//! The native app's updater, plain Rust with no UI in it (specs/native-distribution.md).
//!
//! ND-3 is the trust half: the signed manifest an update ships with ([`manifest`]), the
//! channel key sets compiled into the app ([`keys`]) and the checks an offer and its download
//! must pass before anything is applied ([`verify`]). ND-6 is the network half: the check loop,
//! the download and staging beside the app ([`check`], [`download`], [`http`], [`platform`]).
//! ND-7 applies a staged update with rollback ([`apply`], [`launch`]). ND-8 decides from where
//! the app runs whether it may update itself at all ([`location`]).

pub mod apply;
pub mod check;
pub mod download;
pub mod http;
pub mod keys;
pub mod launch;
pub mod location;
pub mod manifest;
pub mod platform;
pub mod verify;

pub use apply::{
    alive, apply, Applied, ApplyError, Job, Launcher, OpenLauncher, APPLY_FLAG, READY_TIMEOUT,
};
pub use check::{
    run, server_origin, Answer, NetError, Outcome, Rejection, Settings, Staged, Transport, Trigger,
    Updater, AD_HOC_UPDATES, CHECK_EVERY, FIRST_CHECK, SERVER, TARGET,
};
pub use download::{download, Body, DownloadError};
pub use http::HttpTransport;
pub use launch::{
    at_launch, mark_bad, note_rolled_back, rejected_builds, release_retained, take_rolled_back,
    Launch, VERIFIED,
};
pub use location::{
    applications_dir, clear_move_snooze, download_url, folder_writable, locate, move_into,
    move_snoozed, open_after_exit, snooze_move, Location, MOVE_SNOOZE,
};
pub use manifest::{Manifest, MANIFEST_KIND, MANIFEST_SCHEMA};
pub use platform::{parse_team_id, running_bundle, MacPlatform, Platform};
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

    /// The channel a name stands for, or `None` (a `dev` build has none, so never checks).
    pub fn parse(name: &str) -> Option<Channel> {
        match name {
            "staging" => Some(Channel::Staging),
            "production" => Some(Channel::Production),
            _ => None,
        }
    }
}
