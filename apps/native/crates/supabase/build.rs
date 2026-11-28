//! The build's version, from the repo's VERSION file (one version for every app).
fn main() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../VERSION");
    println!("cargo:rerun-if-changed={}", path.display());
    let version = std::fs::read_to_string(&path)
        .map(|v| v.trim().to_string())
        .unwrap_or_else(|_| "0.0.0".into());
    println!("cargo:rustc-env=MODUO_BUILD_VERSION={version}");
}
