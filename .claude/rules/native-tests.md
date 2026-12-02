---
paths: ["apps/native/crates/*/tests/**"]
incident: "Six follow-up commits in two days (NF-12, NF-23, NT-2, NT-9, NT-11, NT-12; 2026-11-28/29) only made frozen contract tests compile or pass rustfmt and clippy"
expires: 2027-02-28
---

# Native contract tests (apps/native)

Contract tests are frozen once committed (`/s2`), so a test that can't compile costs a follow-up commit and a review round.

- **Red means the block's new items are missing, nothing else.** Before committing, `cargo test --no-run -p <crate>` from `apps/native`: every error must name an item the block adds. A wrong path to code that exists (a private module, an item re-exported elsewhere) or an API recalled from memory is a defect in the test (NT-9: `days` is private, `iso_string` comes from `task_rows`; jiff 1.0 builds a zoned instant with `TimeZone::to_timestamp`).
- **`cargo fmt` and `cargo clippy --tests` before the contract commit,** not after: `bun run native:check` runs both with warnings as errors.
- **An element id is `'static`:** a helper that takes `&str` and passes it as an id doesn't borrow-check; take an owned name or a `&'static str` (NF-12). Likewise read a `RefCell` into a local before a `move` closure, not inside it (NF-23).
- **A dialog opens in the window's root layer:** wrap the view in `moduo_ui::Root` and click through `cx.update_window`, never inside `WindowHandle::update` (the `gpui-test-click-in-window-update` ast-grep rule).
