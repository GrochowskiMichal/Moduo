---
paths: ["apps/native/**"]
incident: "bun run verify covers no Rust, and Rune is a pre-release git rev whose patches Cargo does not inherit (docs/decisions/toolchain.md, 2026-12-07)"
expires: 2027-03-31
---

# Native app (Rune), apps/native

Own Cargo workspace beside the Tauri app, drawn with Rune. Specs: `specs/native-foundation.md`, `specs/native-tasks.md`. GPUI→Rune mapping and drawing rules: [apps/native/RUNE.md](../../apps/native/RUNE.md). Decisions: [toolchain.md](../../docs/decisions/toolchain.md) (2026-12-07), [desktop-release.md](../../docs/decisions/desktop-release.md).

- **Run cargo from inside `apps/native`:** the toolchain pin is read from the working directory.
- **The gate is `bun run native:check`** (fmt, clippy -D warnings, tests); `verify` covers no Rust. `native:blaze` is the fast edit loop; `native:dev` runs the app; `cargo run -p moduo-app -- --snap out.png` renders headless.
- **Only `crates/ui` names `rune_kit`**; others use `moduo_ui::rune` and `moduo_ui::primitives`. `tests/boundaries.rs` also fails on a sizing number (`.h(24.0)`) without `// design-literal:`.
- **Rune is one git rev** for `rune`, `rune-kit` and the nine `[patch.crates-io]` entries. A bump is its own block, re-copying the patch list; `cargo check` must print no "patch was not used". Read the API from `~/.cargo/git/checkouts/rune-*/<rev>/` READMEs, not memory.
- **One state value per window.** A view is `fn(&S, &mut Cx<S>) -> El`, rerun after every handler. Crates below `app` reach their slice through a host trait (`TasksHost`).
- **A scroll area needs a bounded height** and `.min_h(0.0)` on every column above it.
- **Nothing is shared with the Tauri app** (bundle id, Keychain service, data folder).
- **A store crate names no backend:** its PostgREST and Realtime calls live in the module's adapter crate (`tasks-supabase`); `tests/boundaries.rs` holds it.
- **Data crates carry no UI:** tokio, plain `cargo test`; results reach a window via `AppSpec::poll`.
- **Tests:** `rune::Runtime::new(..)`, `rt.frame(dt)`, find elements by `.key(..)`. In `app`, `ui`, `tasks-*` every integration test is a module of one binary, `tests/it/main.rs` (one link, not one per file): add a file there and a `mod` line; run one with `cargo test -p <crate> --test it <filter>`.
- **`.rs` files stay under 32 KB; `target` reaches 4–8 GB per worktree:** delete it after merge.
