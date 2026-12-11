//! The app menu's About item: AppKit's standard panel with this build's version and build
//! (ND-1). A local `cargo` build says "local build" where a release shows its number and commit.

use moduo_config::build_info::{self, BuildInfo};
use moduo_config::identity;

use crate::rune;

/// What the About panel shows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AboutValues {
    pub name: String,
    pub version: String,
    pub build: String,
}

/// The panel's values for `info`, under the release product name.
pub fn panel_values(info: &BuildInfo) -> AboutValues {
    AboutValues {
        name: identity::RELEASE.product_name.to_owned(),
        version: info.version.to_owned(),
        build: if info.build == 0 {
            "local build".to_owned()
        } else {
            format!("{} · {}", info.build, info.git_sha)
        },
    }
}

/// The menu item that replaces AppKit's standard About.
pub fn menu_item<S: 'static>() -> rune::MenuItem<S> {
    let title = format!("About {}", identity::current().product_name);
    rune::MenuItem::about(title, |_: &mut S, _| show())
}

fn show() {
    let values = panel_values(&build_info::current());
    let panel = rune::AboutPanel::new()
        .name(identity::current().product_name)
        .version(values.version)
        .build(values.build);
    if let Err(err) = panel.show() {
        tracing::warn!("no About panel: {err}");
    }
}
