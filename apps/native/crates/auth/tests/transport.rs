//! A release build sends credentials only over https, the local stack aside.

use moduo_auth::https_required;

#[test]
fn release_requires_https_for_a_remote_backend() {
    assert!(https_required("http://example.supabase.co", true));
    assert!(https_required("http://10.0.0.5:54321", true));
    // User info hides the real host: not the local stack.
    assert!(https_required("http://localhost:1@example.com", true));
    assert!(https_required("not a url", true));
}

#[test]
fn release_allows_plain_http_to_the_local_stack() {
    assert!(!https_required("http://127.0.0.1:54321", true));
    assert!(!https_required("http://localhost:54321", true));
    assert!(!https_required("http://[::1]:54321", true));
}

#[test]
fn https_backends_stay_https_only_in_release() {
    // https_only on an https URL changes nothing for it, and refuses a redirect to http.
    assert!(https_required("https://example.supabase.co", true));
}

#[test]
fn debug_builds_never_force_https() {
    assert!(!https_required("http://example.supabase.co", false));
}
