//! The release build's sender: PostHog's global client, with its panic hook (`capture_panics`),
//! which chains to the hook installed before it. Every event, panics included, goes through
//! [`report::shape`] in `before_send`, so nothing outside the allowlist leaves the app. A panic
//! waits at most the SDK's bounded 2 s flush.

use std::path::PathBuf;
use std::sync::mpsc;
use std::sync::Arc;
use std::time::Duration;

use posthog::{ClientOptionsBuilder, ErrorTrackingOptionsBuilder, Event};
use serde_json::Map;

use crate::baked::Key;
use crate::{report, Facts, HealthEvent, Sender};

/// How long quitting waits for queued events.
const QUIT_FLUSH: Duration = Duration::from_secs(2);

pub struct PostHog;

/// Starts the global client and its panic hook. None when the SDK refuses (already started, a
/// bad option): health is then off for this run. `home` is written as `~` in every path a
/// panic's frames and loaded images name.
pub fn start(
    key: &Key,
    facts: Facts,
    install_id: String,
    home: Option<PathBuf>,
) -> Option<Arc<dyn Sender>> {
    // The SDK's HTTP client needs a process-wide rustls provider (`tls-no-provider`): ring, the
    // one the rest of the workspace uses. Already installed is fine.
    let _ = rustls::crypto::ring::default_provider().install_default();
    let errors = ErrorTrackingOptionsBuilder::default()
        .capture_panics(true)
        .build()
        .ok()?;
    let mut options = ClientOptionsBuilder::default();
    options
        .api_key(key.key.clone())
        .disable_geoip(true)
        .is_server(false)
        .error_tracking(errors)
        .before_send(move |event| reshape(event, &facts, &install_id, home.as_deref()));
    if let Some(host) = &key.host {
        options.host(host.clone());
    }
    let options = options.build().ok()?;
    match posthog::init_global(options) {
        Ok(()) => Some(Arc::new(PostHog)),
        Err(err) => {
            tracing::warn!("health is off: {err}");
            None
        }
    }
}

/// The SDK's event, shaped; None drops it.
fn reshape(
    event: Event,
    facts: &Facts,
    install_id: &str,
    home: Option<&std::path::Path>,
) -> Option<Event> {
    let properties: Map<_, _> = event
        .properties()
        .iter()
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    let mut shaped = report::shape(event.event_name(), properties, facts, install_id)?;
    for value in shaped.properties.values_mut() {
        report::redact_home(value, home);
    }
    to_posthog(shaped)
}

/// The SDK event for a shaped one: personless, no GeoIP (the SDK's `$geoip_disable` is not
/// carried over by the rebuild, so it is set again), with a fresh uuid PostHog dedupes by.
fn to_posthog(event: HealthEvent) -> Option<Event> {
    let mut out = Event::new(event.name, event.distinct_id);
    for (key, value) in event.properties {
        out.insert_prop(key, value).ok()?;
    }
    out.insert_prop("$geoip_disable", true).ok()?;
    out.insert_option("process_person_profile", false).ok()?;
    out.set_uuid(uuid::Uuid::now_v7());
    Some(out)
}

impl Sender for PostHog {
    fn send(&self, event: HealthEvent) {
        if let Some(event) = to_posthog(event) {
            posthog::capture(event);
        }
    }

    /// The SDK's flush waits on the network; quitting waits for it at most [`QUIT_FLUSH`].
    fn flush(&self) {
        let (done, wait) = mpsc::channel();
        let spawned = std::thread::Builder::new()
            .name("health-flush".into())
            .spawn(move || {
                posthog::flush();
                let _ = done.send(());
            });
        if spawned.is_ok() {
            let _ = wait.recv_timeout(QUIT_FLUSH);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn facts() -> Facts {
        Facts {
            version: "2026.1211.0".into(),
            build: 7,
            git_sha: "abc1234".into(),
            channel: "staging".into(),
            arch: "aarch64".into(),
            os_version: "15.2".into(),
        }
    }

    /// The SDK's own panic event (anonymous, with a random distinct id) leaves as the install's,
    /// personless and shaped; anything else the SDK would send is dropped.
    #[test]
    fn the_sdk_event_is_reshaped_before_it_is_sent() {
        let mut event = Event::new_anon("$exception");
        event.insert_prop("$exception_level", "error").unwrap();
        event.insert_prop("workspace_id", "ws-1").unwrap();
        event
            .insert_prop("$debug_images", serde_json::json!([{"code_file": "/Users/alice/Applications/Moduo Native.app/Contents/MacOS/moduo-app"}]))
            .unwrap();
        let home = std::path::Path::new("/Users/alice");
        let out = reshape(event, &facts(), "install-1", Some(home)).expect("sent");
        assert_eq!(out.event_name(), "$exception");
        assert_eq!(out.distinct_id(), "install-1");
        assert_eq!(out.options()["process_person_profile"], false);
        assert!(out.properties().get("workspace_id").is_none());
        assert_eq!(out.properties()["build"], 7);
        assert_eq!(out.properties()["$geoip_disable"], true, "no GeoIP");
        assert_eq!(
            out.properties()["$debug_images"][0]["code_file"],
            "~/Applications/Moduo Native.app/Contents/MacOS/moduo-app"
        );

        let other = Event::new("$identify", "user-1");
        assert!(reshape(other, &facts(), "install-1", None).is_none());
    }
}
