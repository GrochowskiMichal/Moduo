# Spec: Calendar versioning (CalVer)

> Status: **Ready** · Owner: mike · Related: `docs/release.md`, `docs/decisions/desktop-release.md`, `docs/decisions/workflow.md`

## Scope

Moduo stops using SemVer (`1.9.3`) and switches to calendar versions, the scheme Macro ships. One release cut on 9 Dec 2026 is:

| Form | Value | Used by |
| --- | --- | --- |
| Release tag | `v2026.12.9.0` | git, `/release`, `release.yml`, guards, GitHub release |
| App version | `2026.1209.0` (YEAR.MMDD.REVISION, valid SemVer) | `VERSION`, Tauri, updater, update server, web build, releases.json, changelog, PostHog `app_version` |
| Build number | `202612090000` (YYYYMMDD + 4-digit revision) | macOS `CFBundleVersion`, Settings → About on desktop |

REVISION counts releases cut that day, from 0. January drops the leading zero (`v2027.1.5.0` → `2027.105.0`); order still holds. Each part ≤ 9999. Every occurrence changes: release scripts, CI, guards, the `/release` skill, in-app About, changelog pages, GitHub releases, AGENTS.md and the docs. Why now: the minor/patch choice carried no meaning for an app without semver consumers, and a date tells everyone when a build shipped.

## Product behavior & UX

- `/release` proposes `current → next` where next is today's date (Europe/Warsaw) and the next free revision for that day. No more "minor or patch".
- A handed-off release keeps the date it was prepared, even if it ships later.
- Settings → About, desktop: **Version** `2026.1209.0` (the shell), **Build** `202612090000`; a **UI** line (`<ui version> · build <sha7>`) appears only when an OTA bundle runs a different UI version than the shell. Web: **Version** `2026.1209.0 · build a1b2c3d`.
- Update banner: "Update available — 2026.1209.0 → 2026.1210.0".
- GitHub release on tag `v2026.12.9.0` titled **Moduo 2026.1209.0**.
- Changelog (moduo.app/changelog, both landing builds, What's new, `CHANGELOG.md`): new entries "Moduo 2026.1209.0 · 9 Dec 2026"; 1.x entries untouched.
- Download page shows no version (the installer can trail the latest release).
- Staging desktop stays `<VERSION>-rc.<run>`, staging/preview web `<VERSION>-rc`.

## Edge cases

- Two releases the same day → `.0`, `.1`.
- First release of a month/year → `2027.101.0` > `2026.1231.3`.
- Installed 1.x apps (desktop updater, min_build, What's new last-seen) see `2026.x` as newer.
- Old `v1.x.y` tags still exist: desktop-needed, routines, moduo-sync and `describe` must still find them as the previous release.
- A `vX.Y.Z` (three-part) tag pushed after the switch is refused by `check-tag.sh`.
- Release prepared 23:50 Warsaw = the Warsaw date, not UTC.
- PostHog flags targeting `1.x` version ranges stop matching — audit them.

## Acceptance criteria

- **AC1** — `changes.ts prepare` sets `VERSION` to `YYYY.MMDD.N` from the Warsaw date and the releases already cut that day; `status` prints it.
- **AC2** — Tag ↔ version ↔ build number convert both ways in one module (JS) used by scripts; bash callers use its CLI.
- **AC3** — `check-tag.sh` accepts `vYYYY.M.D.N` whose converted version equals `VERSION` and has a releases.json entry; refuses three-part tags and mismatches.
- **AC4** — `guard-release.sh` lets a `vYYYY.M.D.N` tag push or `-f tag=` run through only with the marker for its version, and blocks as today otherwise.
- **AC5** — The desktop build stamps the app version and the macOS build number; the Windows build stays NSIS; local `tauri build` no longer makes an MSI.
- **AC6** — desktop-needed, routines' latest release and moduo-sync find the previous release across old 1.x and new tags.
- **AC7** — The GitHub release is titled "Moduo <app version>" on the CalVer tag.
- **AC8** — About, the update banner, What's new and both changelog pages show the new version form; old entries unchanged; version order correct across the switch.
- **AC9** — AGENTS.md rule 8, the `/release` skill and every doc describe the new scheme; one decision supersedes the 1.x SemVer ones; `lint:rules` and `docs:index` pass.

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `scripts/release/version.test.ts` · "calver conversions" | AC2 | 9 Dec, 5 Jan and revision 12 convert tag→version→build and back |
| `scripts/release/version.test.ts` · "calver order across the switch" | AC2, AC8 | 1.9.3 < 2026.1209.0 < 2026.1209.1 < 2027.105.0 |
| `scripts/release/changes.test.ts` · "next version from date" | AC1 | first of the day is .0, second .1; Warsaw date at 23:30 UTC |
| `scripts/release/check-tag.test.ts` · "calver tag" | AC3 | good tag passes; v1.2.3 and wrong VERSION are refused |
| `.claude/hooks` guard-release test · "calver tag marker" | AC4 | tag push blocked without marker, allowed with marker named by version |
| `scripts/release/desktop-needed.test.ts` · "live calver" | AC6 | live 2026.1209.0 maps to tag v2026.12.9.0; live 1.9.3 to v1.9.3 |
| `scripts/agent/routines.test.ts` · "latest release calver" | AC6 | picks v2026.12.9.0 over v1.9.3 |
| `apps/app/src/features/settings/about.test.ts` · "version lines" | AC8 | desktop Version+Build, UI line only when different; web one line |
| `apps/app/src/lib/versions` test · "calver order" | AC8 | app compare handles the switch and January |
| `apps/landing/changelog.test.ts` · "calver entry" | AC8 | heading, anchor, order with mixed 1.x and CalVer |
| `scripts/release/check-notes.test.ts` · "calver releases.json" | AC1 | YYYY.MMDD.N accepted |

## Assumptions & technical decisions

- **`VERSION` holds the app version (`2026.1209.0`), not the tag.** Every consumer (web build, Tauri, update server, releases.json) needs SemVer; the tag is derived. Rejected: storing the tag form (every consumer would convert).
- **Conversion lives in `scripts/release/version.mjs`** (`tagFor`, `versionFor`, `buildNumber`, `nextVersion`), with CLI verbs for bash. Rejected: a bash copy in each script.
- **Revision = max revision among releases.json entries for that date + 1**, else 0, also checking existing tags.
- **Date in Europe/Warsaw** (the founders' day), via `Intl.DateTimeFormat` with `timeZone`.
- **Comparators unchanged**: update-server, versions.ts, version.mjs, landing compare all treat 3-part SemVer numerically; CalVer is valid SemVer. Only regexes that encode tag shape change.
- **Build number derived, not stored**: `buildNumber(version)` — About computes it from the shell version; CI passes it to `bundle.macOS.bundleVersion` (verify the Tauri CLI version supports the key; else set `CFBundleVersion` in Info.plist before signing).
- **Windows**: CI already `--bundles nsis`; pin `tauri.conf.json` `bundle.targets` to `["app","dmg","nsis"]` so a local build can't produce an MSI (major 2026 > 255).
- **Staging** keeps `<VERSION>-rc.<run>` (still monotonic per channel).
- **History stays**: CHANGELOG/releases.json 1.x entries, old tags, old decisions (marked superseded).

## Execution blocks

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| 1 | VER-1 · Version core | version.mjs CalVer helpers + CLI, changes.ts next version (Warsaw date), check-notes format | AC1, AC2 | — |
| 2 | VER-2 · Release pipeline | check-tag, guard-release, release.yml title, prod re-run inputs, desktop build stamping, tauri targets, desktop-needed, routines, moduo-sync, /release skill | AC3, AC4, AC5, AC6, AC7 | VER-1 |
| 3 | VER-3 · App and site | About Version/Build/UI lines, update banner, changelog pages and What's new checks, PostHog flag audit | AC8 | VER-1 |
| 4 | VER-4 · Docs and rules | AGENTS.md rule 8, rules.md, CONTRIBUTING, release.md, release-notes.md, ci-release.md, stack + tooling, .changes/README, superseding decision | AC9 | VER-2, VER-3 |

## Block briefs

### VER-1 · Version core

- **Goal:** one module converts tag ↔ app version ↔ build number, and `changes.ts` proposes the next CalVer version from the Warsaw date.
- **Acceptance criteria:** AC1 — `prepare` sets `VERSION` to `YYYY.MMDD.N` from the Warsaw date and the releases already cut that day; `status` prints it. AC2 — tag ↔ version ↔ build number convert both ways in one JS module; bash uses its CLI.
- **Format:** tag `v2026.12.9.0` → version `2026.1209.0` (MMDD = month*100+day, no leading zero: `2027.105.0`) → build `202612090000` (YYYYMMDD + revision padded to 4). Parts ≤ 9999. Legacy `1.9.3` ↔ `v1.9.3` still convert (major < 2000 = legacy).
- **Tests:** version.test.ts "calver conversions", "calver order across the switch"; changes.test.ts "next version from date"; check-notes.test.ts "calver releases.json".
- **Start here:** `scripts/release/version.mjs:1` (add `tagFor`, `versionFor`, `buildNumber`, `nextCalVer(date, releases)`, CLI `tag <version>`, `version <tag>`, `build <version>`); `scripts/release/changes.ts:51` (SEMVER), `:61` nextVersion (replace minor/patch), `:239` today() → Warsaw; `--version` override stays; `scripts/release/check-notes.ts:409` format check.
- **Decisions that apply:** 2026-10-17 one version from VERSION (`docs/decisions/desktop-release.md:76`); 2026-10-19 Release v2 (`docs/decisions/workflow.md:250`) — both superseded by VER-4's entry.
- **Traps:** `compareVersions` in version.mjs must keep `-rc.N` ordering; `--reliability` path still works; don't touch released VERSION (stays 1.9.3 until the next `/release`).
- **Not in this block:** check-tag, guards, workflows (VER-2); UI (VER-3); docs (VER-4).

### VER-2 · Release pipeline

- **Goal:** a `vYYYY.M.D.N` tag ships end to end; old 1.x tags still count as previous releases.
- **Acceptance criteria:** AC3 check-tag accepts `vYYYY.M.D.N` whose converted version equals VERSION with a releases.json entry, refuses three-part tags and mismatches. AC4 guard-release allows the tag push or `-f tag=` run only with the marker for its version. AC5 desktop build stamps version + macOS build number, Windows NSIS, local build no MSI. AC6 desktop-needed, routines, moduo-sync find the previous release across 1.x and CalVer tags. AC7 GitHub release titled "Moduo <app version>".
- **Tests:** check-tag.test.ts "calver tag"; guard-release test "calver tag marker"; desktop-needed.test.ts "live calver"; routines.test.ts "latest release calver".
- **Start here:** `scripts/release/check-tag.sh:38-44` (`version="${tag#v}"` → `node scripts/release/version.mjs version "$tag"`; regex); `.claude/hooks/guard-release.sh:89,102-104` (marker keyed by converted version); `.github/workflows/release.yml:3,24,303,306` (title uses VERSION output = app version); `desktop-release-prod.yml:14`, `deploy-prod.yml:17` input text; `_desktop-release.yml:59-62,439-446,730-737` (add `bundle.macOS.bundleVersion` from `version.mjs build`; staging rc gets none); `apps/desktop/src-tauri/tauri.conf.json` targets; `scripts/release/desktop-needed.ts:65-154` (`v${live}` → tagFor); `scripts/agent/routines.ts:322` regex; `scripts/agent/moduo-sync.ts:8-10`; `.claude/skills/release/SKILL.md` (every vX.Y.Z, tag command `git tag -a v<tag> -m "Moduo <version>"`, branch `release/v<tag>`, marker name = version, step 6 version wording); `release.yml:107` describe `--match 'v[0-9]*'` already fine.
- **Decisions that apply:** 2026-12-07 releases in Moduo repo (`docs/decisions/desktop-release.md:5`); 2026-11-30 SF-6 (`:16`).
- **Traps:** `.claude/rules/ci-release.md` path rules; apps/desktop may be touched by the native-rune session — merge carefully; `guard-release` tests live with hooks tests; Supabase environment `v*` tag policy still matches.
- **Not in this block:** UI (VER-3), docs prose (VER-4, except SKILL.md here).

### VER-3 · App and site

- **Goal:** users see the new version form everywhere in the app and on moduo.app.
- **Acceptance criteria:** AC8 — About, update banner, What's new and both changelog pages show the new form; 1.x entries unchanged; order correct across the switch.
- **About:** desktop → **Version** (shell, `getVersion()`), **Build** (`buildNumber(shell)`, nothing for `-rc`), **UI** `<ui> · build <sha7>` only when UI ≠ shell. Web → **Version** `<v> · build <sha7>`.
- **Tests:** about.test.ts "version lines"; versions test "calver order"; changelog.test.ts "calver entry".
- **Start here:** `apps/app/src/features/settings/about.ts:118,129`; `sections/about-section.tsx:24-95`; port `buildNumber` as a tiny pure fn in `apps/app/src/lib/versions.ts`; `features/updater/update-banner.tsx:35-41`; `apps/landing/changelog.mjs:25,65,85`; `apps/landing_awwwards/src/pages/changelog.astro:54-124` (date formatting "9 Dec 2026"); `features/whats-new/releases.ts`.
- **PostHog:** list flags whose conditions use `build`/`app_version` (posthog MCP); report any 1.x ranges under ❓ Needs you, don't edit.
- **Decisions that apply:** 2026-11-30 SF-5 About App/UI lines (`docs/decisions/desktop-release.md:19`) — this block replaces App with Version and adds Build.
- **Traps:** tokens-only UI; About labels are fixed chrome (small-caps check); no new routes.
- **Not in this block:** release scripts (VER-1/2), docs (VER-4).

### VER-4 · Docs and rules

- **Goal:** every doc and agent rule describes CalVer; one decision supersedes the 1.x ones.
- **Acceptance criteria:** AC9 — AGENTS.md rule 8, the docs and skills describe the scheme; one decision supersedes 2026-10-17 and the SemVer half of 2026-10-19; `lint:rules` and `docs:index` pass.
- **Start here:** `git grep -n -E 'vX\.Y\.Z|X\.Y\.Z|SemVer|semver|minor|patch'` over AGENTS.md, `docs/agents/rules.md:12`, `CONTRIBUTING.md:10,15,57,77,121,185`, `docs/release.md`, `docs/release-notes.md:69`, `.claude/rules/ci-release.md:25-28`, `.claude/skills/stack/SKILL.md:21`, `docs/agents/tooling.md:19`, `.changes/README.md`, `guard-git.sh:9` comment, workflow header comments. Add the decision to `docs/decisions/desktop-release.md` (status current; mark :76 superseded) and note in `workflow.md:250`; `bun run docs:index`.
- **Traps:** AGENTS.md ≤ 6 KB (`lint:rules`); don't rewrite CHANGELOG history or `scripts/harness-ab/overlays` (frozen experiment copies); rule 8 wording change needs Maciej's ack in the PR.
- **Not in this block:** code.

## Out of scope

Rewriting 1.x history; changing staging rc scheme; versioning the MCP or SDK separately; showing a version on the download page.

---

## Definition-of-Ready gate

- [x] Scope, Product behavior, Edge cases, Acceptance criteria filled.
- [x] Every AC has a test.
- [x] Open questions empty.
- [x] Data model: none (no migrations).
- [x] Module feature: n/a.
- [x] Blocks decomposed and sequenced.
- [x] Every block has a brief under 3 KB.
- [x] Design constraints: About uses existing rows and tokens.
- [x] Manual-test surfaces: `changes.ts status`, About on desktop and web, moduo.app/changelog preview, a staging desktop build.

Ready to execute.

## Open questions

- [ ] (none)
