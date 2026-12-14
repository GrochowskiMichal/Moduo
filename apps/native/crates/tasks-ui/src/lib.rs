//! The Tasks views on Rune: one plain state value, [`TasksUi`], and view functions over it.
//!
//! This doc is the design every surface follows. Read it before porting a surface's model or
//! drawing from the GPUI crate (`gpui-ref/tasks-ui/src`), and `apps/native/RUNE.md` for Rune itself.
//!
//! # Data flow
//!
//! ```text
//! tasks-store Store ──(stores' thread)──▶ Arc<Snapshot> ──app poll──▶ TasksUi::set_snapshot
//!   TasksUi::apply: PlanState settles the place ─▶ Ctx { snapshot, data, clock, place, cursor, .. }
//!   ─▶ the List caught up per changed task (list/catch_up.rs; step.rs says what changed), then
//!      each surface whose Surface::stale says it has work: Surface::sync(&Ctx, &mut Out) works
//!      its facts out (facts.rs, columns.rs, layout.rs), kept in its state per task
//!   ─▶ PlanState::settle_cursor over the List's rows ─▶ Surface::cursor_changed on every surface
//! views: fn x_view<S: TasksHost>(t: &TasksUi, ..) -> El   read facts only, never the store
//! input: handler = on::<S>(|t: &mut TasksUi| t.list.step(1, &t.ctx, &mut t.out))
//!   ─▶ TasksUi::flush: UiRequests applied between surfaces, intents moved to the outbox
//!   ─▶ TasksHost::run(Vec<TasksIntent>): the app sends each to the stores' thread, a device file,
//!      a dialog or the OS ─▶ later answers come back as TasksUi::reply(Reply::…)
//! ```
//!
//! - **One state value.** Every GPUI `Entity` (TaskList, TaskBoard, TimelineView, TaskDetail,
//!   FocusView, RailView, the dialogs, the frame itself) is a plain field of [`TasksUi`]
//!   (`t.list`, `t.board`, `t.timeline`, `t.detail`, `t.page`, `t.project`, `t.rail`, `t.capture`,
//!   `t.focus`, `t.time`, `t.templates`, `t.import`, `t.views`, `t.trash`, `t.dialogs`). The app's
//!   window state holds one `TasksUi` per open workspace and implements [`TasksHost`].
//! - **Shared facts live in [`Ctx`]** (`t.ctx`): the snapshot and its derived tables, the clock,
//!   edit rights, the selection and the place, the cursor, the people. A surface never keeps a copy
//!   of them; it keeps only what it derives (row facts, columns, items) and its own UI state (folds,
//!   drafts, drag, open menus, the highlighted row).
//! - **Views are functions** `fn x_view<S: TasksHost>(t: &TasksUi, ..) -> El`. They read state and
//!   attach handlers; they hold no logic. Every operation a view triggers is a method on a
//!   sub-state, so it is tested with plain `cargo test` without drawing.
//!
//! # The one rule for messages
//!
//! **Inside `TasksUi`, a change is a method call; anything that leaves `TasksUi` is an intent.**
//! No sub-state holds a callback (`Rc<dyn Fn>` is gone, save [`choices::Pick::Ui`] on a menu row).
//! A sub-state method that reacts to input has the shape
//!
//! ```ignore
//! pub fn op(&mut self, /* args */, ctx: &Ctx, out: &mut Out)
//! ```
//!
//! It changes its own fields, reads [`Ctx`], and reports anything else to [`Out`]:
//!
//! - **a request of another surface** — [`ui::UiRequest`]: `Cursor(Option<id>)` (the old
//!   `on_cursor`), `Pick(place)` (`on_pick`), `Focus(key)`, `OpenPage(id)`/`ClosePage`,
//!   `Selection(ids)` (`on_selection`), `OpenCapture`, `DisplayChanged`, `StartAddSection`,
//!   `OpenDialog`, `OpenImport`, `OpenTemplateDialog`, `TrackTime`, `TimeReport`, `ApplyView`:
//!   dialogs inside Tasks open by request, not through the app. [`TasksUi::flush`] applies them right after
//!   the handler, in the same frame. Add a variant (and its arm in `flush`) when a surface needs
//!   another; never let one sub-state hold another.
//! - **an intent for the app** — [`TasksIntent`] (`out.push(..)`): every write
//!   (`ListIntent`, `TaskEdit`, `BulkIntent`, drops, `RailIntent`, …, the old `on_intent`,
//!   `on_edit`, `on_bulk`, `on_drop`, `OnRailDrop`, `OnDropMany`), every read the app answers
//!   (`ServerSearch`, `FeedRequest`, `LoadFolds`, `LoadDisplay`) and every pref write
//!   (`RememberPlace`, `SaveDisplay`, `SaveFold`). The per-surface enums keep their GPUI names and
//!   live together in [`intent`], so the app's runners port unchanged.
//!
//! Menus are data too: a picker returns [`choices::Choices`], whose rows carry a
//! [`choices::Pick`] (`Out(intent)` or `Ui(fn(&mut TasksUi))`). A test reads a menu's labels and
//! the intent each row sends; the drawing maps `Choices` onto `moduo_ui`'s `Menu`.
//!
//! # Where commands run, and their Undo toasts
//!
//! This crate runs no command and has no `moduo-tasks-commands` dependency. The app's
//! `TasksHost::run` sends each write intent to the stores' thread (`tasks::engine`, `tasks::ops::run`,
//! `run_bulk`, `run_drop`: a command reads the store's row when it runs, never the row the List
//! drew). The commands' `Notifier` sends toasts back to the UI thread; an Undo closure stays on the
//! stores' thread under an id, and the app's toast shows "Task deleted · Undo" whose press sends
//! [`TasksIntent::Undo`]`(id)` (or the app calls its engine directly; the toast is the app's, not a
//! Tasks surface). Edit rights are checked twice: the views write nothing without `ctx.can_edit`,
//! and the stores' thread refuses again.
//!
//! # Focus, keys and the cursor
//!
//! - **The cursor has one owner**, `TasksUi::plan` (`PlanState`, NT-15). Surfaces report gestures
//!   (`out.cursor(Some(id))`: a click, ↓ j ↑ k, Esc) and draw `ctx.cursor`; they never move a copy
//!   of their own. After each change of rows `TasksUi::apply` settles it (a neighbour of a row that
//!   went, else the backstop's pick; Focus and Upcoming opt out, `ui::has_backstop`), then calls
//!   `Surface::cursor_changed` on every surface (the List scrolls to it and opens a fold holding it).
//! - **Keys have meanings, not bindings.** [`keys`] lists every Tasks shortcut ([`keys::BINDINGS`]:
//!   id, scope, label, chords, [`keys::TaskKey`]). A focusable container sets
//!   `.on_key(on_key::<S>(keys::LIST_SCOPES))` (or `BOARD_SCOPES`, `TIMELINE_SCOPES`,
//!   `FOCUS_SCOPES`, `PAGE_SCOPES`): [`keys::key_action`] reads the event in its scopes, narrowest
//!   first, and [`TasksUi::key`] routes the `TaskKey` to the surface the centre shows
//!   ([`ui::Centre`]); `Surface::key` answers whether it handled it (Esc with nothing to clear
//!   bubbles). A text field or an open menu is focused instead of the container, so it keeps its
//!   own keys; nothing here fires from a field unless `in_inputs` (⌘N).
//! - **Focus moves by key.** A surface asks `out.focus("list/title-edit")`; [`on_tx`] and
//!   [`on_key`] apply it with `Tx::focus`. Element keys are scoped by owner: `task-row/<id>`,
//!   `list/…`, `board/card/<id>`, `detail/title`, `timeline/row/<id>`.
//! - **Text drafts are `rune::TextEdit`s** held in the sub-state (the title being renamed, quick
//!   add, the search field); the drawing passes them to `moduo_ui`'s text field with a lens
//!   (`|s: &mut S| &mut s.tasks().list.title_edit`), and the surface's commit method reads them.
//!
//! # Background work
//!
//! Nothing here blocks or spawns. A search the server answers, an import file to read and parse, a
//! template body, the feed, a time report: the surface pushes the read intent, the app runs it
//! (`rune::task::spawn`, the stores' thread, `rune::Latest` for latest-wins searches) and delivers
//! the result from `AppSpec::poll` as `tasks.reply(`[`Reply`]`::…)`, which [`reply::apply`] hands
//! to the surface's own setter. A new answer is a new `Reply` variant plus one arm in `apply`.
//!
//! # Porting a surface
//!
//! Split each old file into its model (fields and methods on the sub-state, tested in
//! `tests/<surface>.rs` against `TasksUi`) and its drawing (`fn x_view<S: TasksHost>`; until drawn,
//! a stub returning `rune::text(..)` marked `// TODO(rune-port): draw` naming the old file).
//! Keep the old wording, keys and behaviour; keep each file under 32 KB; tokens only in drawing.

pub mod board;
pub mod capture;
pub mod choices;
mod clock_edges;
pub mod columns;
pub mod date_pickers;
pub mod detail;
pub mod dialogs;
pub mod edit;
pub mod facts;
pub mod focus;
pub mod full_page;
pub mod host;
pub mod import;
pub mod intent;
pub mod keys;
pub mod layout;
pub mod list;
pub mod pickers;
pub mod project_panel;
pub mod rail;
pub mod reply;
pub mod row;
pub mod saved_views;
pub mod states;
pub mod step;
pub mod templates;
pub mod time;
pub mod timeline;
pub mod trash;
pub mod ui;
pub mod words;

pub use host::{on, on_key, on_tx, TasksHost};
pub use intent::TasksIntent;
pub use reply::Reply;
pub use ui::{Centre, Ctx, Out, Surface, TasksUi, UiRequest};
pub mod root;
