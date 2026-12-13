//! ND-1 (AC1): a release build's title never names the backend; a debug build's still does,
//! so a developer always sees when they're on production data.

use moduo_app::window::{shows_cloud_strip, title_for, TITLE};
use moduo_config::backend::Backend;

fn cloud() -> Backend {
    Backend {
        url: "https://abc.supabase.co".into(),
        publishable_key: "k".into(),
    }
}

#[test]
fn a_release_title_has_no_backend_label() {
    assert_eq!(title_for(Some(&cloud()), true), TITLE);
}

#[test]
fn a_debug_title_still_warns_about_cloud_data() {
    assert!(title_for(Some(&cloud()), false).contains("CLOUD"));
}

/// The red "Cloud backend" strip is a developer's warning: a person's release app, which is
/// always on the cloud, never shows it.
#[test]
fn a_release_build_has_no_cloud_strip() {
    assert!(!shows_cloud_strip(true, true));
    assert!(shows_cloud_strip(true, false));
    assert!(!shows_cloud_strip(false, false));
}
