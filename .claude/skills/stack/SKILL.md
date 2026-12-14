---
name: stack
description: Use when a task touches an outside service — Stripe (billing), Resend (email delivery), PostHog (analytics), Cloudflare (hosting, DNS, R2), GitHub, Supabase or the Moduo connector — to know what we use it for, where its code lives and which MCP server or CLI to reach it with.
---

# The stack: what each service is for and how an agent reaches it

Every server below is in the project's `.mcp.json`, the vendor's own remote server, signing in
with OAuth once per Claude profile (`/mcp` → the server → sign in). No keys in the repo.
`guard-mcp-writes.sh` asks before any write through Stripe, Resend, PostHog or Cloudflare;
`guard-prod-db.sh` before any Supabase write. A tool the guard can't read as a read asks too.

| Service | What we use it for | Code | Reach it with |
| --- | --- | --- | --- |
| **Moduo** (`moduo`) | Our own product. Block tasks, the queue, hand-offs, routines' notes | `supabase/functions/moduo-mcp/`, `infra/mcp-proxy/` | the `moduo` server; the `moduo-agent` skill |
| **Supabase** (`supabase`) | Database, auth, Edge Functions, storage, realtime. Prod project `wtoonrvuqumihpkbvwvs` | `supabase/` | the `supabase` server for logs, advisors, read SQL; migrations through the repo (rule 11) |
| **Cloudflare** (`cloudflare`) | Hosting: Workers `moduo-app-*` (app.moduo.app), `moduo-landing-*` (moduo.app), `moduo-mcp-proxy` (mcp.moduo.app), `moduo-update-server` (updates.moduo.app, R2 `moduo-releases`), `moduo-turbo-cache`. The moduo.app DNS zone | `apps/*/wrangler.jsonc`, `infra/`, `.github/workflows/` | the `cloudflare` server (`search` finds the API call, `execute` runs it; `docs`) to inspect zones, DNS, Workers, R2, analytics. Deploys go only through CI (a release tag the person cuts), never from a session |
| **Stripe** (`stripe`) | Billing: trials, Checkout, Customer Portal, founder coupons; the Stripe Sync Engine mirrors into `stripe.*` | `supabase/functions/{create-checkout-session,create-portal-session,start-trial,extend-trial,issue-founder-coupon}`, `_shared/billing.ts`, `apps/app/src/features/billing/`, `scripts/stripe-bootstrap.ts`, [billing_entitlements.md](../../../docs/billing_entitlements.md) | the `stripe` server: API reads, docs search. Develop against a **sandbox**; touch live only to read, and only when asked |
| **Resend** (`resend`) | Transactional email (invites, booking, notifications) sent by `email-worker` from the outbox; auth emails via `auth-email-hook`; delivery events into `resend-webhook`. Domain DNS sits in Cloudflare (DNS-only records) | `supabase/functions/_shared/email/`, `email-worker`, `resend-webhook`, [email-runbook.md](../../../docs/email-runbook.md) | the `resend` server: email logs and status, domains, webhooks, templates. Never send to real people from a session |
| **PostHog** (`posthog`) | Product and web analytics, EU cloud. One project for landing and app, split by `surface` (`landing` / `app`), `platform` and `environment`. App capture is opt-in per person | `apps/app/src/lib/analytics.ts`, `apps/landing/*.html`, `supabase/functions/analytics-forget`, [posthog.md](../../../docs/posthog.md) | the `posthog` server: HogQL queries, insights, flags, persons. Never capture or identify from a session |
| **GitHub** | Repo `GrochowskiMichal/Moduo` (code, PRs, Actions, rulesets) (release notes are its `vX.Y.Z` releases since 2026-12-07); `moduo-releases` is archived, kept only for old installs' frozen update manifests | `.github/` | the `gh` CLI only. There is no GitHub MCP server (its OAuth rejects Claude Code's sign-in) and `gh` covers everything |
| **Google Analytics** | Not used: no tag ships anywhere. PostHog covers web analytics | — | — |

## When to reach for which

- **"Why did X fail in prod?"** Supabase logs (`supabase` → `query_logs`, `get_advisors`), then the Cloudflare Worker (`cloudflare` → Workers observability), then Resend logs for an email, Stripe events for a payment.
- **Billing bug.** Stripe object state (`stripe` reads) against our mirror (`stripe.*` via `supabase` read SQL).
- **Email didn't arrive.** `resend` → the email's events, then the `email_outbox` row, then the domain's DNS in Cloudflare.
- **"How many people …?"** `posthog` HogQL; filter `surface` and `environment = 'production'`.
- **DNS, domains, caching, Workers config.** `cloudflare` reads; any change goes into `wrangler.jsonc` or `infra/` and ships through CI. `.claude/rules/cloudflare.md` has the traps.
- **PRs, CI runs, releases.** `gh`.

## Rules that hold

- A write through any of these asks the human (the guards). State the account and whether it is live or sandbox before asking.
- Never paste a key, token or webhook secret into a tool call, a file or chat; secrets live in Supabase function secrets, Cloudflare and GitHub secrets.
- Customer data seen through a connector (emails, persons, Stripe customers) stays out of git, specs and Moduo notes (rule 2).
- A connector that isn't signed in is skipped and said so in the report; never fall back to a key of your own.
