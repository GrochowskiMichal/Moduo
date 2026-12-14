# Spec: The native Tasks store, apart from the server

> Status: **Draft** · Owner: mike (engineer mode) · Related: `specs/native-tasks.md` (NT-4 to NT-12, where these crates came from), `apps/native/RUNE.md`, `docs/decisions/data.md` (2026-10-20, the web runtime's one-file-per-module split)

## Scope

`moduo-tasks-store` is meant to hold one person's Tasks on the device: the SQLite copy, the synced collections, the snapshot. Today it also holds every PostgREST call Tasks makes (reads, ops, structure, templates, time, focus runs), the Realtime channels, and `impl TasksServer for Client`. `moduo-tasks-commands` names the Supabase client too (`ClientServer`, the trash and import reads). This spec moves all of that into one adapter crate, `moduo-tasks-supabase`, so the store and the commands only see traits. Why now: Notes, Mail and Calendar get ported next and will copy whatever shape Tasks has; a later backend change (the stack study's own-Postgres and Rust sync service idea) should mean writing one adapter, not editing the store. This is the native twin of the web's `runtime.types.<module>.ts` / `runtime.web.<module>.ts` split.

## Product behavior & UX

Nobody notices anything. Tasks loads, edits, syncs, works offline and updates live exactly as before. The only visible change is in the code: a person adding a module finds a store crate with no server in it and an adapter crate with no store in it.

## Edge cases

- **Rust's orphan rule.** `TasksServer` (tasks-store) can't be implemented for `moduo_supabase::Client` in a third crate, and `From<moduo_supabase::Error> for ServerError` can't live there either. The adapter wraps the client in its own type (`SupabaseTasks`) and maps errors with a function.
- **One adapter type, two ports.** `SupabaseTasks` implements both `TasksServer` (the store's reads and outbox writes) and `CommandServer` (the commands' ops), replacing `ClientServer`. The app's `TaskCommands<Client, ClientServer>` becomes `TaskCommands<SupabaseTasks, SupabaseTasks>`.
- **Types stay with their readers.** The store's and commands' own types (`SyncTable`, `ReadInput`, `IdsResult`, `AccessResult`, `SearchResult`, `LiveChange`, `TasksLiveEvent`, `LiveTable`, `StatusPatch`, `Template`, `TimeReport`, `FocusRun`, …) and their pure row ↔ model conversions stay in tasks-store: the rows are the database's snake_case shape, which the device copy keeps too. Only code that names a `moduo_supabase` or `moduo_realtime` item moves.
- **Realtime's payload.** `parse_live_change` takes `moduo_realtime::Change`. It moves to the adapter, which hands the store `TasksLiveEvent`s; `pump_live` and `token_refreshed` move with `TasksLive`.
- **Tests that need a fake HTTP or socket server move with the code they test** (8 files). The store's own tests already use a fake `TasksServer` (`tests/it/support/mod.rs`) and stay.
- **The perf crate** implements `TasksServer` with its own fake (`crates/perf/src/server.rs`): it keeps working against the trait, untouched.
- **The 32 KB file cap** (`scripts/ci/ratchets.ts`): moves don't grow files; a file that gains imports past the cap splits.
- **`testing` features** stay dev-only: `tests/boundaries.rs` `no_crate_turns_on_a_test_feature` already holds it.

## Acceptance criteria

- **AC1** — `tasks-store`, `tasks-commands`, `tasks-core`, `tasks-ui` and `sync-kernel` name none of `moduo-supabase`, `moduo-realtime` or `moduo-auth` in any dependency table (normal or dev), and a workspace check fails if one does.
- **AC2** — Every PostgREST and Realtime call Tasks makes lives in `moduo-tasks-supabase`: only code that names a Supabase or Realtime item moves (the calls, their table and function names, the channel specs, and the mapping of a client error to `ServerError`). Pure argument builders on shared types (`TrackTimeInput::to_args`, `FocusRunOp::rpc`, `ViewOp::rpc`, `DetailOp::rpc`, `ImportOp::args`/`IMPORT_RPCS`) stay with their types, `p_*` names included (decided 2026-12-13, NB-2 review). The app is the only other crate that builds a `Client` for Tasks, and it hands the store and the commands a `SupabaseTasks`.
- **AC3** — Nothing behaves differently: every existing test passes under its old name in its new place, and against the local stack the app signs in, loads Tasks, creates, edits and completes a task, shows a change made in the web app live, and sends a capture made offline once the network is back.
- **AC4** — `cargo test -p moduo-tasks-store` builds and runs with no Supabase or Realtime crate in its dependency tree.
- **AC5** — The pattern is written down for the next module: a decision entry, a line in `.claude/rules/native-rust.md`, the crate table in `apps/native/RUNE.md` and the native line in `docs/architecture.md`.

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `apps/native/tests/boundaries.rs` · `only_the_adapter_reaches_the_backend` | AC1, AC4 | Reads each listed crate's Cargo.toml and fails if any dependency table names supabase, realtime or auth; a planted line proves it bites. |
| `crates/tasks-supabase/tests/it/reads.rs` (moved from tasks-store) | AC2, AC3 | The paged, delta and tombstone reads still ask PostgREST the same questions. |
| `crates/tasks-supabase/tests/it/ops.rs`, `ops/templates.rs`, `structure.rs`, `time.rs`, `focus_run_wire.rs` (moved) | AC2, AC3 | Every op still sends the web client's `p_*` names and lands its answer the same way. |
| `crates/tasks-supabase/tests/it/live.rs`, `live_pump.rs` (moved) | AC2, AC3 | The channels, payload parsing and resync on rejoin are unchanged. |
| `crates/tasks-supabase/tests/it/server.rs` (new) · `a_client_error_maps_to_network_or_refused` | AC2 | A lost connection is `ServerError::Network`, anything else a refusal with its message (the old `From` impl's cases). |
| `crates/tasks-store/tests/it/*`, `crates/tasks-commands/tests/it/*`, `crates/app/tests/it/*` (unchanged) | AC3 | The store, the commands and the window behave as before, with the same test counts. |
| Manual, local stack (`bun run local:up`, `bun run native:dev`) | AC3 | Sign in, Tasks loads; create, edit, complete; an edit from the web shows live; a capture made with Wi-Fi off goes once it's back on. |
| Review of `.claude/rules/native-rust.md`, `RUNE.md`, `docs/architecture.md`, `docs/decisions/toolchain.md` | AC5 | The store/adapter rule is stated where the next module's builder reads first. |

## Assumptions & technical decisions

- **One adapter crate per module, named for the backend: `moduo-tasks-supabase`.** A backend change is a sibling crate implementing the same traits; the app picks one. Rejected: putting the impls in `moduo-supabase` (it would grow every module's calls and need every store crate), or in `sync-kernel` (it's the backend-neutral kernel).
- **The ports stay with their consumers.** `TasksServer` stays in tasks-store, `CommandServer` in tasks-commands; the adapter depends on both. Rejected: one shared "tasks-api" crate for both traits, which adds a crate and moves the commands' port away from the code that needs it.
- **`SupabaseTasks` replaces `ClientServer`** and wraps `moduo_supabase::Client` (orphan rule). The `*Ops<'a>` structs (`TaskOps`, `StructureOps`, `TemplateOps`, `TimeOps`, `FocusRunOps`) move as they are and stay the one home for their `p_*` names; the app's template job (`app/src/tasks/jobs.rs:431`) keeps calling `TemplateOps` from the adapter (the app is the composition root and may know the backend).
- **`moduo-auth` leaves tasks-store's dev-dependencies** with the moved tests; nothing in the store's own tests signs in.
- **Three blocks, in order.** Each leaves the workspace green, so a stop between blocks is safe. NB-2 and NB-3 touch the same Cargo.toml lines and app wiring, so they don't run in parallel.
- **Durable:** recorded as `docs/decisions/toolchain.md` 2026-12-13, "A native module's store names no backend; its server calls live in one adapter crate per backend".

## Execution blocks

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| NB-1 | The Supabase adapter, with the store's reads | `crates/tasks-supabase`; PostgREST reads and `TasksServer` for `SupabaseTasks` move out of tasks-store; app and perf wiring | AC2, AC3 | — |
| NB-2 | The op calls in the adapter | ops, structure, templates, time, focus runs, `ClientServer` → `SupabaseTasks`; tasks-commands off `moduo-supabase` | AC1, AC2, AC3 | NB-1 |
| NB-3 | Realtime in the adapter, and the boundary | `TasksLive`, `pump_live`, `token_refreshed` move; tasks-store off supabase, realtime and auth; the boundaries check; docs | AC1, AC2, AC3, AC4, AC5 | NB-2 |

## Block briefs

### NB-1 · The Supabase adapter, with the store's reads

- **Goal:** a new crate `apps/native/crates/tasks-supabase` (`moduo-tasks-supabase`) holds the store's PostgREST reads and `impl TasksServer for SupabaseTasks`; the app builds the store on `SupabaseTasks`. tasks-store still depends on `moduo-supabase` for the op modules (NB-2) and Realtime (NB-3).
- **Acceptance criteria:** AC2 — Every PostgREST and Realtime call Tasks makes lives in `moduo-tasks-supabase` (for this block: the reads and the store's outbox writes). AC3 — Nothing behaves differently: every existing test passes under its old name in its new place.
- **Tests:** `crates/tasks-supabase/tests/it/reads.rs` (moved, one binary: `tests/it/main.rs`); new `tests/it/server.rs` · `a_client_error_maps_to_network_or_refused`; tasks-store, tasks-commands, app, perf suites unchanged and green.
- **Start here:** `crates/tasks-store/src/store/server.rs:47` (`From<Error>`: becomes a function in the adapter), `:70` (the trait stays), `:146` (`impl TasksServer for Client`: moves, on a `pub struct SupabaseTasks { client: Client }`). `crates/tasks-store/src/reads.rs`: types and caps (:22-260) stay, the functions from `read_raw` (:332) on and `is_missing_*` (:640-656) move. Wiring: `app/src/tasks/engine.rs:487`, `app/src/tasks/ops.rs:23`. The fake to copy for tests: `crates/supabase/src/testing.rs`.
- **Decisions that apply:** `docs/decisions/toolchain.md:5` 2026-12-13 (store/adapter split); `docs/decisions/data.md:27` (2026-10-20, web runtime one file per module).
- **Traps:** orphan rule (wrap the client, map errors with a fn); the workspace's `members = ["crates/*"]` picks the crate up, `Cargo.lock` changes; run cargo from `apps/native`; every `.rs` under 32 KB; tests go in `tests/it/` with a `mod` line (`boundaries.rs` checks).
- **Not in this block:** the op modules and `ClientServer` (NB-2); Realtime and dropping the deps (NB-3).

### NB-2 · The op calls in the adapter

- **Goal:** `TaskOps`, `StructureOps`, `TemplateOps`, `TimeOps`, `FocusRunOps` and `ClientServer` live in tasks-supabase; `SupabaseTasks` implements `CommandServer` too; tasks-commands has no `moduo-supabase` dependency.
- **Acceptance criteria:** AC1 (for tasks-commands) — names none of `moduo-supabase`, `moduo-realtime`, `moduo-auth`. AC2 — the code that names a Supabase item (the calls, their tables and functions) lives in the adapter; pure argument builders on shared types stay. AC3 — nothing behaves differently.
- **Tests:** moved to `crates/tasks-supabase/tests/it/`: `ops.rs`, `ops/templates.rs`, `structure.rs`, `time.rs`, `focus_run_wire.rs`; tasks-commands, app suites unchanged and green.
- **Start here:** `crates/tasks-store/src/ops.rs:71`, `structure.rs:149`, `templates.rs:562`, `time.rs:252`, `focus_run.rs:172` (each struct and its impl move; the types and row converters above them stay). `crates/tasks-commands/src/client_server.rs:27`, `:56`, and the reads it calls: `import_cmds.rs:143`, `trash_cmds.rs:22`. Wiring: `app/src/tasks/engine.rs:487`, `host.rs:323`, `ops.rs:23`, `jobs.rs:26,431`.
- **Decisions that apply:** `docs/decisions/toolchain.md:5` 2026-12-13 (store/adapter split).
- **Traps:** the `p_*` names are copied from the web client; move them verbatim, never retype. A type that names no Supabase item stays put. `TaskCommands<S, C>` keeps its generics; only the app's alias changes.
- **Not in this block:** Realtime, removing tasks-store's deps, the boundaries check, docs (NB-3).

### NB-3 · Realtime in the adapter, and the boundary

- **Goal:** `TasksLive`, `pump_live`, `token_refreshed` and `parse_live_change`/`parse_access_change` move to tasks-supabase; tasks-store, tasks-commands, tasks-core, tasks-ui and sync-kernel name no backend crate, and a test holds it; the pattern is documented.
- **Acceptance criteria:** AC1, AC2 (as reworded: only code that names a Supabase or Realtime item moves; pure argument builders on shared types, `p_*` names included, stay, so the boundary check reads Cargo.toml dependency tables, not `p_*` strings), AC3 as above. AC4 — `cargo test -p moduo-tasks-store` runs with no Supabase or Realtime crate in its tree. AC5 — decision entry (already written by /s1), `.claude/rules/native-rust.md`, `RUNE.md` crate table, `docs/architecture.md`.
- **Tests:** `apps/native/tests/boundaries.rs` · `only_the_adapter_reaches_the_backend` (with a planted-line check like `the_literal_check_bites`); moved `live.rs`, `live_pump.rs`; full `bun run native:check`; the manual local-stack pass in the PR's Test this.
- **Start here:** `crates/tasks-store/src/live.rs` (types :28-256 stay; `TasksLive` :257, `pump_live` :328, `token_refreshed` :341 and the parsers :178-215 move). Store side: `store/mod.rs:498` (`on_live` takes `TasksLiveEvent`, unchanged). App: `app/src/tasks/engine.rs:32,390,524`. Boundary pattern: `tests/boundaries.rs:296` (`no_crate_turns_on_a_test_feature` reads Cargo.toml the same way).
- **Decisions that apply:** `docs/decisions/toolchain.md:5` 2026-12-13 (store/adapter split).
- **Traps:** a Realtime rejoin must still ask for a read (`Resync`); keep the side-table channels separate (unpublished-table trap in `live.rs`'s header). Drop `moduo-auth` from tasks-store's dev-deps only after the moved tests are gone.
- **Not in this block:** Notes, Mail or Calendar adapters; any backend other than Supabase.

## Out of scope

- Any behaviour change, new feature, or new server call.
- Splitting `moduo-supabase` or `moduo-realtime` themselves, or changing `sync-kernel`.
- Adapters for other modules or backends; this spec sets the pattern they follow.
- The Tauri app (`apps/desktop`).

---

## Definition-of-Ready gate

- [x] **Scope, Product behavior, Edge cases, Acceptance criteria** are all filled and unambiguous.
- [x] **Every acceptance criterion has at least one test** in *Tests that prove them*, with its plain-English note.
- [x] **Open questions is empty.**
- [x] **Data model:** no data change; no tables, columns or migrations.
- [x] Module feature checklist: not a module feature (no spine wiring, MCP tools or widget change).
- [x] **Execution blocks** are decomposed, sequenced, and each is context-sized and self-contained.
- [x] **Every block has a brief** of at most 3 KB that stands alone.
- [x] **Design constraints:** no UI.
- [x] **Manual-test surfaces identified:** the local-stack pass under AC3.

Ready to execute.

## Open questions

- [ ] (none)
