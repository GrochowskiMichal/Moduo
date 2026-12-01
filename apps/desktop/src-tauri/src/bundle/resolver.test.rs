use std::collections::HashSet;
use std::path::{Path, PathBuf};

use super::{resolve, AssetPath, Lookup, Resolution, Routes, Source};

struct Fake {
    files: HashSet<PathBuf>,
    embedded: HashSet<String>,
}

impl Lookup for Fake {
    fn file_exists(&self, path: &Path) -> bool {
        self.files.contains(path)
    }
    fn embedded_has(&self, key: &AssetPath) -> bool {
        self.embedded.contains(key.as_str())
    }
}

const NEW: &str = "/data/ota/staging/200/site";
const OLD: &str = "/data/ota/staging/100/site";

fn world() -> Fake {
    let mut files = HashSet::new();
    for f in ["index.html", "assets/main.200.js", "favicon.svg"] {
        files.insert(Path::new(NEW).join(f));
    }
    for f in ["index.html", "assets/main.100.js", "assets/lazy.100.js", "favicon.svg"] {
        files.insert(Path::new(OLD).join(f));
    }
    let embedded = ["index.html", "assets/main.50.js", "assets/lazy.50.js", "favicon.svg"]
        .into_iter()
        .map(String::from)
        .collect();
    Fake { files, embedded }
}

fn ota(build: u64, root: &str) -> Source {
    Source::Ota { build, root: PathBuf::from(root) }
}

fn p(s: &str) -> AssetPath {
    AssetPath::parse(s).unwrap_or_else(|| panic!("{s:?} should parse"))
}

#[test]
fn the_active_ota_serves_its_files() {
    let routes = Routes { active: ota(200, NEW), fallback: None };
    let w = world();
    assert_eq!(resolve(&routes, &p("/"), &w), Resolution::Ota(Path::new(NEW).join("index.html")));
    assert_eq!(
        resolve(&routes, &p("/assets/main.200.js"), &w),
        Resolution::Ota(Path::new(NEW).join("assets/main.200.js"))
    );
    assert_eq!(resolve(&routes, &p("/favicon.svg"), &w), Resolution::Ota(Path::new(NEW).join("favicon.svg")));
}

#[test]
fn extensionless_paths_get_index_html() {
    let w = world();
    let routes = Routes { active: ota(200, NEW), fallback: None };
    for route in ["/tasks", "/notes/today", "/settings/about/"] {
        assert_eq!(
            resolve(&routes, &p(route), &w),
            Resolution::Ota(Path::new(NEW).join("index.html")),
            "{route}"
        );
    }
    let embedded = Routes::embedded();
    assert_eq!(resolve(&embedded, &p("/tasks"), &w), Resolution::Embedded(AssetPath::entrypoint()));
}

#[test]
fn hashed_misses_fall_back_to_the_previous_generation() {
    let w = world();
    // OTA → OTA switch: an open document's lazy chunk from the old build.
    let routes = Routes { active: ota(200, NEW), fallback: Some(ota(100, OLD)) };
    assert_eq!(
        resolve(&routes, &p("/assets/lazy.100.js"), &w),
        Resolution::Ota(Path::new(OLD).join("assets/lazy.100.js"))
    );
    // The active file still wins over the fallback's.
    assert_eq!(resolve(&routes, &p("/favicon.svg"), &w), Resolution::Ota(Path::new(NEW).join("favicon.svg")));
    // Missing everywhere.
    assert_eq!(resolve(&routes, &p("/assets/nope.js"), &w), Resolution::NotFound);

    // Built-in → OTA switch: the old document's chunk comes from the built-in files.
    let from_embedded = Routes { active: ota(200, NEW), fallback: Some(Source::Embedded) };
    assert_eq!(
        resolve(&from_embedded, &p("/assets/lazy.50.js"), &w),
        Resolution::Embedded(p("/assets/lazy.50.js"))
    );
    assert_eq!(resolve(&from_embedded, &p("/assets/nope.js"), &w), Resolution::NotFound);

    // OTA → built-in (a health revert): the old document's chunk comes from the old bundle.
    let reverted = Routes { active: Source::Embedded, fallback: Some(ota(100, OLD)) };
    assert_eq!(
        resolve(&reverted, &p("/assets/lazy.100.js"), &w),
        Resolution::Ota(Path::new(OLD).join("assets/lazy.100.js"))
    );
    // The built-in file wins when both have it.
    assert_eq!(resolve(&reverted, &p("/favicon.svg"), &w), Resolution::Embedded(p("/favicon.svg")));
}

#[test]
fn no_fallback_means_not_found() {
    let w = world();
    let routes = Routes { active: ota(200, NEW), fallback: None };
    assert_eq!(resolve(&routes, &p("/assets/lazy.100.js"), &w), Resolution::NotFound);
    assert_eq!(resolve(&Routes::embedded(), &p("/assets/lazy.100.js"), &w), Resolution::NotFound);
}

#[test]
fn a_new_document_never_loads_an_older_entry_point() {
    let mut w = world();
    w.files.remove(&Path::new(NEW).join("index.html"));
    let routes = Routes { active: ota(200, NEW), fallback: Some(ota(100, OLD)) };
    assert_eq!(resolve(&routes, &p("/index.html"), &w), Resolution::NotFound);
    assert_eq!(resolve(&routes, &p("/"), &w), Resolution::NotFound);
}

#[test]
fn dot_dot_and_other_escapes_are_refused() {
    for bad in [
        "/../etc/passwd",
        "/assets/../../secret",
        "/assets/%2e%2e/%2e%2e/secret",
        "/assets/..%2fsecret",
        "/./index.html",
        "/a//b.js",
        "/a\\b.js",
        "/a%5cb.js",
        "/a%00.js",
        "/C:/Windows/win.ini",
        "/%zz.js",
    ] {
        assert_eq!(AssetPath::parse(bad), None, "{bad:?} must be refused");
    }
}

#[test]
fn paths_parse_and_join_under_the_root() {
    assert_eq!(p("").as_str(), "index.html");
    assert_eq!(p("/").as_str(), "index.html");
    assert_eq!(p("/index.html").as_str(), "index.html");
    assert!(p("/index.html").is_entrypoint());
    assert_eq!(p("/assets/a%20b.js").as_str(), "assets/a b.js");
    assert_eq!(p("/notes/today/").as_str(), "notes/today");
    assert_eq!(p("/assets/main.1a2b.js").under(Path::new(NEW)), Path::new(NEW).join("assets").join("main.1a2b.js"));

    assert!(p("/assets/main.1a2b.js").has_extension());
    assert!(p("/manifest.webmanifest").has_extension());
    assert!(!p("/tasks").has_extension());
    assert!(!p("/notes/today").has_extension());
    assert!(!p("/.well-known").has_extension());
    assert!(!p("/v1.2/tasks").has_extension());
}
