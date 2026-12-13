# Gotchas: Tauri desktop shell and desktop stores

Read before working in `apps/desktop/src-tauri/` and the app's desktop-only code. Index of all areas: [docs/gotchas.md](../gotchas.md).

Compiled on 2026-10-27 (HV-14c, specs/harness-v3.md AC30): every entry became an ast-grep rule, a test, a comment at the trap, a path rule or a doc, or was deleted as stale. A path rule loads by itself when you open a file it covers.

## Where the traps live now

- **ast-grep:** `webview-native-dialog` and `webview-native-dialog-tsx` (`window.confirm/alert/prompt` are async in the webview), `tauri-api-static-import` (only `@tauri-apps/api/core` has a web stub), `rust-dialog-blocking-show`.
- **Path rule:** [desktop-rust](../../.claude/rules/desktop-rust.md) (the cargo gates, quit and dialogs, the bundled UI, `cargo fmt`).
- **Doc:** [docs/desktop-live-verify.md](../desktop-live-verify.md) (scripting native gestures on a debug build).
- **Comments at the trap:** `apps/app/src/lib/print.ts`, `apps/app/src/features/focus/phase-alert.ts`.

## Open entries

None. A new trap goes here (the trap, why, what to do instead) only until it has a better home; one that bites twice becomes a hook, a lint rule or a test.

## Native app (apps/native)

- **Text without a role inherits GPUI's default line height, not the web's.** `moduo_ui::text::font` sets Tailwind's line height for each size (`companion_leading`); a primitive that has `leading-snug` on the web calls `text::snug`, and a container whose children are untyped text sets the body leading itself (Row). Held by the parity measurements (`crates/gallery/tests/parity.rs` against `e2e/tests/visual/native-parity.spec.ts`).
- **A dependency that turns on rustls' `aws-lc-rs` beside the workspace's `ring` breaks every `wss://` session**: with two providers rustls can't pick a default, and the realtime socket's `ClientConfig::builder()` panics. Take the `*-no-provider` TLS feature (the `posthog` crate's `tls-no-provider`) and install ring as the default. Held by `crates/app/tests/tls.rs` (its own test binary: a provider another test installed would hide the panic).
- **A process the app spawns dies when the app quits while frontmost**: loginwindow terminates an app's subordinate processes ("still has subordinate processes … scheduling its subordinates' termination" in `log show`), whatever their process group. The update supervisor is therefore opened as its own Launch Services instance (`open -n -g -j <app> --args --apply-update …`, `crates/app/src/updates.rs` `spawn_supervisor`). The nightly update e2e (`native-update-e2e.yml`) holds the launch hand-off path; Restart from the toast or menu has no automated check yet.
- **`wrangler dev` hands the Worker the custom domain as `request.url`'s host** (`updates.moduo.app` from `routes`), so a local update server offers downloads from production. Pass `--local-upstream 127.0.0.1:<port>` (`scripts/native/update-e2e.ts`).
- **A test that opens a dialog wraps its view in `moduo_ui::Root`** and clicks through `cx.update_window` (a `WindowHandle::update` leases the root view, and a click that redraws it panics).
