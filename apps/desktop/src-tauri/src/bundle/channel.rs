//! The release channel this shell belongs to. Each channel has its own signing
//! key and its own storage, so a staging bundle never verifies on production.

/// A desktop release channel.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Channel {
    Staging,
    Production,
}

impl Channel {
    /// The channel's name as it appears in URLs, manifests and storage paths.
    pub fn as_str(self) -> &'static str {
        match self {
            Channel::Staging => "staging",
            Channel::Production => "production",
        }
    }

    /// Parse `"staging"` or `"production"`; anything else is `None`.
    pub fn parse(value: &str) -> Option<Channel> {
        [Channel::Staging, Channel::Production].into_iter().find(|c| c.as_str() == value)
    }

    /// The channel the native updater's endpoints point at: the first endpoint
    /// with a `/desktop/<channel>/` path segment decides. CI sets these per
    /// channel (`_desktop-release.yml`), so they are the shell's source of truth.
    /// `None` (no OTA at all) when no endpoint names a known channel.
    pub fn from_updater_endpoints<S: AsRef<str>>(endpoints: &[S]) -> Option<Channel> {
        endpoints.iter().find_map(|e| {
            let (_, rest) = e.as_ref().split_once("/desktop/")?;
            Channel::parse(rest.split_once('/')?.0)
        })
    }
}

#[cfg(test)]
#[path = "channel.test.rs"]
mod tests;
