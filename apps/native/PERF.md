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
- Differential tests: `tasks-core/tests/it/indexes.rs` (random change runs: `apply == rebuild`, and every read equals the scan it replaced) and `tasks-store/tests/it/pool.rs` (end to end through the store, against a snapshot built from scratch).
- The indexes ride in the snapshot (`Snapshot::indexes`). The UI never builds them: the List's tags, waiting, blocked marks, subtask nesting and counts, the Board's marks, the rail's counts and the detail pane's subtasks read them. A snapshot made by hand gets them with `Snapshot::indexed`.

## 3. Query models (caught up per change) ✅
- **What a snapshot changed** (`tasks-ui/src/step.rs`): the task ids, and whether anything besides the tasks moved (every other table compared by identity, never by value). A snapshot counts its changes from the last one its store published (`changes.base`) and carries that publish's own changes (`changes.before`), so a window that read a later snapshot, or missed one publish, still follows; `Snapshot::store` keeps revs from two stores apart. Anything else reads whole.
- **TasksData** stays on the UI thread, caught up per id (`TasksSelectors::tasks_data_after`, `live_order.rs`): the live tasks are `(position, seq)`-ordered, so a changed row leaves and re-enters by binary search. The maps nobody reads per change (counts, subtasks, blockers, the queue's tasks) are `Lazy`; the views read progress, blocked marks and children from the indexes. Moving it to the store thread was rejected: the store would build it for every reader of every table, and its cost per change is now a pointer copy of the list.
- **List** (`list/catch_up.rs`): when the query is the same (place, selection, filters, search, Display, folds' grouping, snoozes, people, edit rights, the clock's epoch), each task a change can touch (the changed ones, their parents and children, both cursors' rows) is read against the old and the new snapshot: in the place or not, past filters and Completed, its group and its sort key. A row that left is taken out of the rows and its group by binary search, one that came is put in; the group order is kept unless a group came, went or its first row moved (then `group_tasks` over the rows). Counts move by deltas; only touched rows' facts are read again. Upcoming, a saved view's counts and a server search's extra rows rebuild whole. `rebuild.rs` stays the reference.
- **Facts cache** (`list/facts_env.rs`): every row's facts, any place's, kept while its task is the same row and nothing else it reads moved; a step drops the changed tasks', their parents' (progress) and dependents' (blocked). A place opened again reads no facts.
- **The cursor is no input to the items** (`layout::Reveal`): only the folded group, closed Backlog line or parent it opens is. An arrow key lays nothing out.
- **Surfaces pull** (`Surface::stale`): `sync_all` syncs a surface only when it has something to do, read untracked, so hidden ones (Board behind the List, Timeline, Focus, Trash, Templates, Import, closed dialogs) do no work and a surface whose inputs didn't move isn't written (its regions don't build). The rail compares its model; the Board keeps its columns while its rows and context are the very same rows, and reads only changed cards' facts.
- **The clock's epoch** (`Ctx::clock_epoch`): bumped when the clock crosses something a fact reads (midnight, an edge); everything kept per row is kept within one epoch. The Board's facts are dropped with the List's then (a card read "Today" after midnight before).
- Differential tests: `tasks-core/tests/it/derived_after.rs`, `tasks-ui/tests/it/list_catch_up.rs` (random runs of store-like snapshots, with publishes, missed snapshots, places, cursors, Displays, filters, searches, folds and clock moves: a caught-up List and Board equal a whole rebuild after every step), `tasks-ui/tests/it/board_clock.rs`.

## 4. UI (`tasks-ui`, `ui`)
- Tasks state lives in `Tracked` cells, with one Rune `region` per surface (rail, view header, centre, detail).
- The list uses `virtual_rows` with half-screen overscan, and wraps each row in `memo` with a version that covers everything the row draws.
- **Hover is never app state.** Use Rune hover visuals and hover groups.
- `poll` redraws only when a message was actually applied. A minute tick recomputes only time labels; midnight regroups.
- Settings are written off the UI thread, debounced.

## Release build (ND-1, `bun run native:bundle`)
Measured 2026-12-11 on an M-series MacBook, cold target dir, `[profile.release]` thin LTO, one codegen unit, line tables in a packed .dSYM:
- **Build:** about 7 min for `aarch64` and 6 min for `x86_64` from cold (`--universal` runs both, then `lipo`).
- **Size:** 53.7 MB per arch before `strip -x`, 44.6 MB after (local symbols live in the .dSYM, same UUID); the universal app is 90 MB on disk. The .dSYMs are about 250 MB per arch and never ship.
- **Launch to Rune's ready receipt** (`ready_ms`, process start to the first window's `on_ready`, signed-out): 2.45 s on the first launch of a new binary (macOS checks it once), then 0.74–0.81 s.
- Fat LTO wasn't tried: thin already takes 7 min per arch on this machine.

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
5a. Clock and prefs ✅
2b. Shared `Arc<Task>` rows and imbl tables ✅
3. Incremental indexes ✅
4. Pull models and the incremental list ✅
5. Cleanup

## Where the time goes now (10k tasks)
- An edit: the List catches up in ~1 ms; the rest of the ~6 ms is Rune's commit (the centre and the detail pane rebuild, the commit lays out ~2.4k elements).
- An arrow key: the handler is ~0.2 ms. The ~5 ms is Rune's: the commit, paint and motion over ~2.4k elements, about 2 ms of it the detail pane building the new task. Getting under 1.5 ms needs fewer elements per commit (a lighter detail pane, less overscan) or a cheaper Rune commit, not model work.
- A place switch: the List's rebuild for All is ~5 ms (rows, groups, layout; no facts with the cache warm); the frame that builds the new rows is ~10 ms of Rune's.
