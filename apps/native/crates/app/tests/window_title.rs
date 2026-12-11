//! ND-1 (AC1): a release build's title never names the backend; a debug build's still does,
//! so a developer always sees when they're on production data.

use moduo_app::window::{title_for, TITLE};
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
