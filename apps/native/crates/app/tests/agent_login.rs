//! MODUO_AGENT_LOGIN: the local stack only, named presets or an explicit email:password.

use moduo_app::agent_login::resolve;

#[test]
fn presets_resolve_on_the_local_stack() {
    assert_eq!(
        resolve(Some("agent"), false),
        Some(("agent@moduo.local".into(), "localagent".into()))
    );
    assert_eq!(
        resolve(Some("perf"), false),
        Some(("perf@moduo.local".into(), "localperf-10k".into()))
    );
    assert_eq!(
        resolve(Some("a@b.local:pw:x"), false),
        Some(("a@b.local".into(), "pw:x".into()))
    );
}

#[test]
fn refused_on_cloud_and_when_unset() {
    assert_eq!(resolve(Some("agent"), true), None);
    assert_eq!(resolve(Some("a@b.c:pw"), true), None);
    assert_eq!(resolve(None, false), None);
    assert_eq!(resolve(Some(""), false), None);
    assert_eq!(resolve(Some("nonsense"), false), None);
}
