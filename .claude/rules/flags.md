---
paths: ["apps/app/src/**"]
incident: "Unfinished work waited on the personal branch because nothing could ship hidden (specs/ship-fast.md, 2026-11-30)"
expires: 2027-03-31
---

# Feature flags (ship unfinished work hidden)

How-to and background: [docs/posthog.md](../../docs/posthog.md) §Feature flags.

- **Add:** a key in `FLAG_KEYS` (`apps/app/src/lib/flags.ts`) with `owner` and `removeBy`, then gate it: `flag:` on the module's nav item (`app-chrome-constants.ts`: its tab, ⌘N, capture type, ⌘K entries, chat `/` command and route go together; new code that lists modules asks `moduleHiddenByFlag`), `<FlagGate flag>` around a component, or `useFlag()`; filter with `useFlags().on` (a new function per change, so compiled memos redraw). A key used nowhere fails CI (`scripts/ci/flags.test.ts`).
- **Create it in PostHog** (EU project) through the PostHog MCP. That is a write: ask the person first. A key PostHog doesn't know is off.
- Target only what the evaluator supports: user `id`, `platform`, `environment`, `workspace_id`, `build` with exact, is_not, icontains or is_set, plus a rollout %. Cohorts, multivariate and anything else evaluate off.
- A flag hides UI; it never guards data (RLS does) and never adds a route on its own (AGENTS.md rule 7).
- Test locally with `?flag=<key>`, `?flag=-<key>`, `?flag=reset` (dev and staging only; reload after adding it).
- **Remove** once shipped: the gate, the key, then the flag in PostHog.
