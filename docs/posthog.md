# PostHog: one project, every surface

How Moduo's analytics is laid out in PostHog, and what to set when a new surface (desktop, mobile)
starts sending. Privacy rules and consent are decided in
[decisions/permissions.md](./decisions/permissions.md) (2026-10-07 opt-in, PRIV-3 erasure); this
page doesn't change them.

## Projects

**One production project for everything a customer touches**, on the EU cloud
(`eu.posthog.com`): the landing (moduo.app), the web app (app.moduo.app), the desktop app
(macOS, Windows, Linux) and, later, iOS and Android. PostHog recommends this for a marketing
site plus apps of one product, because a person is then one person across platforms: the same
funnel, retention and flag rollout covers web and desktop, and a flag can target `platform`.
Separate projects can't share persons, cohorts, flags or dashboards.

**Not a project per platform, and not a project per environment for now.** Development builds
send nothing (no key), and staging and preview builds should stay without a key too. If we
want to test events on staging later, that is the only reason for a second project
("Moduo · staging", its own key). Check the plan's project limit first: the 2026-10-07 decision
counted one project on the free plan.

## Telling surfaces apart

Every app event carries these properties (the app stamps them in `before_send`; the landing registers `surface` and `environment`, and should add `platform: "web"`):

| Property | Values | Set by |
| --- | --- | --- |
| `surface` | `landing`, `app` | landing `index.html`, `apps/app/src/lib/analytics.ts` |
| `platform` | `web`, `desktop` today; `ios`, `android` when mobile ships | `analytics.ts` (`IS_DESKTOP`) |
| `environment` | `production`, `staging`, `preview`, `development` (desktop: its channel) | `analytics.ts` |
| `app_version` | the build's version | `analytics.ts` |

The OS comes from PostHog itself (`$os`: Mac OS X, Windows, Linux, iOS, Android), so there is no
`os` property of our own. Every insight starts from `environment = production`; break down by
`platform` or `$os` to compare.

**Identity:** the Supabase user id is the distinct id on every platform (`identify(userId)`), never
the email. That id is what joins one person's web, desktop and mobile use.

## Per surface

- **Landing:** live. Autocapture and replay are the landing's (consent banner, `moduo:consent`).
- **Web app:** wired, off in production until the app Worker gets `POSTHOG_KEY` (the landing's
  public `phc_` key) and `POSTHOG_HOST=https://eu.i.posthog.com` (`apps/app/edge/config.ts`,
  `apps/app/wrangler.jsonc` production vars). Opt-in per person; explicit `track()` events only.
  Turn it on together with PRIV-3's Supabase secrets (`POSTHOG_PERSONAL_API_KEY` with
  `person:write`, `POSTHOG_PROJECT_ID`), so switching off or deleting the account erases the
  person's data.
- **Desktop (Tauri):** the same web code in a webview: `platform: "desktop"`, `environment` = its
  update channel. Nothing PostHog-specific per OS. Check that the desktop build reads the same
  public config before switching the key on.
- **Native desktop (`apps/native`, GPUI, Rust):** no posthog-js there. When it ships, send the
  same events through PostHog's capture API (the `posthog-rs` crate or a plain HTTPS POST to
  `https://eu.i.posthog.com/i/v0/e/`) with the same four super properties and the same consent
  rule.
- **iOS and Android (later):** PostHog's native SDKs (`posthog-ios`, `posthog-android`) or the one
  for whatever framework mobile is built in, pointed at `https://eu.i.posthog.com` with the same
  project key; register `surface: "app"` and `platform: "ios" | "android"`, identify with the
  user id, and ask for consent the same way before capturing.

## Project settings to set once (PostHog → Project settings)

- **Discard client IP data: on.** The privacy policy relies on it.
- **Timezone:** Europe/Warsaw, so daily numbers match ours.
- **Filter out internal and test users:** on, with a filter on `environment != production`, plus a
  cohort of the founders' own user ids.
- **Person profiles:** identified only (the app already inits with `person_profiles: "identified_only"`).
- **Authorized URLs** (toolbar and heatmaps): `https://moduo.app`, `https://app.moduo.app`.
- **Session replay:** landing only. The app never turns it on (client-side off, no remote config).
- **Event names:** `<area>_<object>_<verb past tense>` in snake case, as the app already does
  (`billing_portal_opened`, `onboarding_step_completed`). Add new ones to the list in
  `analytics.ts`.

## Open

- **Landing → sign-up attribution.** The landing and the app keep separate PostHog storage on
  purpose, and the app drops query values, so a landing visit and the account it became aren't
  joined. Joining them (handing the landing's anonymous id to the app at sign-up) is a privacy
  and product call for the designer, and the privacy policy would change with it.
