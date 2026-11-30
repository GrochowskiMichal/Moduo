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
        todo!()
    }

    /// Parse `"staging"` or `"production"`; anything else is `None`.
    pub fn parse(value: &str) -> Option<Channel> {
        todo!()
    }

    /// The channel the native updater's endpoints point at: the first endpoint
    /// with a `/desktop/<channel>/` path segment decides. CI sets these per
    /// channel (`_desktop-release.yml`), so they are the shell's source of truth.
    /// `None` (no OTA at all) when no endpoint names a known channel.
    pub fn from_updater_endpoints<S: AsRef<str>>(endpoints: &[S]) -> Option<Channel> {
        todo!()
    }
}

#[cfg(test)]
#[path = "channel.test.rs"]
mod tests;
