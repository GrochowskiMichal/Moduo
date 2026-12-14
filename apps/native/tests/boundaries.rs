//! Rules about the workspace itself.

use std::fs;
use std::path::{Path, PathBuf};

/// The crate that wraps the component library, the way `components/ui` wraps shadcn.
const UI_CRATE: &str = "ui";

/// Names that reach the component library (rune-kit). Rune's core is re-exported by moduo-ui
/// as `moduo_ui::rune`; GPUI's names are banned outright, the port is done with it.
const LIBRARY_NAMES: [&str; 7] = [
    "rune_kit",
    "rune-kit",
    "gpui_kit",
    "gpui-kit",
    "gpui_component",
    "gpui-component",
    "gpui_base",
];

fn crates_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("apps/native")
        .join("crates")
}

fn files_under(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if path.file_name().is_some_and(|name| name != "target") {
                files_under(&path, out);
            }
        } else if path
            .extension()
            .is_some_and(|ext| ext == "rs" || ext == "toml")
        {
            out.push(path);
        }
    }
}

#[test]
fn only_moduo_ui_names_the_component_library() {
    let crates = crates_dir();
    let mut offenders = Vec::new();
    let mut seen_ui = false;
    for entry in fs::read_dir(&crates).expect("apps/native/crates").flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        if path.file_name().is_some_and(|name| name == UI_CRATE) {
            seen_ui = true;
            continue;
        }
        let mut files = Vec::new();
        files_under(&path, &mut files);
        for file in files {
            let text = fs::read_to_string(&file).expect("a readable source file");
            for (number, line) in text.lines().enumerate() {
                if LIBRARY_NAMES.iter().any(|name| line.contains(name)) {
                    offenders.push(format!(
                        "{}:{}: {}",
                        file.display(),
                        number + 1,
                        line.trim()
                    ));
                }
            }
        }
    }
    assert!(
        seen_ui,
        "crates/{UI_CRATE} is missing: this test would pass on anything"
    );
    assert!(
        offenders.is_empty(),
        "only crates/{UI_CRATE} may name the component library; use moduo_ui instead:\n{}",
        offenders.join("\n")
    );
}

/// Calls that write a colour by hand instead of reading a token.
const LITERALS: [&str; 6] = [
    "hex(",
    "oklch(",
    "oklcha(",
    "rgb(",
    "rgba(",
    "TextStyle::new(",
];

/// A line may keep a literal only with a reason: `// design-literal: <why>`.
const ALLOW: &str = "design-literal:";

fn is_literal_call(line: &str, pattern: &str) -> bool {
    line.match_indices(pattern).any(|(i, _)| {
        let before = line[..i].chars().last();
        let after = line[i + pattern.len()..].trim_start().chars().next();
        // A whole call (not a method, not `some_hex(`) with a literal inside.
        !before.is_some_and(|c| c.is_alphanumeric() || c == '_' || c == '.')
            && after.is_some_and(|c| c.is_ascii_digit() || c == '-' || c == '"')
    })
}

/// Rune's sizing and spacing builders (`.h(24.0)`, `.gap(8.0)`, `.radius(6.0)`) given a number:
/// fixed sizes in disguise. Sizes come from tokens (`theme::px(Token::CtrlH)`) or the 4px scale
/// (`sp(2.0)`). A zero (`.min_h(0.0)`) is layout, not a design value.
fn is_shorthand(line: &str) -> bool {
    let builders = [
        ".h(",
        ".w(",
        ".size(",
        ".min_w(",
        ".max_w(",
        ".min_h(",
        ".max_h(",
        ".gap(",
        ".padding(",
        ".px(",
        ".py(",
        ".pt(",
        ".pb(",
        ".pl(",
        ".pr(",
        ".mx(",
        ".my(",
        ".mt(",
        ".mb(",
        ".ml(",
        ".mr(",
        ".radius(",
        ".border(",
    ];
    builders.iter().any(|b| {
        line.match_indices(b).any(|(i, _)| {
            let rest = line[i + b.len()..].trim_start();
            rest.chars().next().is_some_and(|c| c.is_ascii_digit())
                && !rest.starts_with("0.0)")
                && !rest.starts_with("0.0,")
                && !rest.starts_with("0)")
                && !rest.starts_with("1.0,")
        })
    })
}

#[test]
fn no_design_literals_outside_moduo_tokens() {
    let mut offenders = Vec::new();
    for entry in fs::read_dir(crates_dir())
        .expect("apps/native/crates")
        .flatten()
    {
        let path = entry.path();
        if !path.is_dir() || path.file_name().is_some_and(|n| n == "tokens") {
            continue;
        }
        let mut files = Vec::new();
        files_under(&path.join("src"), &mut files);
        for file in files
            .iter()
            .filter(|f| f.extension().is_some_and(|e| e == "rs"))
        {
            let text = fs::read_to_string(file).expect("a readable source file");
            for (number, line) in text.lines().enumerate() {
                let code = line.split("//").next().unwrap_or_default();
                let literal =
                    LITERALS.iter().any(|p| is_literal_call(code, p)) || is_shorthand(code);
                if literal && !line.contains(ALLOW) {
                    offenders.push(format!(
                        "{}:{}: {}",
                        file.display(),
                        number + 1,
                        line.trim()
                    ));
                }
            }
        }
    }
    assert!(
        offenders.is_empty(),
        "read design values from moduo_tokens (moduo_ui::theme), or mark the line '// {ALLOW} <why>':\n{}",
        offenders.join("\n")
    );
}

#[test]
fn the_literal_check_bites() {
    assert!(is_literal_call("let c = hex(\"#ff0000\");", "hex("));
    assert!(is_literal_call("let c = oklch(0.5, 0.1, 20.0);", "oklch("));
    assert!(!is_literal_call(
        "let c = theme::c(Token::Primary);",
        "hex("
    ));
    assert!(is_shorthand("row().h(24.0)"));
    assert!(is_shorthand("col().gap(8.0).padding(12.0)"));
    assert!(is_shorthand("el().radius(6.0)"));
    assert!(!is_shorthand("row().h(theme::px(Token::RowH))"));
    assert!(!is_shorthand("col().gap(sp(2.0)).min_h(0.0)"));
    assert!(!is_shorthand("el().w_full().h_full()"));
}

/// The one crate that may call into C (`renamex_np` and `flock`, ND-7).
const SWAP_CRATE: &str = "swap";

/// Every crate but `crates/swap` inherits the workspace's `unsafe_code = "forbid"` and never
/// opts out; `crates/swap` sets `deny` and allows its one audited call (`renamex_np`; the lock
/// is std's `flock`).
#[test]
fn only_the_swap_crate_may_use_unsafe() {
    let mut offenders = Vec::new();
    let mut seen_swap = false;
    for entry in fs::read_dir(crates_dir())
        .expect("apps/native/crates")
        .flatten()
    {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let manifest = fs::read_to_string(path.join("Cargo.toml")).unwrap_or_default();
        let swap = path.file_name().is_some_and(|n| n == SWAP_CRATE);
        let inherits = manifest
            .split("[lints]")
            .nth(1)
            .is_some_and(|rest| rest.trim_start().starts_with("workspace = true"));
        if swap {
            seen_swap = true;
            if inherits || !manifest.contains("unsafe_code = \"deny\"") {
                offenders.push(format!(
                    "{}: crates/{SWAP_CRATE} must set unsafe_code = \"deny\"",
                    path.display()
                ));
            }
        } else {
            if !inherits || manifest.contains("unsafe_code") {
                offenders.push(format!(
                    "{}/Cargo.toml: must inherit the workspace lints ([lints] workspace = true)",
                    path.display()
                ));
            }
        }
        let mut files = Vec::new();
        files_under(&path, &mut files);
        let mut allows = 0;
        for file in files
            .iter()
            .filter(|f| f.extension().is_some_and(|e| e == "rs"))
        {
            let text = fs::read_to_string(file).expect("a readable source file");
            for (number, line) in text.lines().enumerate() {
                let code = line.split("//").next().unwrap_or_default();
                if code.contains("unsafe_code") {
                    if swap && code.contains("#[allow(unsafe_code)]") {
                        allows += 1;
                    } else if !swap || !code.contains("deny(unsafe_code)") {
                        offenders.push(format!(
                            "{}:{}: {}",
                            file.display(),
                            number + 1,
                            line.trim()
                        ));
                    }
                }
            }
        }
        if allows > 1 {
            offenders.push(format!(
                "crates/{SWAP_CRATE}: {allows} unsafe allowances; one audited call at most"
            ));
        }
    }
    assert!(
        seen_swap,
        "crates/{SWAP_CRATE} is missing: this test would pass on anything"
    );
    assert!(
        offenders.is_empty(),
        "unsafe code lives only in crates/{SWAP_CRATE}:\n{}",
        offenders.join("\n")
    );
}

/// The test-only Cargo features (ND-10's end-to-end run): the test key, ad hoc updates, a local
/// update server, a never-ready build. A shipped build is `cargo build --release -p moduo-app`
/// with no `--features` (scripts/native/bundle.ts, which refuses them with a real signing
/// identity), so none may be turned on by default or by another crate's dependency on it.
const TEST_FEATURES: [&str; 3] = ["e2e", "e2e-never-ready", "test-server"];

#[test]
fn no_crate_turns_on_a_test_feature() {
    let root = crates_dir().parent().expect("apps/native").to_path_buf();
    let mut manifests = vec![root.join("Cargo.toml")];
    for entry in fs::read_dir(crates_dir())
        .expect("apps/native/crates")
        .flatten()
    {
        let manifest = entry.path().join("Cargo.toml");
        if manifest.is_file() {
            manifests.push(manifest);
        }
    }
    let mut offenders = Vec::new();
    let mut defined = 0;
    for manifest in &manifests {
        let text = fs::read_to_string(manifest).expect("a readable Cargo.toml");
        let mut section = String::new();
        for (number, line) in text.lines().enumerate() {
            let code = line.split('#').next().unwrap_or_default().trim();
            if code.starts_with('[') {
                section = code.to_owned();
                continue;
            }
            let names = TEST_FEATURES.iter().any(|f| code.contains(f));
            let defines = code
                .split_once('=')
                .is_some_and(|(key, _)| TEST_FEATURES.contains(&key.trim()));
            if section == "[features]" && defines {
                defined += 1;
            }
            // A feature may imply another test feature; nothing else may name one.
            let allowed = section == "[features]" && defines;
            if names && !allowed {
                offenders.push(format!(
                    "{}:{}: {}",
                    manifest.display(),
                    number + 1,
                    line.trim()
                ));
            }
        }
    }
    assert!(
        defined >= 3,
        "the test features moved: this test would pass on anything"
    );
    assert!(
        offenders.is_empty(),
        "a test feature is on outside a test build:\n{}",
        offenders.join("\n")
    );
}

/// Cargo builds `tests/it/main.rs` and only what it declares: a file in `tests/it/` with no
/// `mod` line (or `#[path]` from a declared file) would never compile and its tests never run.
#[test]
fn every_file_in_a_one_binary_test_folder_is_declared() {
    let mut missing = Vec::new();
    let mut suites = 0;
    for entry in fs::read_dir(crates_dir())
        .expect("apps/native/crates")
        .flatten()
    {
        let it = entry.path().join("tests").join("it");
        let Ok(main) = fs::read_to_string(it.join("main.rs")) else {
            continue;
        };
        suites += 1;
        let mut texts = vec![main.clone()];
        for item in fs::read_dir(&it).expect("tests/it").flatten() {
            if item.path().extension().is_some_and(|e| e == "rs") {
                texts.push(fs::read_to_string(item.path()).expect("a readable test file"));
            }
        }
        for item in fs::read_dir(&it).expect("tests/it").flatten() {
            let path = item.path();
            let Some(name) = path.file_stem().and_then(|n| n.to_str()) else {
                continue;
            };
            if name == "main" || (path.is_file() && path.extension().is_none_or(|e| e != "rs")) {
                continue;
            }
            let declared = main.lines().any(|l| l.trim() == format!("mod {name};"));
            // A folder beside its file (`ops/` with `ops.rs`) holds that module's children.
            let child_dir = path.is_dir() && it.join(format!("{name}.rs")).is_file();
            let by_path = texts
                .iter()
                .any(|t| t.contains(&format!("#[path = \"{name}/")));
            if !(declared || child_dir || by_path) {
                missing.push(path.display().to_string());
            }
        }
    }
    assert!(
        suites > 0,
        "no tests/it/main.rs found: this test would pass on anything"
    );
    assert!(
        missing.is_empty(),
        "declare these in their tests/it/main.rs (`mod name;`):\n{}",
        missing.join("\n")
    );
}

/// The crates that hold Tasks on the device (specs/native-store-split.md): none may name a backend
/// crate. Their server calls live in an adapter crate per backend (`tasks-supabase`), which the
/// app picks; a store that names one can't be tested, or moved to another backend, without it.
const BACKEND_FREE: [&str; 5] = [
    "tasks-store",
    "tasks-commands",
    "tasks-core",
    "tasks-ui",
    "sync-kernel",
];

/// The backend crates, by package name and by folder.
const BACKEND_CRATES: [(&str, &str); 3] = [
    ("moduo-supabase", "supabase"),
    ("moduo-realtime", "realtime"),
    ("moduo-auth", "auth"),
];

fn is_dependency_table(section: &str) -> bool {
    let name = section.trim_start_matches('[').trim_end_matches(']');
    name.split('.').any(|part| part.ends_with("dependencies"))
}

/// The lines of a Cargo.toml that name a backend crate in any dependency table (normal, dev,
/// build, per-target, or a `[dependencies.<name>]` table), as `line: text`.
fn backend_dependencies(manifest: &str) -> Vec<String> {
    let mut section = String::new();
    let mut out = Vec::new();
    for (number, line) in manifest.lines().enumerate() {
        let code = line.split('#').next().unwrap_or_default().trim();
        if code.starts_with('[') {
            section = code.to_owned();
        }
        if !is_dependency_table(&section) {
            continue;
        }
        let names = BACKEND_CRATES.iter().any(|(package, dir)| {
            code.contains(package) || code.contains(&format!("\"../{dir}\""))
        });
        if names {
            out.push(format!("{}: {}", number + 1, line.trim()));
        }
    }
    out
}

/// The workspace crates a manifest depends on by path (normal and build tables only, which is
/// what a dependent's test build pulls in), by folder name.
fn path_dependencies(manifest: &str, with_dev: bool) -> Vec<String> {
    let mut section = String::new();
    let mut out = Vec::new();
    for line in manifest.lines() {
        let code = line.split('#').next().unwrap_or_default().trim();
        if code.starts_with('[') {
            section = code.to_owned();
            continue;
        }
        let dev = section.contains("dev-dependencies");
        if !is_dependency_table(&section) || (dev && !with_dev) {
            continue;
        }
        if let Some(rest) = code.split("path = \"../").nth(1) {
            if let Some(dir) = rest.split('"').next() {
                out.push(dir.to_owned());
            }
        }
    }
    out
}

#[test]
fn only_the_adapter_reaches_the_backend() {
    let crates = crates_dir();
    let mut offenders = Vec::new();
    for root in BACKEND_FREE {
        // The crate itself (dev tables included: its tests must run without a backend), then
        // every workspace crate its build reaches.
        let mut todo = vec![(root.to_owned(), true)];
        let mut seen = Vec::new();
        while let Some((dir, with_dev)) = todo.pop() {
            if seen.contains(&dir) {
                continue;
            }
            seen.push(dir.clone());
            let manifest = crates.join(&dir).join("Cargo.toml");
            let text = fs::read_to_string(&manifest)
                .unwrap_or_else(|_| panic!("{} has no Cargo.toml", manifest.display()));
            for hit in backend_dependencies(&text) {
                offenders.push(format!("{root} (via {dir}): {}:{hit}", manifest.display()));
            }
            for dep in path_dependencies(&text, with_dev) {
                // A backend crate is already reported by the line that reaches it.
                if !BACKEND_CRATES.iter().any(|(_, backend)| *backend == dep) {
                    todo.push((dep, false));
                }
            }
        }
    }
    assert!(
        offenders.is_empty(),
        "a store crate reaches a backend crate; its server calls belong in the adapter \
         (crates/tasks-supabase):\n{}",
        offenders.join("\n")
    );
}

#[test]
fn the_backend_check_bites() {
    let planted = "[package]\nname = \"x\"\n\n[dependencies]\nserde = \"1\"\n\
        moduo-supabase = { path = \"../supabase\" }\n\n[dev-dependencies]\n\
        moduo-realtime = { path = \"../realtime\", features = [\"testing\"] }\n\
        renamed = { package = \"moduo-auth\", path = \"../auth\" }\n\n\
        [target.'cfg(unix)'.dependencies]\nsb = { path = \"../supabase\" }\n\n\
        [dependencies.moduo-realtime]\npath = \"../realtime\"\n";
    let hits = backend_dependencies(planted);
    assert_eq!(hits.len(), 6, "{hits:#?}");
    // A comment, the package's own name or a non-dependency table is not a dependency.
    let clean = "[package]\nname = \"moduo-supabase\"\n# moduo-realtime is the adapter's\n\
        [dependencies]\nserde = \"1\" # not moduo-auth\n[features]\nauth = []\n";
    assert!(backend_dependencies(clean).is_empty());
    assert_eq!(
        path_dependencies(planted, false),
        ["supabase", "supabase", "realtime"]
    );
}
