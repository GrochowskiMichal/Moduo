//! What this binary was built from: the version, the build number the updater orders by, the
//! commit and the channel. A release build gets them from the bundler's environment
//! (`scripts/native/bundle.ts`); a local `cargo` build reads the repo's `VERSION` and says
//! "local build" (ND-1, specs/native-distribution.md).

/// The build this binary is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BuildInfo {
    /// The app version: `VERSION` (CalVer), `-rc.<run>` on staging.
    pub version: &'static str,
    /// The commit's time in seconds (`git log -1 --format=%ct`); 0 for a local build.
    pub build: u64,
    /// The short commit, or "dev".
    pub git_sha: &'static str,
    /// "staging", "production", or "dev".
    pub channel: &'static str,
}

const REPO_VERSION: &str = include_str!("../../../../../VERSION");

/// This binary's build.
pub fn current() -> BuildInfo {
    BuildInfo {
        version: option_env!("MODUO_VERSION").unwrap_or_else(|| REPO_VERSION.trim_ascii()),
        build: option_env!("MODUO_BUILD")
            .and_then(|b| b.parse().ok())
            .unwrap_or(0),
        git_sha: option_env!("MODUO_GIT_SHA").unwrap_or("dev"),
        channel: option_env!("MODUO_CHANNEL").unwrap_or("dev"),
    }
}
