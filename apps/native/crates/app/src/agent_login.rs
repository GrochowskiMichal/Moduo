//! `MODUO_AGENT_LOGIN`: lets an agent (or a perf run) start the app signed in on the LOCAL stack,
//! with no sign-in screen and no Keychain write. `agent`, `perf` and `parity` name the local people
//! `bun run agent:login`, `bun run perf:seed` and `bun run parity:seed` make; `email:password` names any other local
//! person. A cloud backend refuses it, in every build.

/// The local people, with their local-only passwords (the scripts above set them).
const PRESETS: [(&str, &str, &str); 3] = [
    ("agent", "agent@moduo.local", "localagent"),
    ("perf", "perf@moduo.local", "localperf-10k"),
    ("parity", "parity@moduo.local", "localparity"),
];

/// The email and password to sign in with, or none (unset, unknown, or a cloud backend).
pub fn resolve(value: Option<&str>, is_cloud: bool) -> Option<(String, String)> {
    let value = value?.trim();
    if is_cloud || value.is_empty() {
        return None;
    }
    if let Some((_, email, password)) = PRESETS.iter().find(|(name, ..)| *name == value) {
        return Some((email.to_string(), password.to_string()));
    }
    let (email, password) = value.split_once(':')?;
    (email.contains('@') && !password.is_empty()).then(|| (email.to_string(), password.to_string()))
}

/// From this process's environment.
pub fn from_env(is_cloud: bool) -> Option<(String, String)> {
    let value = std::env::var("MODUO_AGENT_LOGIN").ok();
    if value.is_some() && is_cloud {
        tracing::warn!("MODUO_AGENT_LOGIN ignored: the backend is not the local stack");
    }
    resolve(value.as_deref(), is_cloud)
}
