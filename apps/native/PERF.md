# Native Tasks performance architecture

The native module first ported the web's TypeScript design: one big snapshot rebuilt on every change, selectors cached on list identity, every surface recomputed. Two JavaScript assumptions behind it don't hold in Rust. Copying a list in JS copies pointers, but a `Vec<Task>` clone copies every string. The TS selector caches are module globals, but ours were recreated on every call, so they never hit. Rune adds a third mismatch: it reruns the whole view when app state changes, and nothing told it which part changed.

**Rule: every layer says what changed, and only what depends on it recomputes.** `bun run native:perf` measures it (2k, 10k and 50k task fixtures). `bun run native:perf --check` holds the budgets in `perf-budgets.json` as a ratchet.

## 1. Store (`sync-kernel`, `tasks-store`)
- **Typed pool.** Converted rows are kept by id as `Arc<T>` (`store/pool.rs`). JSON is converted to the typed row only for the ids the change journal names. Overlays patch one id at a time.
- **Change journal** (`sync-kernel/src/journal.rs`). Each snapshot carries `rev` and `changes`. A whole read, a restore or a gap sets `full`. Never infer an empty change.
- **Publishing.** A change only marks the store dirty. Subscribers get at most one snapshot per frame (16 ms), or one per 250 ms during a first load. `snapshot()` is always current, so commands see their own writes (`store/publish.rs`).
- **Device copy.** Only changed rows are written (`store/copy.rs`).
- **Next (2b).** The snapshot hands out shared `Arc<Task>` rows instead of a deep `Vec<Task>`. Tables become `imbl` maps, so publishing from the store thread costs O(1). `Task` stops deriving `Clone`.

## 2. Indexes (`tasks-core`, built on the store thread)
- Maps: tags by task, children by parent, tasks by bucket, open and drift counts, relations in both directions, queue by task, tasks by assignee.
- Each index has two entry points: `apply(&Changes, &Tables)` updates it incrementally, and `rebuild(&Tables)` is the reference.
- A differential property test checks `apply == rebuild`.
- The indexes ride in the snapshot. The UI never builds them.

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
2b. Shared `Arc<Task>` rows and imbl tables
3. Incremental indexes
4. Pull models and the incremental list
5. Cleanup
