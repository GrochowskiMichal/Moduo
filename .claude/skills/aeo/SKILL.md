---
name: aeo
description: Answer-engine optimization for Moduo — find out whether ChatGPT, Claude, Gemini, Perplexity, Google AI and coding agents recommend Moduo for the questions our buyers actually ask, why or why not, and ship the fixes on moduo.app. Use when asked to audit or improve how AI assistants describe, cite or recommend Moduo, to check the AI-readiness of the landing site (robots, llms.txt, comparison and pricing pages), or to test whether an agent can connect to the Moduo MCP connector from our docs alone. Not for classic SEO keyword work or paid ads.
effort: high
---

# /aeo — get Moduo recommended by AI assistants

Buyers now ask an assistant "what's one app for tasks, notes, email and calendar for a small agency?" instead of
googling. This skill measures what the assistants answer, finds why, fixes what we own and tracks what changed.
It adapts a generic AEO checklist to Moduo: an invite-only, all-in-one workspace (tasks, notes, calendar,
contacts, email, chat) for solo operators and 2–5 person agencies, competing with Notion and ClickUp on breadth
without their weight ([PRODUCT_BRIEF.md](../../../docs/PRODUCT_BRIEF.md) §1–2).

## Rules that always hold

- **Positioning, claims, comparison wording and anything published is the designer's call** (AGENTS.md, Working
  posture). You measure, diagnose and draft; the landing copy ships through a normal PR he can read. Never invent
  features, prices or limits: check them against `apps/landing_awwwards/src/pages/pricing.astro`, the
  [billing decisions](../../../docs/decisions/billing.md) and the code.
- **No new top-level routes** without his explicit ask (rule 7). New buyer-question content goes into existing
  surfaces first: `/compare`, `/for/[slug]`, `/[module]`, `/help`, `/ai`, `/mcp`, `/changelog`.
- **Honest comparisons only.** Say where Notion or ClickUp is the better pick (databases, large teams). AI
  engines quote balanced pages; slanted ones get skipped.
- **Nothing outward without asking:** no emails to article authors, no Reddit/G2/Capterra posts or edits, no
  form submissions. Draft them into the report and let a founder send.
- **Private data stays private.** Prompts and answers go in `docs/local/aeo/` (never committed, rule 9). Don't
  paste customer names, support tickets or sales-call content into external APIs; paraphrase to a generic
  question first.
- **No paid APIs or tools.** Only what the Claude Team subscription gives: Claude Code, its subagents,
  `WebSearch`, `WebFetch` and `claude-in-chrome`. Don't sign up for anything on anyone's behalf.
- Landing UI changes follow `apps/landing_awwwards/DESIGN.md` and the token rules (rule 3).

## Inputs

`/aeo [audit | site | agents | fix <gap-id> | rerun]`. No argument: run `audit` if no baseline exists in
`docs/local/aeo/`, otherwise `rerun`.

## 1. Build the question set (once, then maintain)

Write `docs/local/aeo/questions.yaml`: 60–150 questions, each `{id, text, persona, intent, branded, market}`.

- **Sources, in order:** the user quotes and segments in PRODUCT_BRIEF §1–2 and its research sweep; Moduo
  tasks and notes tagged feedback (read through the `moduo` connector, only your own workspace — rule 10);
  Reddit (r/productivity, r/Notion, r/agency, r/Entrepreneur, r/selfhosted); G2/Capterra reviews of Notion,
  ClickUp, Akiflow, Sunsama, Motion, Superhuman, Linear.
- **Personas:** solo operator / freelancer, small agency or studio (2–5), founder of a small team.
- **Intents:** `category` ("best all-in-one app for…"), `vs` ("Moduo vs Notion", "Notion vs ClickUp for a small
  agency"), `alternative` ("lighter Notion alternative", "ClickUp too heavy"), `problem` ("turn emails into
  tasks linked to clients"), `pricing`, `agent` ("app with an MCP server for tasks and calendar").
- **Language:** mix buyer words ("one app for everything") with jargon ("unified workspace", "PSA tool").
- **Markets:** EN-US, EN-GB, PL at minimum — answers differ by country.
- **Branded questions** ("what is Moduo", "Moduo pricing", "is Moduo safe") are tagged `branded: true` and
  **never count toward the discovery score**: they exist to catch wrong facts.

## 2. Run it — no API keys, only the Claude Team subscription

Everything runs inside Claude Code on the Team plan: no OpenAI, Gemini, Perplexity or Anthropic API keys, no
paid SERP or SEO tools. Raw answers go in `docs/local/aeo/runs/<YYYY-MM-DD>/`, one file per engine.

- **Claude:** fan the questions out to subagents (`Agent`, a few at a time) that answer as a buyer-facing
  assistant would, using `WebSearch`; each returns its answer and every URL it cited. This is the closest
  in-subscription stand-in for claude.ai; check the 10–15 headline questions in claude.ai itself too.
- **ChatGPT, Gemini, Perplexity, Google AI Overviews, Copilot:** their consumer apps, driven through
  `claude-in-chrome` in a clean profile, on their free tiers or logged out. No accounts are created and nothing
  is posted. This is slower, so run the headline set (20–40 questions) per engine, not the full set.
- **Countries:** we have no location infrastructure; note the locale each run came from, and change only the
  app's language setting, not a VPN.
- Each headline question 2–3× per engine where the time allows (answers are stochastic).
- If a run would take more than about an hour of browser time, stop and ask which subset matters most.

## 3. Score

Per answer, extract (you do this in-session with a fixed JSON shape; spot-check 10% by hand):

- **mentioned** · **cited** (a moduo.app URL in sources) · **recommended** (named as a pick) — tracked separately.
- **position** among recommended products, and the full **competitor list** — keep a running roster; new names
  are the "competitors you weren't tracking".
- **Share of voice** = Moduo recommendations ÷ all recommendations, per intent × persona × engine, unbranded only.
- **Empty questions**: nobody gets a confident recommendation — the cheapest wins.
- **Branded accuracy:** flag wrong price, invented features, wrong platforms (web, macOS 14+, Windows x64 only),
  "invite-only" missing or stale, and **confusion with another Moduo** (other companies share the name).
- **Citation domains:** count which domains get cited per intent; list the top 20 URLs AI quotes for our category.

Write `docs/local/aeo/runs/<date>/report.md` with the scores and a diff against the previous run.

## 4. Diagnose (site — `/aeo site`)

Check what we own, on the built site (`bun run --cwd apps/landing_awwwards build` then inspect `dist/`) and live:

- `apps/landing_awwwards/src/pages/robots.txt.ts`: production allows all; confirm GPTBot, ClaudeBot,
  PerplexityBot, Google-Extended and OAI-SearchBot aren't blocked, and that **Cloudflare** bot-fight / AI-crawler
  blocking (the site runs on Cloudflare Workers) isn't overriding it — ask Mike to check the dashboard.
- `llms.txt.ts`: current, lists every buyer-relevant page, states what Moduo is in one line matching the site.
- Key facts render **without JavaScript** (`curl` the page, grep the HTML): pricing, limits, platforms, modules,
  integrations, the MCP connector.
- Sitemap, canonicals, `trailingSlash: "never"`, no dead links, OG data; structured data (Organization,
  SoftwareApplication with offers, FAQPage where there's a real FAQ).
- One consistent company description across the site, `/press`, GitHub, G2/Capterra/Product Hunt listings,
  LinkedIn and X; list each mismatch.
- Analytics: AI referrals (chatgpt.com, perplexity.ai, claude.ai, gemini, copilot) reach the waitlist —
  see `src/lib/consent.ts` / `src/lib/waitlist.ts` for what's tracked; propose UTM-free referrer tracking
  if missing.
- Server logs: if Cloudflare logs are reachable, count AI bot hits per page; otherwise list it as ❓ Needs you.

## 5. Diagnose (off-site)

For each top-cited domain and URL: why does AI trust it (listicle, Reddit thread, YouTube, review site)? Is
Moduo absent, outdated or wrong there? Trace every wrong branded claim to its likely source. Output a list of
outreach targets with a draft message each — **drafts only**.

## 6. Agents (`/aeo agents`) — Moduo as a tool agents use

Moduo ships an MCP connector ([moduo-mcp-connector.md](../../../docs/moduo-mcp-connector.md), `/mcp` page).

- Ask Claude Code, Cursor and ChatGPT "connect my task manager to you over MCP / which all-in-one workspace has an
  MCP server": is Moduo named?
- In a clean scratch dir, give a fresh agent **only** the public `/mcp` and `/ai` pages and the task "connect
  to Moduo and create a task linked to a contact". Record where it gets stuck: auth/API-key steps, endpoint URL,
  op names, stale examples. Never use a real teammate's workspace; use a key on your own test workspace.
- Fix the docs page, rerun; repeat after every connector release.

## 7. Prioritize and fix (`/aeo fix <gap-id>`)

Rank gaps by **buyer value × reachability**: unbranded `category`/`alternative` questions for the agency
persona first, wrong branded facts second (they cost trust), then everything else. For each fix:

- It is a **fast-lane** change (one page, one sentence) or a **block** (`/s1` for a new comparison set,
  benchmarks or research content). Follow the lane; open the PR into `mike` with a Test-this that names the
  question(s) it targets.
- Content that answers a real buyer question in its first 2 sentences, with concrete facts (price, limits,
  platforms, what links to what), dated, and kept current with `/changelog`.
- Copy changes go to the designer for a read before merge.

## 8. Rerun (`/aeo rerun`)

Rerun the same question set (add new questions, never silently drop old ones), diff against the baseline, and
attribute changes to shipped fixes where the dates fit. Suggested cadence: monthly, after each release with
public-facing changes, and when a competitor or a major model ships. `/schedule` can run it as a routine.

## Report

Short: **Status**; **Scores** (share of voice per intent and engine, delta vs last run); **Top 5 gaps** with the
fix each needs; **Wrong facts** found; **Changed · Test this** for any PR; **❓ Needs you** (Cloudflare
access, outreach to send, copy to approve).
