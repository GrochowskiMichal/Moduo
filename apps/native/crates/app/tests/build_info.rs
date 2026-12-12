//! ND-1 (AC1): About shows the version and the build this binary was made from.

use moduo_app::about::{panel_values, AboutValues};
use moduo_config::build_info::{self, BuildInfo};

#[test]
fn about_shows_version_and_build() {
    let info = BuildInfo {
        version: "2026.1211.0-rc.12",
        build: 1_765_460_000,
        git_sha: "abc1234",
        channel: "staging",
    };
    assert_eq!(
        panel_values(&info),
        AboutValues {
            name: "Moduo Native".into(),
            version: "2026.1211.0-rc.12".into(),
            build: "1765460000 · abc1234".into(),
        }
    );
}

#[test]
fn a_local_build_says_so_instead_of_a_number() {
    let info = BuildInfo {
        version: "2026.1211.0",
        build: 0,
        git_sha: "dev",
        channel: "dev",
    };
    assert_eq!(panel_values(&info).build, "local build");
}

#[test]
fn this_binary_carries_the_repo_version() {
    let version =
        std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../VERSION"))
            .expect("VERSION");
    assert_eq!(build_info::current().version, version.trim());
}

/// The version About shows is the one the read-only gate compares (one source).
#[test]
fn about_and_the_min_build_gate_read_one_version() {
    assert_eq!(build_info::current().version, moduo_supabase::BUILD_VERSION);
}
