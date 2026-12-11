//! The build's version: the bundler's MODUO_VERSION when set (a release, the same value About
//! shows), else the repo's VERSION file (one version for every app).
fn main() {
    println!("cargo:rerun-if-env-changed=MODUO_VERSION");
    if let Ok(version) = std::env::var("MODUO_VERSION") {
        println!("cargo:rustc-env=MODUO_BUILD_VERSION={}", version.trim());
        return;
    }
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../VERSION");
    println!("cargo:rerun-if-changed={}", path.display());
    let version = std::fs::read_to_string(&path)
        .map(|v| v.trim().to_string())
        // No VERSION: an unreadable version, which never holds anyone back.
        .unwrap_or_else(|_| "dev".into());
    println!("cargo:rustc-env=MODUO_BUILD_VERSION={version}");
}
