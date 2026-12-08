# Native Tasks performance architecture

The native module first ported the web's TypeScript design: one big snapshot rebuilt on every change, selectors cached on list identity, every surface recomputed. Two JavaScript assumptions behind it don't hold in Rust. Copying a list in JS copies pointers, but a `Vec<Task>` clone copies every string. The TS selector caches are module globals, but ours were recreated on every call, so they never hit. Rune adds a third mismatch: it reruns the whole view when app state changes, and nothing told it which part changed.

**Rule: every layer says what changed, and only what depends on it recomputes.** `bun run native:perf` measures it (2k, 10k and 50k task fixtures). `bun run native:perf --check` holds the budgets in `perf-budgets.json` as a ratchet.

## 1. Store (`sync-kernel`, `tasks-store`)
- **Typed pool.** Converted rows are kept by id as `Arc<T>` (`store/pool.rs`). JSON is converted to the typed row only for the ids the change journal names. Overlays patch one id at a time.
- **Change journal** (`sync-kernel/src/journal.rs`). Each snapshot carries `rev` and `changes`. A whole read, a restore or a gap sets `full`. Never infer an empty change.
- **Publishing.** A change only marks the store dirty. Subscribers get at most one snapshot per frame (16 ms), or one per 250 ms during a first load. `snapshot()` is always current, so commands see their own writes (`store/publish.rs`).
- **Device copy.** Only changed rows are written (`store/copy.rs`).
- **Shared rows (2b).** The snapshot's tasks (and tags) are a `Table<T>` (`tasks-core/src/table.rs`): the rows in order as `Arc<Vec<Arc<T>>>`, and the same rows by id in an `imbl::HashMap` with each row's place in the store's order (`seq`). Every reader walks a table in order (lists, boards, filters take `&[Arc<Task>]`) or looks one row up by id, so the ordered list stays a slice of pointers (publishing one copies pointers, never a row) and the by-id map is persistent (the store patches it per changed id; a snapshot holds it for a pointer copy). An `imbl::Vector` was rejected: it would turn every slice signature into an iterator and slow every ordered walk. `Task` doesn't derive `Clone`: a deliberate copy is `Task::to_owned_row`. The pool keeps a converted row's `Arc` while it converts the same (overlays too), so the list and the by-id map hold one pointer per row.

## 2. Indexes (`tasks-core/src/index`, built on the store thread) ✅
- Maps: tags by task, waiting by task, children by parent, tasks by bucket, open and scheduled (drift) tasks by bucket, relations in both directions, queue by task, tasks by assignee. Each is rows filed under a key in an order (`seq`, or position then `seq` for children), in persistent maps.
- Each index has two entry points: `apply(&Changes, &Tables)` updates it incrementally, and `rebuild(&Tables)` is the reference. The store applies each build's own changes (`Lists::build`), not the ones still waiting to be published.
- An index files raw rows; a rule that reads another table or the clock (a tag's name, a blocker being open, drift at `now`) is applied on read, so nothing goes stale when that other thing moves.
- Differential tests: `tasks-core/tests/indexes.rs` (random change runs: `apply == rebuild`, and every read equals the scan it replaced) and `tasks-store/tests/pool.rs` (end to end through the store, against a snapshot built from scratch).
- The indexes ride in the snapshot (`Snapshot::indexes`). The UI never builds them: the List's tags, waiting, blocked marks, subtask nesting and counts, the Board's marks, the rail's counts and the detail pane's subtasks read them. A snapshot made by hand gets them with `Snapshot::indexed`.

## 3. Query models (pull, not push)
- There is no `apply() -> sync_all()` over every surface. A surface computes its model only when read, keyed on the table revisions, the place, the filters and the display settings.
- **List model:** `{ rows: Arc<[RowKey]>, groups, rev }`. When only the data changed, membership is re-checked for the changed ids only, and each is placed with a binary search. A full recompute happens only when the query itself changes.
- The cursor is **not** an input to the list model.
- The pure `tasks-core` functions, which are ports of the web's logic, stay as the reference that incremental code is tested against, so behaviour stays equal to the web's.

## 4. UI (`tasks-ui`, `ui`)
- Tasks state lives in `Tracked` cells, with one Rune `region` per surface (rail, view header, centre, detail).
- The list uses `virtual_rows` with half-screen overscan, and wraps each row in `memo` with a version that covers everything the row draws.
- **Hover is never app state.** Use Rune hover visuals and hover groups.
- `poll` redraws only when a message was actually applied. A minute tick recomputes only time labels; midnight regroups.
- Settings are written off the UI thread, debounced.

## References
- **Rune** (`~/.cargo/git/checkouts/rune-*/105be31`):
  - `README.md` 104-149: what reruns the view; `Live`, `Latest`, `Derived`
  - `research/38-view-rerun-and-commit-cost.md`
  - `memo.rs`, `memo/region.rs`
  - `el/virtual_rows.rs` 77-80, 203-247
  - `rune-core`: `tracked.rs`, `derived.rs`, `latest.rs`
  - `runtime/frame.rs` 446: the fast path that skips the view when state is unchanged
- **Macro** (open source, local-first workspace):
  - `crates/local_cache/cache_core/src/engine/live_query.rs`: maintained views, dependents, journal
  - `immutable-live-rows.ts`: keeps equal rows' identity
  - `create-predicate-query.ts`: single-flight coalescing
- **Zed:** `project_panel` computes `visible_entries` once per change; `outline_panel` debounces at 50 ms.

## Order
0. Harness ✅
1. UI isolation ✅
2a. Store pool, journal and publishing ✅
5a. Clock and prefs
2b. Shared `Arc<Task>` rows and imbl tables ✅
3. Incremental indexes ✅
4. Pull models and the incremental list
5. Cleanup
