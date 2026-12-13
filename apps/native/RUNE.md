# The native app on Rune

The native app (`apps/native`) draws with [Rune](https://github.com/anomalyco/rune), pinned to one
`dev` rev in the workspace `Cargo.toml`. It was first built on GPUI (specs `native-foundation`,
`native-tasks`); this file is how the GPUI code maps onto Rune, for anyone porting or adding a
surface. The behaviour, wording, states and keys of every surface stay what the specs and the
React app say: only the drawing layer changed.

## Crates

| Crate | Draws? | Notes |
| --- | --- | --- |
| `contracts`, `config`, `auth`, `supabase`, `realtime`, `sync-kernel`, `tasks-core`, `tasks-store`, `tasks-commands`, `tokens` | no | Unchanged by the port. Plain `cargo test`, tokio where they need it. |
| `tasks-supabase` | no | The Tasks adapter: every PostgREST call, `p_*` name and Realtime channel, behind the store's and the commands' ports (`SupabaseTasks`). The store crates (`tasks-store`, `tasks-commands`, `tasks-core`, `tasks-ui`, `sync-kernel`) name no backend crate (`tests/boundaries.rs`); the next module copies the pair (`docs/decisions/toolchain.md`, 2026-12-13). |
| `ui` (`moduo-ui`) | yes | The only crate that names `rune_kit`. Re-exports Rune's core as `moduo_ui::rune`. |
| `tasks-ui` | yes | The Tasks views: state structs plus view functions. |
| `gallery` | yes | Every primitive in every state, at three densities. |
| `app` | yes | The window, sign-in, workspaces, the shell, and the Tasks host. |

## The model, GPUI → Rune

Rune is retained-mode under an immediate-mode API: a window holds **one state value `S`**. A view
is a plain function `fn(&S, &mut Cx<S>) -> El` that runs again after every handler. Handlers are
closures over `&mut S`, queued and run between frames.

| GPUI | Rune |
| --- | --- |
| `Entity<T>` + `impl Render for T` | a plain `struct TState` held inside the window state, plus `fn t_view<S: Host>(t: &TState, ..) -> El` |
| `cx.notify()` | nothing: every handler re-runs the view |
| `cx.emit(Event)` / `cx.subscribe` | the handler calls the owner's method directly, or pushes an intent onto the owner's queue (`Vec<Intent>`) that the owner drains in the same handler |
| `Rc<dyn Fn(.., &mut Window, &mut App)>` callbacks | the view takes no callback: the handler closure does the work on `&mut S` through the host trait |
| `cx.global::<T>()` | a thread-local in `moduo-ui` (`theme`, `region`): every view runs on the UI thread |
| `FocusHandle` | `.key("…")` + `.focusable(true)`; move focus with `Tx::focus(key)` in a `_tx` handler |
| `on_action` / key contexts / keymap | `.on_key(|s, ev, tx| -> bool)` on the focused element or an ancestor, `App::shortcuts` for global ones, `AppSpec::on_key` for unfocused keys |
| `cx.spawn` / background tasks | `rune::Latest<T>` (latest-wins), `rune::task::spawn`, results delivered through `AppSpec::poll` |
| `uniform_list` / `VirtualStack` | `El::virtual_rows(count, row_h, key_fn, build_fn)` |
| `Window::text_style()` inheritance | none: set `.font()` and `.color()` on each `text()` |
| `div().size_full()` | `el().w_full().h_full()`; a scroll area inside a column needs a bounded height and `.min_h(0.0)` on every column above it |
| deferred / anchored popovers | `.anchored*(anchor_key, …)` against another element's key, mounted in the overlay layer |
| `#[gpui::test]` + `TestAppContext` | `rune::Runtime::new(state, view, (w, h), Env::new(dark, scale))`, then `rt.frame(dt)`, `rt.elements()`, `rt.presented(key)`, and its input methods |

### Composing state across crates: the host trait

A handler's closure receives the **window's** state type. A crate below `app` doesn't know that
type, so each one names the slice it owns through a trait, and its views are generic over it:

```rust
// tasks-ui
pub trait TasksHost: 'static {
    fn tasks(&mut self) -> &mut TasksUi;
}

/// Lifts a handler on the Tasks state into one on the window's.
pub fn on<S: TasksHost>(f: impl Fn(&mut TasksUi) + 'static) -> impl Fn(&mut S) + 'static {
    move |s: &mut S| f(s.tasks())
}

pub fn row<S: TasksHost>(facts: &RowFacts) -> El {
    let id = facts.id.clone();
    rune::row().key(format!("task-row/{id}"))
        .on_press(on::<S>(move |t| t.list.set_cursor(&id)))
}
```

`app` implements the trait for its window state. Primitives in `moduo-ui` are generic over `S`
directly (`Button::new("Save").on_press(|s: &mut S| ..)`).

## Rules that carry over

- **Tokens only.** Colours come from `theme::c(Token::…)`, sizes from `theme::px(Token::…)` or the
  4px scale `sp(n)`, type from `TextRole`/`text::font`. A number in `.h(…)`, `.gap(…)`,
  `.padding(…)`, `.radius(…)` or a colour literal fails `tests/boundaries.rs` unless the line
  says `// design-literal: <why>`.
- **Only `moduo-ui` names `rune_kit`.** Every other crate draws with `moduo_ui::rune` (core) and
  `moduo_ui::primitives`.
- **Keys are identity.** Give every interactive or animated element a `.key(..)` scoped by its
  owner (`"task-row/<id>"`, `"detail/title"`): keys keep focus, hover and springs across view
  passes, and tests find elements by them.
- **Rows take facts, never the store.** Facts are worked out once per change, never per frame.
  A list builds only its visible rows (`virtual_rows`), each a `rune::memo` keyed by its own key
  and versioned by everything it draws (`list::view`'s `RowVersion`); its handlers capture ids.
- **Surfaces are regions over `Tracked` state.** Every `TasksUi` surface state and every `Ctx`
  fact is a `rune::Tracked` cell, and `root::tasks_panes` draws the rail, the centre (with the view
  header inside) and the detail pane each as `Overlays::region`: one builds again only when a cell
  it read was written. So a view reads state only through those cells (never a plain field, a
  global or a `Cell`), and a handler writes only what changed (`ui::put`, `ui::write_if`: a `&mut`
  borrow counts as a write). Debug builds check every reused region and panic on a stale one.
- **Hover is paint, never state.** Reveal on hover with Rune's hover groups (`hover_group`,
  `group_opacity`); a handler on pure hover reruns the whole view for every row a scroll moves
  under a resting pointer.
- **Every `.rs` file stays under 32 KB.**

## Gates

- `bun run native:check`: fmt, clippy with warnings as errors, check, test (cargo, the build
  that counts).
- `bun run native:blaze`: `blaze check` over the workspace, the fast incremental loop
  (`docs/decisions/toolchain.md`). Known gap: blaze bounds file reads by the checkout root, and in a
  git worktree it takes the workspace root instead, so the `moduo-supabase` build script
  (it reads `VERSION`) and the contracts drift tests (they read `supabase/functions/_shared`)
  fail to check there. cargo checks them.
- Snapshots: `cargo run -p moduo-app -- --snap out.png` renders the first frame headless.
