# Native app (Rune), apps/native

A separate app beside the Tauri one, in its own Cargo workspace, drawn with Rune. Plan and blocks: `specs/native-foundation.md`, `specs/native-tasks.md` (written for GPUI; the behaviour still holds). How GPUI maps onto Rune, and the drawing rules: [apps/native/RUNE.md](../../apps/native/RUNE.md). Locked calls: [docs/decisions/desktop-release.md](../../docs/decisions/desktop-release.md), [docs/decisions/toolchain.md](../../docs/decisions/toolchain.md) (2026-12-07).

- **Run cargo from inside `apps/native`:** the toolchain pin is read from the working directory, so `--manifest-path` from the root builds with the wrong compiler.
- **`bun run verify` covers no Rust.** A block that touches `apps/native` must pass `bun run native:check` (fmt, clippy with warnings as errors, tests). `bun run native:blaze` is the fast incremental check while editing; cargo is the gate. `bun run native:dev` runs the app; `cargo run -p moduo-app -- --snap out.png` renders a frame headless.
- **Only `crates/ui` (`moduo-ui`) may name the component library** (`rune_kit`). Every other crate takes Rune's core from `moduo_ui::rune` and components from `moduo_ui::primitives`. `apps/native/tests/boundaries.rs` fails otherwise, and on a number in a sizing builder (`.h(24.0)`) without `// design-literal:`.
- **Rune is one git rev.** `rune`, `rune-kit` and all nine `[patch.crates-io]` entries share it. Never bump it inside a feature block: a bump is a block of its own, re-copying the patch list from Rune's root `Cargo.toml` at the new rev; `cargo check` must print no "patch was not used". Read the API from the pinned sources (`~/.cargo/git/checkouts/rune-*/105be31*/`), not from memory: `crates/rune/README.md` (model, layout rules, key routing), `crates/rune-kit/README.md`.
- **One state value per window.** A view is `fn(&S, &mut Cx<S>) -> El` and runs again after every handler; nothing is notified. A crate below `app` names its slice through a host trait (`TasksHost`) and its views are generic over it.
- **A scroll area needs a bounded height** and `.min_h(0.0)` on every column above it, or it collapses to zero.
- **Nothing is shared with the Tauri app:** not its bundle id (`com.moduo.desktop`), its Keychain service or its data folder. A Keychain item belongs to the app that made it.
- **Every `.rs` file stays under 32 KB** (`scripts/ci/ratchets.ts`). Split early.
- **Data crates carry no UI.** Auth, Supabase and sync code runs on tokio and tests with plain `cargo test`; results reach a window through `AppSpec::poll` and a waker.
- **A cold dependency resolve can fail on a stale crates.io index** ("candidate versions found which didn't match"): run `cargo fetch` again, the lockfile is right.
- **Tests:** `rune::Runtime::new(state, view, (w, h), Env::new(dark, 2.0))`, then `rt.frame(dt)` and `rt.elements()` / `rt.presented(key)`; find elements by `.key(..)`.
- **Each worktree's `apps/native/target` reaches 4–8 GB:** delete it once its PR merges.
