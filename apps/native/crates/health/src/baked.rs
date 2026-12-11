//! The PostHog project a release build reports to, baked in at build time
//! (`PUBLIC_POSTHOG_KEY` / `PUBLIC_POSTHOG_HOST`, the web's values, passed by
//! `scripts/native/bundle.ts`). No key: health is off. A debug build never reports.

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Key {
    pub key: String,
    /// None: the SDK's default host.
    pub host: Option<String>,
}

/// The key from these values; never in a debug build.
pub fn from_values(key: Option<&str>, host: Option<&str>, debug: bool) -> Option<Key> {
    if debug {
        return None;
    }
    let key = key.map(str::trim).filter(|k| !k.is_empty())?;
    let host = host.map(str::trim).filter(|h| !h.is_empty());
    Some(Key {
        key: key.to_string(),
        host: host.map(str::to_string),
    })
}

/// This binary's key.
pub fn current() -> Option<Key> {
    from_values(
        option_env!("PUBLIC_POSTHOG_KEY"),
        option_env!("PUBLIC_POSTHOG_HOST"),
        cfg!(debug_assertions),
    )
}
