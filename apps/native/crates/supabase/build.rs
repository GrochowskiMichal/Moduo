//! The build's version, from the repo's VERSION file (one version for every app).
fn main() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../VERSION");
    println!("cargo:rerun-if-changed={}", path.display());
    let version = std::fs::read_to_string(&path)
        .map(|v| v.trim().to_string())
        // No VERSION: an unreadable version, which never holds anyone back.
        .unwrap_or_else(|_| "dev".into());
    println!("cargo:rustc-env=MODUO_BUILD_VERSION={version}");
}
