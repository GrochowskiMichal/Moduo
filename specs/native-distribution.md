# Spec: Native app distribution (spec 12 of the native port)

> Status: **Draft** · Owner: mike (engineer mode) · Related: `specs/native-foundation.md` (row 12 of the port), `docs/release.md` §5 and §7, `docs/decisions/desktop-release.md`

## Scope

Moduo Native (the Rune app in `apps/native`) runs today only through `cargo run`. This spec ships it: a signed, notarized Mac app for Apple Silicon and Intel; a CI pipeline that publishes it to R2 next to the Tauri app; an in-app updater that cannot be tricked and rolls back a build that doesn't start; and crash reports plus launch health that can pause a bad rollout automatically. First users are the founders on the **staging** channel (dogfood). The production channel is wired in the last block, so cutover (spec 13) only has to point people at it.

It reuses what the Tauri app built (CalVer, the update server, R2, rollout share, kill switch, the Mac runner, notarization) instead of building a second pipeline. It improves on it in five places: the whole update manifest is signed; each channel trusts its own **set** of keys; an update the new build can't start is rolled back on its own; release builds keep symbols so crashes can be read; and the CI tests the updater end to end.

Identity: dogfood builds ship as **Moduo Native** (`com.moduo.native`). At cutover the native app takes over the Tauri app's identity (`com.moduo.desktop`, delivered as the Tauri app's last update); spec 13 does that move. This spec only keeps it possible (same Apple team, identity in one place).

## Product behavior & UX

Main flow (a founder, staging):
1. Download `Moduo Native.dmg` from `updates.moduo.app/download/native/staging/latest/Moduo-Native.dmg`. Open it, drag the app to Applications, open it. macOS opens it without a warning (notarized, stapled).
2. The window title says "Moduo Native" (no "CLOUD (production data)" suffix in a release build). The app menu has **About Moduo Native** (Version `2026.1211.0-rc.12`, Build `<build> · <sha7>`) and **Check for Updates…**.
3. 8 s after launch and every hour, the app asks the update server for its channel. Nothing shows while there's no update.
4. When a newer build is offered, it downloads in the background, is checked (signature, size, hash, Apple signature and team), and is put beside the installed app. Then a toast: **"Moduo Native {version} is ready"** with **Restart**. The same line sits in the app menu as **Restart to Update**.
5. Restart: the app quits, the update is swapped in, the new version opens with the same window. If it hasn't drawn its first window within 15 s, the old version is put back and reopened, and that build is never offered to this Mac again. Toast on the reopened app: "The update didn't start, so Moduo Native stayed on {old version}."
6. Not restarted? The next launch applies it the same way (a short pause at launch, the same rollback).
7. **Check for Updates…** with nothing new: a toast "Moduo Native is up to date". Offline: "Can't check for updates while offline".

Other states:
- **Running from the disk image or from Downloads** (macOS runs such an app from a hidden read-only copy): the first launch shows a dialog "Move Moduo Native to Applications?" with **Move** and **Not now**. Move copies it to /Applications (or ~/Applications when /Applications isn't writable), opens the copy and quits. Until moved, updates show the existing gate banner style line "Download the latest version" with a link to the .dmg, instead of auto-updating.
- **Installed where the person can't write** (an admin installed it in /Applications for a standard user): same download line, no auto-update, no error.
- **A crash** (a panic anywhere, or the process dies): nothing new to see. On the next launch the report goes out in the background.

Copy is provisional; Maciej ratifies it with the rest of native's chrome.

## Edge cases

- Offline or the server down at a check: silent, retry at the next hourly check.
- The server answers 204 (paused, outside the rollout share, nothing newer): nothing happens.
- A download interrupted or the disk full: the partial file is deleted; the next check starts over.
- A signature, size, hash, channel, arch or URL mismatch: the update is thrown away, logged, reported once as an `native_update_rejected` event; never applied.
- The extracted app isn't signed by our Apple team, or `codesign --verify` fails: thrown away, same as above.
- An offer older than or equal to the running build: refused (never downgrade).
- A build this Mac rolled back before: refused even when offered again.
- Two copies of the app: the second only brings the first forward (single instance, unchanged).
- The person quits during the download: the next launch resumes from the next check.
- Restart while a Tasks write is waiting to sync: writes already sit in the device copy's queue on disk and sync after the restart.
- The new build crashes before its first window: rollback within 15 s, old version reopened.
- The machine loses power mid-swap: the swap is one atomic rename, so the live path always holds a whole app; the other one stays in the staging folder and the next launch cleans it.
- A panic in a background (tokio) task: already re-raised on the UI thread; it reaches the panic report like any other.
- A hard crash that isn't a panic (abort, segfault): the next launch sees the unclean-exit marker and sends one `native_unclean_exit` event with the newest macOS crash report (`.ips`) for this app attached.
- Rollout auto-pause fires on staging: the founders get a GitHub issue; installs already updated stay as they are (we roll forward with a fix).

## Acceptance criteria

- **AC1** — `bun run native:bundle` builds a release `Moduo Native.app` (and `--universal` a universal one) with real version keys, the Moduo icon, hardened runtime, and signed with the given identity (ad hoc when none). Its About panel shows the version and build; the window title has no backend suffix.
- **AC2** — `native:bundle` refuses to build a release without the Supabase URL and key to bake in, never bakes values Bun loaded from an env file, and a release binary never reads `.env.local`.
- **AC3** — A panic in a release build is sent to PostHog Error Tracking as a personless `$exception` with a symbolicated stack trace (after CI uploads that build's symbols). A non-panic crash is reported on the next launch as `native_unclean_exit`. Each launch that reaches its first window sends one `native_launch` event. None of these carries a person id, workspace id or content.
- **AC4** — An update manifest is signed in full (ed25519). The app accepts it only if a key from its channel's compiled key set verifies it, the channel, target and arch match, the build is newer than the running one and not rolled back here, and the download URL is the server's own path. The TypeScript signer and the Rust verifier agree on shared test vectors.
- **AC5** — The update server answers `/native/<channel>/<target>/<arch>?build=&install=` with 204 or an `update` offer; obeys pause, rollout share and a revoked list kept apart from the Tauri app's; serves build files and a `latest` .dmg redirect. `desktop-rollout.yml` sets them with kind `app`.
- **AC6** — A push to `mike` or `develop` that touches `apps/native` builds, signs, notarizes and publishes a staging build: per-arch update zips, a stapled universal .dmg, signed manifests, the symbols uploaded to PostHog; the channel pointer only moves forward; a re-run never republishes a build under a new number.
- **AC7** — The app checks 8 s after launch and hourly, downloads and verifies an offer, and shows "ready" with Restart; Check for Updates… answers up to date / offline.
- **AC8** — Restart (or the next launch) swaps the app atomically and opens the new one; if it doesn't report ready within 15 s, the old one is restored and reopened, and that build is marked bad on this Mac.
- **AC9** — Running translocated or from the disk image offers Move to Applications; an install folder the person can't write falls back to the download line; neither path errors.
- **AC10** — A scheduled job pauses a channel's native rollout on its own when the newest build's crash-free rate drops under the threshold, counting starts that crash before the first window, and opens a GitHub issue saying it paused or why the pause failed.
- **AC11** — A nightly CI job proves the whole update loop on a real Mac: install N, update to N+1 from a local update server, then a build that never gets ready rolls back to N+1.
- **AC12** — A `v*` release builds and publishes the production native app when `apps/native` changed since the production native build (or it's a week old), with production's own keys; `docs/release.md` has the native runbook.

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `scripts/native/bundle.test.ts` · "writes Info.plist with version, build and identity" | AC1 | The plist the bundler writes has the right keys and values. |
| `scripts/native/bundle.test.ts` · "refuses a release build without the Supabase values" | AC2 | The bundler stops before cargo when the backend isn't set. |
| `apps/native/crates/config/tests/backend.rs` · `a_release_build_reads_only_baked_and_process_values` | AC2 | Release builds ignore the repo env files. |
| `apps/native/crates/app/tests/window_title.rs` · `a_release_title_has_no_backend_label` | AC1 | The title is plain in release builds. |
| `apps/native/crates/app/tests/build_info.rs` · `about_shows_version_and_build` | AC1 | The About values come from the baked build info. |
| `scripts/native/bundle.mac.test.ts` (macOS only) · "signs with hardened runtime" | AC1 | The bundled app verifies and carries the runtime flag. |
| `apps/native/crates/health/tests/report.rs` · `a_panic_report_has_no_person_or_content` | AC3 | Panic events carry only build, arch, OS and the stack. |
| `apps/native/crates/health/tests/unclean.rs` · `a_stale_marker_reports_one_unclean_exit` | AC3 | A crash leaves a marker the next launch reports once. |
| `apps/native/crates/health/tests/unclean.rs` · `a_clean_quit_leaves_no_marker` | AC3 | Quitting normally reports nothing. |
| `apps/native/crates/updater/tests/verify.rs` · `accepts_only_a_manifest_a_channel_key_signed` (+ one test per refusal) | AC4 | Every refusal reason (key, channel, arch, older, bad, URL, size, hash) bites. |
| `apps/native/crates/updater/tests/vectors.rs` · `verifies_the_typescript_vectors` | AC4 | Rust verifies what the TS signer signed, byte for byte. |
| `scripts/release/native-manifest.test.ts` · "signs canonical JSON and verifies it" | AC4 | The signer's output round-trips and the vectors file is current. |
| `infra/update-server/src/native.test.ts` · "native check: …" (update, 204s, rollout, revoked, downloads, latest redirect) | AC5 | The new routes answer like the Tauri ones, apart from them. |
| `.github/workflows/native-release.yml` run on `mike` · post-publish checks step | AC6 | After publishing, the server offers the new build and every file answers. |
| `scripts/release/native-publish.test.ts` · "never moves the pointer backwards" | AC6 | Publishing an older or equal build is a no-op. |
| `apps/native/crates/updater/tests/check.rs` · `checks_at_8s_then_hourly` / `up_to_date_and_offline_answers` | AC7 | Timing and the manual check's answers, on a fake clock and server. |
| `apps/native/crates/updater/tests/download.rs` · `a_partial_or_wrong_download_is_deleted` | AC7 | Bad downloads never reach the staging folder. |
| `apps/native/crates/updater/tests/apply.rs` · `swaps_and_keeps_the_old_until_ready` / `rolls_back_when_never_ready` / `marks_a_rolled_back_build_bad` | AC8 | The apply protocol on fake bundles (shell-script apps). |
| `apps/native/crates/app/tests/instance.rs` · `a_relaunch_waits_for_the_old_process` | AC8 | The new process doesn't exit because the old one still holds the lock. |
| `apps/native/crates/updater/tests/location.rs` · `translocated_and_dmg_paths_are_not_updatable` / `an_unwritable_folder_falls_back` | AC9 | Where updates are possible, decided from paths. |
| `scripts/release/native-health.test.ts` · "pauses under the threshold with enough launches" | AC10 | The rule, and that too few attempts never pause. |
| `.github/workflows/native-update-e2e.yml` (nightly) | AC11 | The real loop on a real Mac, with a never-ready build. |
| `scripts/release/native-needed.test.ts` · "builds when apps/native changed or weekly" | AC12 | The production gate's rules. |

## Assumptions & technical decisions

- **One release system, a second product.** Native gets its own update-server routes (`/native/…`), R2 prefix (`native/<channel>/`), KV keys (`native:<ch>`, `native-revoked:<ch>`) and workflows, reusing the server's rollout bucket, kill switch, notarize script and Mac runner. Rejected: a copy of `_desktop-release.yml` (1,039 lines, mostly Tauri-specific); putting native under `desktop/` (collides with the 5-part route and `newestWith`'s listing).
- **Our own updater, not Sparkle.** We own the server, the manifest signing (OTA SF-4) and Rune's install protocol already; Sparkle would bring an appcast, XPC services and a framework to sign, and would bypass the kill switch and rollout. Rejected: Sparkle 2; Tauri's updater (not available, and its manifest is unsigned).
- **Manifest:** canonical JSON `{kind:"moduo-native-app", schema:1, channel, target, arch, build, version, gitSha, file, size, sha256, minOs, keyId}`, signed whole with ed25519 (node:crypto in TS, `ed25519-dalek` `verify_strict` in Rust), one manifest per arch. Notes are not in it (the toast doesn't show notes).
- **Keys:** one key set per channel compiled into the app (`crates/updater/src/keys.rs`), each key with an id; a manifest names the key that signed it. Rotation ships a build trusting old + new, then swaps the secret. Secrets `MODUO_NATIVE_KEY_STAGING` / `_PRODUCTION` in `desktop-signing`, never the Tauri minisign key or the OTA keys. Rejected: one key per channel (Tauri's stranded-install problem, release.md §7).
- **Never downgrade.** A bad build is pulled by pausing or revoking and fixed by rolling forward. Rejected: server-driven rollback offers, because the revoked list is unsigned and would allow downgrade attacks.
- **Build number:** the commit time (`git log -1 --format=%ct`), the same rule as OTA bundles, for both channels; it orders updates and is `CFBundleVersion`. The version string is `VERSION` (CalVer), `-rc.<run>` on staging. Rejected: the calendar build number `YYYYMMDDNNNN`, because staging has none.
- **Apply protocol:** Rune's (`mac_app_install.py`, `mac-app.md`) reimplemented in Rust inside the app: flock a sibling `.install.lock`, stage beside the bundle, `renamex_np(RENAME_SWAP)`, open the new one with `RUNE_READY_DIR`, wait 15 s for its receipt, swap back on failure. The supervisor is the app's own binary run as `moduo-app --apply-update <args>` from the old bundle (still on disk in the staging folder), opened as its own Launch Services instance (`open -n -g -j <app> --args --apply-update …`), after the old app quits. A detached child (`process_group(0)`) was dropped after ND-10's e2e: loginwindow terminates an app's subordinate processes when it quits while frontmost. Rejected: shipping Python (not on a clean Mac); self-rollback inside the new build (can't run if it crashes first).
- **Unsafe code:** `renamex_np` needs FFI. It lives in one tiny crate, `crates/swap`, which doesn't inherit the workspace's `unsafe_code = "forbid"` (it sets `deny` and allows one audited call); the install lock is `flock` through std's `File::try_lock`, so it needs none (ND-7). `tests/boundaries.rs` checks no other crate opts out and the swap crate keeps to one allowance.
- **Archive and checks:** per-arch `.zip` made with `ditto -c -k --keepParent` (keeps the signature), extracted with `ditto -x -k`; after extraction `codesign --verify --deep --strict` and the team id must equal the running app's. Notarized but not stapled (updater-installed apps aren't quarantined; Gatekeeper checks online), as the Tauri per-arch bundles.
- **Universal:** cargo builds `aarch64-apple-darwin` and `x86_64-apple-darwin`, `lipo` makes the universal binary for the .dmg; updates are per-arch. Intel stays until PostHog shows no Intel launches (Mike, 2026-12-11).
- **Release profile:** `lto = "thin"`, `codegen-units = 1`, `debug = "line-tables-only"`, `split-debuginfo = "packed"` (makes the .dSYM PostHog's `hog` CLI uploads), `strip = "none"`, `panic = "unwind"` (Rune's panic recovery needs it). The bundler then runs `strip -x` on the shipped binary: local symbols live only in the .dSYM (same Mach-O UUID), 17% smaller; a backtrace the app prints itself loses local names. Measured in `apps/native/PERF.md` (ND-1).
- **Crash reporting is PostHog Error Tracking** (Mike, 2026-12-11): the `posthog` crate with `capture_panics(true)` through the global client (its hook chains to ours); symbols uploaded per build with `hog error-tracking upload` (matched by Mach-O UUID). Hard crashes: an unclean-exit marker plus the newest `~/Library/Logs/DiagnosticReports/moduo-app-*.ips` sent on the next launch. Rejected: Sentry (Mike chose PostHog); writing our own minidump handler.
- **Privacy:** health events are personless (`distinct_id` = a random install id kept in the data folder, never linked to the person), carry build, version, arch, macOS version and the stack, and nothing typed by a person; a panic message is cut to 200 characters. They go out from every build without a consent prompt: the web asks consent for product analytics (per person, opt-in), and this is crash diagnostics, not analytics. See ❓ Needs you.
- **Health gate:** `native-health.yml` every 30 minutes queries PostHog (HogQL) for the newest published build per channel, over the last 24 h: launches (`native_launch` events), panics (installs with a posthog-rs `$exception`, `uniq` over the event's distinct id, which is the app's random install id, never a person) and unclean exits (events, counted against `crashed_build`). Crashes = panics + unclean exits. Attempts = max(launches, crashes), i.e. launches plus the crashes beyond them, which had no launch. Crash-free rate = max(0, launches − crashes) / attempts, so it is 1 − crashes / launches while crashes ≤ launches, and 0 for a build that crashes on every start. A rate under 97% over at least 20 attempts makes the pause job, in the `native-health` environment (develop only, no reviewers), write `native:<ch>` through the KV REST API with `NATIVE_HEALTH_KV_TOKEN` (Workers KV Storage: Edit only), then open an issue saying "paused" or "pause failed: <reason>" (a missing token warns and the issue says so). An open issue from the workflow for that build stops it acting again. Thresholds live in the script.
  - *Assumption (2026-12-12, Mike's call):* the pause runs unattended in `native-health` with a KV-only token, not behind the `cloudflare-deploy` approval; resuming stays a person's run of `desktop-rollout.yml`.
  - *Assumption (2026-12-12, engineer mode):* the events don't say which crashes had a launch, so the crashes beyond the launches are taken as crashes with no launch (a lower bound on attempts); panics count once per install so one crash-looping install can't pause alone, while unclean exits stay one per event.
- **Backend baked:** release builds read `PUBLIC_SUPABASE_URL` / `_PUBLISHABLE_KEY` at compile time (the production project, as the Tauri builds do; public values) and never read repo env files. The process environment still wins at run time (`MODUO_SUPABASE_URL` / `PUBLIC_SUPABASE_URL`), so ND-10 can point a test build at a local backend; the Finder never sets those.
- **Identity at cutover:** spec 13 moves the app to `com.moduo.desktop`. This spec keeps the Apple team and `crates/config/src/identity.rs` as the one place the identity lives, and keeps `com.moduo.native` for now (dogfood must not touch the Tauri app's Keychain items or data).
- **CI placement:** the shared `_native-release.yml` copies `pick-runner` and `mac-watchdog` from `_desktop-release.yml` by extracting them to a reusable `_pick-mac-runner.yml` both call (no behaviour change for the Tauri app). The Mac runner's toolchain comes from `apps/desktop/src-tauri/rust-toolchain.toml`, the same pin as `apps/native`'s; the build fails loudly if they differ.

## Execution blocks

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| ND-1 | Release build and local bundle | Release profile, build info, About, plain title, `bun run native:bundle` | AC1, AC2 | — |
| ND-2 | Crash and launch health in the app | PostHog panic capture, launch event, unclean-exit marker with .ips | AC3 | ND-1 |
| ND-3 | Signed manifests and the verifier | TS signer + keygen, Rust `updater` verify crate, shared vectors | AC4 | — |
| ND-4 | Update server: native routes | `/native/…` check and downloads, KV keys, rollout workflow kind `app` | AC5 | ND-3 |
| ND-5 | Staging pipeline | `_native-release.yml` + `native-release.yml`: build, sign, notarize, symbols, publish | AC6 | ND-1, ND-2, ND-3, ND-4 |
| ND-6 | Check, download, verify, stage | The in-app check loop, download, checks, "ready" toast and menu | AC7 | ND-3, ND-4 |
| ND-7 | Apply with rollback | `swap` crate, `--apply-update` supervisor, relaunch, mark bad | AC8 | ND-6 |
| ND-8 | Where the app lives | Translocation / disk image Move, unwritable fallback | AC9 | ND-7 |
| ND-9 | Health gate | `native-health.yml` auto-pause and issue | AC10 | ND-2, ND-5 |
| ND-10 | Update loop end to end | Nightly real-Mac e2e of update and rollback | AC11 | ND-5, ND-7 |
| ND-11 | Production channel | `native-needed` gate in `release.yml`, production keys, runbook | AC12 | ND-5, ND-9 |

## Block briefs

### ND-1 · Release build and local bundle

- **Goal:** `bun run native:bundle [--universal] [--sign <identity>]` builds a release `Moduo Native.app` that opens on a clean Mac, shows its version and build in About, and keeps its symbols in a .dSYM.
- **Acceptance criteria:** AC1 — `bun run native:bundle` builds a release `Moduo Native.app` (and `--universal` a universal one) with real version keys, the Moduo icon, hardened runtime, and signed with the given identity (ad hoc when none). Its About panel shows the version and build; the window title has no backend suffix. AC2 — `native:bundle` refuses to build a release without the Supabase URL and key to bake in, never bakes values Bun loaded from an env file, and a release binary never reads `.env.local`.
- **Tests:** `scripts/native/bundle.test.ts` (plist; refuses without Supabase values) · `scripts/native/bundle.mac.test.ts` (hardened runtime, macOS only) · `crates/config/tests/backend.rs` · `crates/app/tests/window_title.rs` · `crates/app/tests/build_info.rs`.
- **Start here:** `apps/native/Cargo.toml` (add `[profile.release]`: thin LTO, `codegen-units = 1`, `debug = "line-tables-only"`, `split-debuginfo = "packed"`, `strip = "none"`, `panic = "unwind"`) · `crates/supabase/build.rs:1-10` (today's `MODUO_BUILD_VERSION` from `VERSION`; generalize to a build-info module with version, build = commit time, sha7, channel) · `crates/config/src/backend.rs:162-190` (baked values, `from_process`) · `crates/app/src/window.rs:41-46` (title adds the backend label: release builds must not) · `crates/app/src/lib.rs:146-154` (builder: add `.menu_item(MenuItem::about(...))` with `rune::AboutPanel`, Rune `native_menu/about_panel.rs`, `native_menu/mod.rs:246`) · Rune `scripts/mac_app_install.py:125-143` for the plist keys · icons `apps/desktop/src-tauri/icons/icon.icns` + `Assets.car`, `apps/desktop/src-tauri/Info.plist:13-14`.
- **Decisions that apply:** 2026-12-09 CalVer (`docs/decisions/desktop-release.md:5`) · 2026-12-07 Rune (`docs/decisions/toolchain.md:8`) · this spec's "Release profile", "Build number", "Backend baked".
- **Traps:** run cargo from inside `apps/native` (toolchain pin); every `.rs` under 32 KB; scripts' tests run on `bun test`; `unsafe_code` is forbidden (About and menus come through Rune); `LSMinimumSystemVersion` 14.0 like the Tauri app; Info.plist needs `CFBundleVersion` (Rune's script omits it). Record size, cold launch and release build time in `apps/native/PERF.md`.
- **Not in this block:** notarization and CI (ND-5), Check for Updates (ND-6), crash reporting (ND-2).

### ND-2 · Crash and launch health in the app

- **Goal:** a release build reports panics to PostHog Error Tracking, sends one personless `native_launch` per launch that reaches its window, and reports hard crashes on the next launch.
- **Acceptance criteria:** AC3 — A panic in a release build is sent to PostHog Error Tracking as a personless `$exception` with a symbolicated stack trace (after CI uploads that build's symbols). A non-panic crash is reported on the next launch as `native_unclean_exit`. Each launch that reaches its first window sends one `native_launch` event. None of these carries a person id, workspace id or content.
- **Tests:** `crates/health/tests/report.rs` · `a_panic_report_has_no_person_or_content` · `crates/health/tests/unclean.rs` · `a_stale_marker_reports_one_unclean_exit`, `a_clean_quit_leaves_no_marker`.
- **Start here:** new crate `apps/native/crates/health` (GPUI-free, tokio) on the `posthog` crate 1.x with `capture_panics(true)` via `init_global`; a sender trait so tests use a fake · `crates/app/src/lib.rs:84-87` (init right after `logging::init`) · `lib.rs:123-154` (`.on_ready` for `native_launch`, Rune `app/hooks.rs:630`) · `crates/app/src/window.rs:373` (`on_quit`: clear the marker) · `crates/app/src/runtime.rs:95-141` (tokio panics re-raised on the UI thread) · install id file in the data folder (`crates/config/src/identity.rs` `data_dir`).
- **Decisions that apply:** this spec's "Crash reporting is PostHog", "Privacy". PostHog key and host are baked at build time (`PUBLIC_POSTHOG_KEY` / `_HOST`, the web's values); no key → health is off (dev builds).
- **Traps:** the panic path must not block the UI for more than the SDK's bounded 2 s flush; never attach the person, workspace or task text; the marker must tolerate the single-instance second launch (it never runs the app); `.ips` files can be large: send the first 64 KB of the newest one for `moduo-app` from the last 7 days.
- **Not in this block:** symbol upload (ND-5), the auto-pause (ND-9), Rune's in-window panic recovery UI (a product call for later).

### ND-3 · Signed manifests and the verifier

- **Goal:** the TypeScript tool that makes channel keys and signs native manifests, and the Rust crate that verifies them, agreeing byte for byte.
- **Acceptance criteria:** AC4 — An update manifest is signed in full (ed25519). The app accepts it only if a key from its channel's compiled key set verifies it, the channel, target and arch match, the build is newer than the running one and not rolled back here, and the download URL is the server's own path. The TypeScript signer and the Rust verifier agree on shared test vectors.
- **Tests:** `apps/native/crates/updater/tests/verify.rs` (one test per refusal: no key, bad signature, bad manifest, wrong channel, wrong target/arch, offer mismatch, marked bad, not newer, bad URL, size, hash) · `crates/updater/tests/vectors.rs` · `scripts/release/native-manifest.test.ts`.
- **Start here:** `apps/desktop/src-tauri/src/bundle/verify.rs:121-180`, `keys.rs:11-35`, `manifest.rs:14-35` (port, don't share: the Tauri crate retires) · `scripts/release/ota-manifest.ts:121-133` (canonical JSON), `:165-203` (key parsing, sign/verify) · `scripts/release/ota-keygen.ts:36-82` (add `--product native`: `MODUO_NATIVE_KEY_{STAGING,PRODUCTION}.pem`, prints `keys.rs` lines with key ids).
- **Decisions that apply:** 2026-11-30 SF-4 and SF-3 (`docs/decisions/desktop-release.md:26`, `:29`) · this spec's "Manifest", "Keys", "Never downgrade".
- **Traps:** vectors use a throwaway test key committed under `apps/native/crates/updater/tests/fixtures/` (a test key, never a channel key); `keys.rs` ships with no channel keys until Mike runs keygen (verify then says `NoKey` and nothing applies); keep the URL check exact (`/download/native/<ch>/builds/<build>/<file>`).
- **Not in this block:** network, download, apply (ND-6, ND-7).

### ND-4 · Update server: native routes

- **Goal:** the Worker answers native update checks and downloads under `/native/`, with its own rollout, pause and revoked list, and `desktop-rollout.yml` can set them.
- **Acceptance criteria:** AC5 — The update server answers `/native/<channel>/<target>/<arch>?build=&install=` with 204 or an `update` offer; obeys pause, rollout share and a revoked list kept apart from the Tauri app's; serves build files and a `latest` .dmg redirect. `desktop-rollout.yml` sets them with kind `app`.
- **Tests:** `infra/update-server/src/native.test.ts` · "native check: …" (offer; 204 when paused, 0%, outside share, nothing newer, revoked, broken manifest; downloads; `latest/Moduo-Native.dmg` redirect; Tauri routes unchanged).
- **Start here:** `infra/update-server/src/server.ts:548-600` (`handle`: add `routeNative` before the `desktop` branches) · `:192-233` (`checkForUpdate` shape to mirror) · `:162-181` (rollout bucket, salt with the build) · `:142-156` (`parseConfig`) · `:243-268`, `:313-340` (downloads; take a prefix argument rather than copying) · R2: `native/<ch>/latest.json` = `{build}`, `native/<ch>/builds/<build>/{manifest-<arch>.json, manifest-<arch>.sig, Moduo-Native_<arch>.zip, Moduo-Native.dmg}` · offer `{status:"update", build, version, manifest, signature, url}` · `.github/workflows/desktop-rollout.yml:16-42`, `:71-109` (kind `app` → `native:<ch>`, revoke → `native-revoked:<ch>`).
- **Decisions that apply:** 2026-12-07 R2 only (`desktop-release.md:7`) · SF-4 server order (`:26`) · this spec's "One release system".
- **Traps:** fail closed (any error is a 204); a malformed revoked list is a 204, never an offer; deploy goes through `update-server.yml` (Cloudflare write: ask Mike before the first deploy); `workers_dev` must stay on.
- **Not in this block:** publishing files (ND-5), the client (ND-6).

### ND-5 · Staging pipeline

- **Goal:** a push to `mike` or `develop` touching `apps/native` publishes a notarized staging build that the update server offers.
- **Acceptance criteria:** AC6 — A push to `mike` or `develop` that touches `apps/native` builds, signs, notarizes and publishes a staging build: per-arch update zips, a stapled universal .dmg, signed manifests, the symbols uploaded to PostHog; the channel pointer only moves forward; a re-run never republishes a build under a new number.
- **Tests:** the workflow's post-publish checks step (server offers the build; every file answers; `latest` redirect) · `scripts/release/native-publish.test.ts` · "never moves the pointer backwards".
- **Start here:** `.github/workflows/_desktop-release.yml` `version` `:116-181`, `pick-runner` `:187-237`, `mac-watchdog` `:244-280` (extract both to `_pick-mac-runner.yml`), keychain steps `:321-391`, toolchain/cache `:401-421`, verify/stage `:527-573`, notarize submit/wait `:576-617`, `notarize-mac` `:631-677`, R2 publish `:963-1006`, checks `:1008-1039` · `scripts/ci-macos-notarize.sh:121-123` (hardcoded `Moduo_universal.dmg`: take the name as an argument) · `.github/workflows/_publish-bundle.yml:117-131` (key only in the build job), `:179-193` (verify in publish), `:206-228` (pointer only forward) · `scripts/release/version.mjs:170-177` · `bun run native:bundle` from ND-1 · `hog error-tracking upload <dSYM dir>` with `HOG_HOST`, `HOG_PROJECT_ID`, `HOG_PERSONAL_API_KEY`.
- **Decisions that apply:** SF-4 (`desktop-release.md:26`), CalVer (`:5`) · this spec's "Archive and checks", "Universal", "CI placement".
- **Traps:** `pick-runner` may use the Mac only for pushes to develop/mike, `v*` tags and the owner's dispatch; the runner's `CARGO_TARGET_DIR` is shared with the Tauri build; codesign probe with a 90 s cap before the real signing; the signing key never reaches the `cloudflare-deploy` job; new secrets need Mike (`MODUO_NATIVE_KEY_STAGING`, `HOG_*`).
- **Not in this block:** production (ND-11), the client (ND-6).

### ND-6 · Check, download, verify, stage

- **Goal:** the running app finds, downloads and fully checks an update, puts it beside itself, and says it's ready.
- **Acceptance criteria:** AC7 — The app checks 8 s after launch and hourly, downloads and verifies an offer, and shows "ready" with Restart; Check for Updates… answers up to date / offline.
- **Tests:** `crates/updater/tests/check.rs` · `checks_at_8s_then_hourly`, `up_to_date_and_offline_answers` · `crates/updater/tests/download.rs` · `a_partial_or_wrong_download_is_deleted`.
- **Start here:** ND-3's `crates/updater` (verify) · `crates/supabase` HTTP client pattern for the fetch (tokio, no UI) · `crates/app/src/lib.rs:123-154` (start after `on_ready`; `.menu_item` Check for Updates… / Restart to Update) · `crates/app/src/live_feed.rs` / `window.rs:377-413` (`poll` drains inboxes; follow it) · toast host `crates/ui/src/primitives/toast.rs` · stage under `<bundle parent>/.Moduo Native.app.update-<build>/` after `ditto -x -k`, `codesign --verify --deep --strict`, team id compare (`codesign -dv` `TeamIdentifier`).
- **Decisions that apply:** SF-5 timing (`desktop-release.md:23`) · this spec's "Manifest", "Archive and checks", "Never downgrade".
- **Traps:** the install id goes in the query (`install=`) for the rollout share; one check at a time; a bad offer is reported once, not every hour; never write inside the running bundle; the gate banner at `crates/app/src/gate.rs:203-210` says "no native updater yet": update its comment.
- **Not in this block:** the swap and relaunch (ND-7), Move to Applications (ND-8).

### ND-7 · Apply with rollback

- **Goal:** Restart (or the next launch) installs the staged update with an atomic swap, and puts the old one back if the new one doesn't get ready in 15 s.
- **Acceptance criteria:** AC8 — Restart (or the next launch) swaps the app atomically and opens the new one; if it doesn't report ready within 15 s, the old one is restored and reopened, and that build is marked bad on this Mac.
- **Tests:** `crates/updater/tests/apply.rs` · `swaps_and_keeps_the_old_until_ready`, `rolls_back_when_never_ready`, `marks_a_rolled_back_build_bad` (fake bundles: shell-script apps that write or skip the receipt) · `crates/app/tests/instance.rs` · `a_relaunch_waits_for_the_old_process`.
- **Start here:** Rune `scripts/mac-app.md` (the shared install protocol), `scripts/mac_app_bundle.py:12-24,47-82`, `scripts/mac_app_install.py:63-95` · `crates/rune/src/platform/ready_signal.rs:72-96` (receipt `$RUNE_READY_DIR/<bundle id>.<pid>`, JSON with pid and bundle_id) · `crates/rune/src/quit/relaunch.rs:52-60` (`RUNE_RELAUNCH_AFTER`) · `apps/native/crates/app/src/instance.rs:35-69` (lock taken before `run`: wait for the old pid when relaunched) · new crate `crates/swap` (`renamex_np`, `flock`; the only crate allowed `unsafe`) + a `tests/boundaries.rs` rule.
- **Decisions that apply:** this spec's "Apply protocol", "Unsafe code"; SF-3 probation idea (`desktop-release.md:29`).
- **Traps:** never force-quit; prefs flush on quit (`window.rs:373`); the supervisor runs from the old bundle's copy in the staging folder, in its own Launch Services instance (`open -n -g -j`, not a child process: ND-10 found loginwindow kills those with the app); keep the retained old bundle until ready or restored; clean leftovers only at launch and only our own `.update-*` folders.
- **Not in this block:** location checks (ND-8), e2e on CI (ND-10).

### ND-8 · Where the app lives

- **Goal:** a copy running from the disk image or translocated offers Move to Applications; an install the person can't write falls back to the download line.
- **Acceptance criteria:** AC9 — Running translocated or from the disk image offers Move to Applications; an install folder the person can't write falls back to the download line; neither path errors.
- **Tests:** `crates/updater/tests/location.rs` · `translocated_and_dmg_paths_are_not_updatable`, `an_unwritable_folder_falls_back`.
- **Start here:** bundle path from `std::env::current_exe()` (walk up to `.app`); translocated paths contain `/AppTranslocation/`, disk images live under `/Volumes/` · dialogs `crates/ui` `Dialog` · gate banner `crates/app/src/gate.rs:203-210` for the download line · copy with `ditto`, open with `open -n`, then quit (`AppHandle::quit`).
- **Decisions that apply:** this spec's product behaviour ("Other states").
- **Traps:** /Applications may need admin: fall back to `~/Applications`; don't ask again after "Not now" for 7 days; copy is provisional (Maciej).
- **Not in this block:** anything else.

### ND-9 · Health gate

- **Goal:** a bad staging or production build pauses its own rollout.
- **Acceptance criteria:** AC10 — A scheduled job pauses a channel's native rollout on its own when the newest build's crash-free rate drops under the threshold, counting starts that crash before the first window, and opens a GitHub issue saying it paused or why the pause failed.
- **Tests:** `scripts/release/native-health.test.ts` · "pauses under the threshold with enough launches" (+ "never pauses under 20 attempts", "a paused channel isn't paused twice", "a build that crashes before its window pauses after 20 attempts", "a healthy build's rate is unchanged").
- **Start here:** `.github/workflows/desktop-rollout.yml:89-93` (KV write) · PostHog HogQL via the API (personal key secret) on `native_launch`, `$exception` (`$lib = posthog-rs`) and `native_unclean_exit` by `build` · new `native-health.yml` (cron `*/30`; the pause job in env `native-health` with a KV-only token, KV REST API).
- **Decisions that apply:** this spec's "Health gate".
- **Traps:** the job may only pause, never resume. *2026-12-12, Mike's call:* the pause runs unattended in the `native-health` environment (develop only, no reviewers) with `NATIVE_HEALTH_KV_TOKEN`, a Workers KV Storage: Edit only token, so it writes through the KV REST API, never wrangler.
- **Not in this block:** Slack or e-mail alerts.

### ND-10 · Update loop end to end

- **Goal:** CI proves, every night, that a real installed build updates and that a never-ready build rolls back.
- **Acceptance criteria:** AC11 — A nightly CI job proves the whole update loop on a real Mac: install N, update to N+1 from a local update server, then a build that never gets ready rolls back to N+1.
- **Tests:** `.github/workflows/native-update-e2e.yml`.
- **Start here:** `bun run native:bundle` with test build numbers and a test key (ND-3 fixtures) · the Worker run locally with `wrangler dev` and a local R2 (`infra/update-server`) · an env var `MODUO_UPDATE_SERVER` the updater reads in test builds only · a never-ready build: a test feature that skips `on_ready`.
- **Decisions that apply:** this spec's "Apply protocol".
- **Traps:** GitHub's `macos-latest` only (never the self-hosted Mac on a schedule); ad hoc signing is fine for this job (team id check off in test builds only, behind the test feature).
- **Not in this block:** notarization in e2e.

### ND-11 · Production channel

- **Goal:** a `v*` release ships the native app to the production channel when it changed, with its own keys, and the runbook says how to pause, revoke and roll forward.
- **Acceptance criteria:** AC12 — A `v*` release builds and publishes the production native app when `apps/native` changed since the production native build (or it's a week old), with production's own keys; `docs/release.md` has the native runbook.
- **Tests:** `scripts/release/native-needed.test.ts` · "builds when apps/native changed or weekly".
- **Start here:** `scripts/release/desktop-needed.ts:21-40,71-109` (pattern; read the live build from `/native/production/`) · `.github/workflows/release.yml:87-91`, `:223-250` (add a `native` job after `desktop`) · `docs/release.md` §5 (add §5b Native).
- **Decisions that apply:** SF-6 (`desktop-release.md:20`) · CalVer (`:5`) · this spec's "Keys".
- **Traps:** production keys go in a tag-only use (`desktop-signing` trusts `v*`, `develop`, `mike`: keep the production key out of branch builds by reading it only when the channel is production); the version job's `assert-newer` must read `/native/production`.
- **Not in this block:** pointing anyone at it (cutover, spec 13).

## Out of scope

- Cutover: moving the app to `com.moduo.desktop`, migrating the Tauri app's sign-in and data, retiring `apps/desktop` (spec 13).
- Windows and Linux builds.
- Delta updates (binary diffs); revisit when update size matters.
- A website download page for native; the founders use the direct link.
- Rune's in-window panic recovery UI.
- Release notes in the update toast.

---

## Definition-of-Ready gate

- [x] **Scope, Product behavior, Edge cases, Acceptance criteria** are all filled and unambiguous.
- [x] **Every acceptance criterion has at least one test** in *Tests that prove them*, with its plain-English note.
- [x] **Open questions is empty** — technical unknowns are recorded under *Assumptions & technical decisions*; the remaining calls are Mike's and listed in the hand-off, none blocks ND-1 to ND-4.
- [x] **Data model is named:** no Supabase change. State lives in R2 (`native/<ch>/…`), KV (`native:<ch>`, `native-revoked:<ch>`) and the app's data folder (install id, bad builds, marker).
- [x] Not a module feature: no spine wiring.
- [x] **Execution blocks** are decomposed, sequenced, and each is context-sized and self-contained.
- [x] **Every block has a brief** of at most 3 KB that stands alone.
- [x] **Design constraints acknowledged:** the two new surfaces (toast, Move dialog) use existing `moduo-ui` primitives and tokens; copy is provisional for Maciej.
- [x] **Manual-test surfaces identified:** the About panel, Check for Updates…, the ready toast and Restart, the Move dialog, the .dmg on a clean Mac.

## Open questions

- [ ] (none)
