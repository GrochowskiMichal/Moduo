# Sign-in and onboarding: re-plan

Mini-project #3 of the hub "Moduo mini-projects". Read-only planning until Maciej ratifies; nothing in the app changes in this round.

## Status (re-entry point)

- **Round:** round 1 answered 2026-11-29 (answers under each call in §4). Calls 2, 13 and 18 are still open; 8, 9, 11, 12 and 17 brought follow-ups. Round 2 (calls 22 onward) is being drafted.
- **Artifact (round 1):** current screens + direction frames: https://claude.ai/artifact/LU4BudsCeTpVDnfU9TTUtm ("Moduo Sign-in Round 1"; screenshots live only there, not in the repo).
- **Branch:** `t/maciej/auth-onboarding-plan`, cut from `origin/maciej` (e566e71ef), with `origin/maciej` merged in on 2026-11-29 (maciej had caught up with develop by then). The auth code didn't change in that range.
- **Next:** record answers under each call in his words → round 2 (prototype frames of the chosen direction, every state) → spec (`specs/auth-onboarding.md`) → blocks.
- **Seams:** #4 auth-emails-live (code length, expiry words, code-box look, link targets, TX-4 timing), #6 themes (signed-out look), #8 home widgets (first Home), #5 command bar (shortcut teaching), #1 Settings and #7 nav (module defaults). Listed in §6.

## 1. What exists today

Captured 2026-11-29 from the dev build (develop 00bea2e90) on the local stack at 1440×900, dark. The refusal states (uninvited, sign-ups off, too many requests, couldn't send) were captured by stubbing Auth's reply in the browser, because the local stack has no invite-only hook; their wording is the app's real code.

| # | Surface | Route / file | What it is | What looks dated or is wrong |
|---|---|---|---|---|
| S1 | Session check | `auth-page.tsx`, `onboarding-page.tsx`, `join-page.tsx` | A small card "Checking your session…" / "Loading…" | Brand §10 (55) already replaces this with the mark's reveal, not built yet |
| S2 | Sign-in, email step | `/auth`, `components/auth/email-auth-panel.tsx` | Centred card on black, a grey radial glow above, mark, "Log in or create account", "We'll email you a secure code to continue.", one email field, "Continue with email" | Glow blob and card-on-black predate the shell and the landing; "Log in" while the code email says "sign in"; "create account" while sign-in is invite-only |
| S3 | Notices | same | Grey box: link ignored, link expired, app connecting (MCP), account deleted; staging badge | Four ad-hoc boxes; an invitee who confirms by link sees "Links don't sign you in here" on the happy path |
| S4 | Refusals | `otp-send-error.ts` | Red error box: invite-only, sign-ups off (asks to click the invite link first), too many requests, couldn't send | Red box for a normal "not on the list yet" situation; waitlist only as a pointer to moduo.app |
| S5 | Code step | same | "Check your email", back arrow, one wide mono field with a slashed-zero `000000` placeholder, Continue, "Resend in 0:57" | Never names the address the code went to; placeholder reads like a terminal; no paste-and-go |
| S6 | Wrong code | same | Raw Auth text "Token has expired or is invalid" in a red box | Not written for people; doesn't say what to do |
| S7 | Onboarding | `/onboarding`, `onboarding-page.tsx` | One card: "Welcome to Moduo" eyebrow, "Set up your workspace", workspace name prefilled "My workspace", footnote "Your 7-day trial is active…" | Trial is 14 days (`plans.ts`); never asks the person's name (avatar shows email letters); copy lists four modules |
| S8 | Join, signed out | `/join?invite=`, `join-page.tsx` | "You've been invited", "Sign in to accept" → generic `/auth` | Doesn't say who invited or to what |
| S9 | Join, signed in | same | "Join this workspace", Accept invite, Skip for now; error, wrong-address and incomplete-link variants | Still no workspace or inviter name; invitee lands in the app never asked their name |
| S10 | Plans | `/paywall`, `paywall-page.tsx` | "Welcome to Moduo / Choose your plan", four plans | Not in the onboarding path (reached from Settings and banners); stays with Pricing v2 |
| S11 | App connect | `/oauth/consent`, `oauth-consent-page.tsx` | Signed out: the sign-in card with "Sign in to connect your app" | Same card language as S2 |
| S12 | First Home | `/` | Tasks, Today, Quick capture, Clock widgets, mostly empty | Tasks widget says "No open tasks. Enjoy the calm." while Inbox holds 3 starter tasks |
| S13 | Tasks' welcome | `features/tasks/ui/tasks-welcome-dialog.tsx` | Modal: role question "What will you run in Moduo?" (6 + Skip), then the basics, then 3 steps with recorded clips | Someone who stays on Home never meets the role question |
| S14 | Other first visits | Calendar card "Your week is open", Notes starter note, Mail web card "Mail lives on your Mac", Contacts empty state | Per call 34 (Tasks v3), one first-open moment each | Shapes differ module to module |
| S15 | Desktop | same panel in the Tauri webview | Code typed in the app; no browser handoff | 7 vault/PIN/recovery-phrase screens still in the panel; no runtime turns them on (`hasLocalMnemonic: false` on web and desktop) |
| S16 | Emails that lead here | `_shared/email/templates/` | A1 code email ("482913 is your Moduo code", code box, "It works once, for 10 minutes"); B1 waitlist invite → "Open Moduo" → app.moduo.app; B3 workspace invite → `/join?invite=` | The code screen and the code email don't yet look like one family |

Not present anywhere: the person's name and photo at first run, invite teammates at first run, a getting-started path on Home, waitlist joining from the app.

## 2. Already decided, applies here (not re-asked)

- **Code only, no URL sessions** (data.md 2026-10-08): sign-in is the typed code; no magic-link sign-in and no app-side `token_hash` handler. Any future URL callback must be PKCE.
- **Invite-only** (billing.md 2026-10-02; TX-4 allow-list hook 2026-10-10). The dashboard invite keeps its `/auth/v1/verify?type=invite` link until TX-4 turns sign-ups on.
- **The reveal** (brand §10, 55): the mark revealing itself plays once per launch while the session loads, replacing the static mark and "Loading…". Never on route changes, never looping. Reduced motion: fade.
- **Brand** (BRAND_BRIEF §0, 7, 9, 11, 12): black is home, no hues, no glow, no illustration, Geist only (Geist Mono for codes), weights 400/500/600, the product is the only picture, plain calm direct copy, American English, no "please", "just", "simply", "successfully".
- **Role question sets defaults only, never turns features on or off** (Maciej, Tasks v3 call 34).
- **Per-module first visit is a first-open moment, not a tour**, at most one setup card (Maciej, Tasks v3 call 34).
- **Onboarding is one screen** (design-system.md 2026-07-27). Call 11 asks whether to overturn it.
- **Quiet UI, no middle dot** in UI copy.

## 3. Research summary

Full notes from the research lane (2026-11-29). Height has shut down and Arc takes no new accounts, so they're left out.

- **Sign-in methods:** Linear offers Google, email, passkey; Slack email (code), Google, Apple; Notion work email first, then Google/Microsoft. Email paths send a code or a link-plus-code.
- **Code entry:** Slack draws 6 slots split 3–3, submits on the last digit, takes paste, and offers "Open Gmail" / "Open Outlook". Notion puts the code field under the email on the same screen with a 30 s resend countdown. ClickUp: 4 boxes, auto-submit. Accessible pattern: one real input (`inputmode="numeric"`, `autocomplete="one-time-code"`) under drawn slots: one label, one tab stop, native paste (GOV.UK single-field guidance; input-otp). Accept spaces and dashes. WebOTP and domain-bound codes work only for SMS; no mail client reads an OTP header yet.
- **Length and expiry:** NIST borrows (by analogy; it doesn't endorse email codes): at least 6 digits, valid at most 10 minutes, resend must not reset the failed-attempt count. Moduo's 6 digits / 10 min / 60 s resend already fit.
- **Onboarding length:** Linear (Nov 2026) workspace → profile → invite → GitHub → Slack → email updates, five dots, Skip on each, then 4 starter issues as the checklist, no tour. Slack workspace name → your name + photo → invites, 3-part bar. Notion 9 steps incl. "how did you hear" and plan choice (too long). Figma "Step 1 of 6".
- **Picking tools:** ClickUp's 18-chip "Which features…" can't be skipped (avoid). Sunsama picks tools now and connects them later. Notion's "Not sure, I'm exploring" exit.
- **Desktop:** an emailed code typed into the app needs no browser; browser handoffs only matter once OAuth sign-in exists, and users report redirect loops with them.
- **Passkeys:** Supabase Auth passkeys are in beta since 2026-05-28, opt-in on the client.
- **Steal:** code on the same screen as the email or right after it with the address shown; 3–3 slots with paste and auto-submit; open-mail buttons; prefill; Skip on every optional step; short progress (3–5); starter checklist instead of a tour; explicit free option beside any trial.
- **Avoid:** marketing questions, unskippable feature grids, a focused Skip as the primary button, slot boxes that block paste, desktop sign-in that depends only on a browser round trip.

## 4. Round 1 calls

Each call: question, options, recommendation, one-line why. Answers get recorded under each call in his words.

### Frame and scope

**1 ★ · Scope.** Which surfaces does this redesign cover?
- (a) Sign-in, code and onboarding only.
- (b) Everything a person sees before they're in and on their first day: signed-out states and notices, code, onboarding, the invite path, the app-connect consent screen (restyle only), the launch reveal, the first Home and the first visit to each module.
- (c) (b) plus choosing a plan.
- **Recommend (b).** The dated parts sit on both sides of the sign-in; plans belong to Pricing v2, which isn't built.
- **Maciej, 2026-11-29:** b.

**2 ★ · The look of every signed-out screen.**
- (a) **Refreshed card:** keep the centred card on black, drop the glow, quieter type, the reveal on top.
- (b) **Frameless column:** no card. Mark, heading and field sit straight on canvas black in one narrow column, like the code email and the landing's type.
- (c) **Split:** a narrow form column on the left and a drawn product frame on the right that changes per step (a quiet Home on sign-in; on onboarding, a live preview of each answer).
- (d) **Mixed:** (b) for sign-in, code and invite; (c)'s right-hand preview only on onboarding steps where an answer changes what you'll see.
- **Recommend (d).** Black is home and the product is the only picture; a drawn app frame on the sign-in page has to be redrawn every time the UI changes, which is why the landing parked its live hero.
- **Maciej, 2026-11-29:** Open. "I actually like the card more than no card, don't know why. Split works for onboarding." Asked for more content and the case for (b): round 2, call 22.

### Signing in

**3 · Sign-in methods.**
- (a) Email code only (today).
- (b) Add "Continue with Google" when public sign-up opens.
- (c) Add passkeys for returning people.
- **Recommend (a) now; (b) as its own block with Mike when sign-ups open.** Google sign-in needs a browser round trip and a PKCE callback (Moduo takes no session from a URL today); passkeys are still beta in Supabase.
- **Maciej, 2026-11-29:** a.

**4 · The first line.** Today "Log in or create account" / "We'll email you a secure code to continue."
- (a) "Sign in to Moduo" / "We'll email you a 6-digit code." One screen for new and returning people.
- (b) Keep today's words.
- **Recommend (a).** The code email says "sign in"; nobody can create an account here while it's invite-only, and when sign-ups open the same screen creates it.
- **Maciej, 2026-11-29:** a.

**5 · An address that isn't invited.** Today a red error box pointing to moduo.app.
- (a) Same words, as a calm notice instead of a red error.
- (b) A "Not on the list yet" state: "Join the waitlist" adds the typed address in one click, plus "Use another email" and "Invited? Use the address the invite went to."
- (c) Send them to moduo.app.
- **Recommend (b).** It's the most common first visit while invite-only, and it isn't an error.
- **Maciej, 2026-11-29:** b.

**6 · Desktop sign-in.**
- (a) Type the code in the app (today).
- (b) "Continue in browser", then hand back to the app.
- **Recommend (a).** A code works anywhere and can't loop; a browser handoff only becomes necessary with Google sign-in (3b).
- **Maciej, 2026-11-29:** a.

### The code

**7 ★ · The code field and how it behaves.**
- Field: (a) one wide field, refreshed; (b) six slots; (c) six slots split 3–3 (Slack).
- Behaviour (same for all): one real input underneath, paste anywhere fills it, spaces and dashes are ignored, it submits by itself on the 6th digit (Enter also works), the Continue button goes, "Checking…" shows inline.
- **Recommend (c).** Three-and-three is easier to read back from the email; it asks #4 to print the code as "482 913" so the two match.
- **Maciej, 2026-11-29:** c.

**8 · What the code screen says.** Today: "Check your email", back arrow, "Resend in 0:57", no address.
- (a) "Check your email" / "We sent a code to tom@becker.studio" with **Change**, "It works for 10 minutes" (the email's words), resend after 60 s as "Send a new code", plus quiet **Open Gmail** / **Open Outlook** when the address is on those services.
- (b) (a) without the open-mail buttons.
- **Recommend (a).** Naming the address catches typos; the open-mail buttons save the most common next step and only show when they'd work.
- **Maciej, 2026-11-29:** a. "Can we also add a button opening the default mail client? Does it make sense?" Round 2, call 23.

**9 · Wrong or expired code.** Today Auth's raw "Token has expired or is invalid".
- (a) The slots clear and a line says "That code isn't right. Check the newest email from Moduo." or, after 10 minutes, "That code has expired. Send a new one." No shake.
- (b) Keep the digits and highlight them for correction.
- **Recommend (a).** Clearing is faster for a 6-digit code; things arrive, they don't perform.
- **Maciej, 2026-11-29:** a. "Out of curiosity, why no shake?" Answered in round 2 (§8, note on call 9).

### First run

**10 · Notices above the email field.** App connecting, link expired, account deleted, signed out on another device, and the invite-confirm link.
- (a) One quiet line style for all of them, neutral words. The invite-confirm case becomes "Your address is confirmed. Enter it below to get your code."
- (b) Keep today's boxes.
- **Recommend (a).** Today the invitee's happy path reads as an error.
- **Maciej, 2026-11-29:** a.

**11 ★ · What a new person is asked (overturns "onboarding is one screen").** Today: workspace name only; the person's name is never asked, so avatars and invites show email letters.
- (a) One screen: your name and the workspace name together.
- (b) Three short steps, one decision each, with dots: **You** (name, optional photo) → **How you'll use Moduo** (the role question) → **Workspace** (name; "Just me" or "With a team", which adds invite fields). Skip on everything but your name.
- (c) A long setup: look, modules, connect accounts, invites, plan, desktop app.
- **Recommend (b).** Your name is needed for invites and activity; three screens is what Linear and Slack ask; (c) puts things in the path that belong on day one, not minute one.
- **Maciej, 2026-11-29:** b, with two changes. "A team would require a team plan, right? Or should we offer Pro/Team depending on whether the user wants to test it alone or with someone else?" Mike asked him to cover every subscription state and whether people start with a plan. And: "the solo/team decision should come before the role selection; it can change the available role answers completely." Round 2, calls 24–27.

**12 ★ · Where the role question lives.** Today it opens Tasks' welcome (an agent's choice, U17-1), so someone who stays on Home never meets it.
- (a) Move it to onboarding (step 2 of 11b), for people who create a workspace and people who join one. Tasks' welcome starts at the basics.
- (b) Keep it in Tasks.
- **Recommend (a).** It's a question about the person, and its defaults can reach Home too. It still only sets defaults (your call 34).
- **Maciej, 2026-11-29:** a. "Let's think about what roles make the most sense." Round 2, call 28.

**13 · Picking modules.** Your call 34 says the role question never turns features on or off, and there are no per-workspace module switches.
- (a) No picking. Every module is there; each teaches itself on first visit.
- (b) "Which do you want in your top bar?" Hides tabs only, reversible in Settings. Needs #7 and #1 to decide that hiding tabs exists and where it lives.
- (c) Pick and connect Mail and Calendar right away.
- **Recommend (a) now; (b) only if #7 adds hiding tabs.** Moduo's point is that modules link; hiding them on day one hides the links.
- **Maciej, 2026-11-29:** Leaning (b). "I want an ability to hide tabs for those that don't need it, possibly with all modules marked as visible at the start. It's cool if your analysis shows that we shouldn't." Round 2, call 29.

**14 · Choosing a look at first run.**
- (a) No look step; the first Home's getting-started list has "Make it yours", which opens Appearance.
- (b) One optional step: theme and density with a live preview.
- **Recommend (a).** Keeps onboarding at three steps; customization stays one click away. #6 owns the themes.
- **Maciej, 2026-11-29:** a.

**15 · The trial.** Today a footnote "Your 7-day trial is active…" (the trial is 14 days).
- (a) Nothing about plans during onboarding.
- (b) One quiet line on the last step: "You're on Pro for 14 days. No card needed." (founding members see their founding line).
- (c) A plan-choice step.
- **Recommend (b).** Honest and quiet; checkout never sits in the path. The line follows whatever billing is live when this ships.
- **Maciej, 2026-11-29:** b.

**16 · Inviting teammates.**
- (a) Only when "With a team" is picked in step 3: a few email fields plus "Copy invite link"; "Later" is a plain link, never the focused button.
- (b) Never in onboarding; a getting-started item instead.
- **Recommend (a).** The first user is a 2–5 person agency; asking once, at the moment they said "team", is natural.
- **Maciej, 2026-11-29:** a.

**17 ★ · The first Home.** Today mostly empty widgets, and the Tasks widget says "No open tasks" while Inbox holds three starter tasks.
- (a) A **Getting started** card on Home: capture a task (⌘⇧K), get the Mac app for Mail, connect a calendar, invite your team, make it yours. Items tick themselves; dismiss it for good.
- (b) Quiet Home as today; fix only the starter-task mismatch.
- (c) A sample workspace (Northwind Studio) to explore, removable.
- **Recommend (a).** Linear and Notion start you on a checklist, not a tour; sample data mixes with real work. #8 builds the card's widget.
- **Maciej, 2026-11-29:** a, "but talk with the widgets session and consult whether this will work well as an addition to the first flow." Asked #8 on 2026-11-29; its answer goes in round 2, call 30.

**18 · First visit to each module.** Tasks opens a modal welcome with clips; Calendar, Notes, Mail and Contacts show a first-visit card or empty state.
- (a) Keep both shapes.
- (b) Tasks matches the others: a first-visit card, with the clip steps behind "Show me around" (the role question has moved, call 12).
- (c) Modal welcomes everywhere.
- **Recommend (b).** Your call 34 asked for a first-open moment, not a tour; one shape app-wide.
- **Maciej, 2026-11-29:** Leaning (c). "C was the plan. I think all modules deserve the first-visit modal to highlight the most important features, prove me wrong." Round 2, call 31.

**19 ★ · The invite path.** Today: invite email → "You've been invited" (no names) → the generic sign-in → code → "Join this workspace" (no names) → Accept → straight in, never asked a name.
- (a) One page: "Jamie Ross invited you to Northwind Studio", the invited address already filled in, the code on the same page, then **You** and **How you'll use Moduo** (steps 1–2 of call 11), then you land in that workspace. Wrong-address and expired-invite states included.
- (b) Keep today's steps, add the names.
- **Recommend (a).** Five screens become three and the invitee always knows where they're going. Showing the names before accepting needs a small read of the invite (Mike's area; noted for him).
- **Maciej, 2026-11-29:** a.

**20 · Getting the Mac app from the web.**
- (a) The last onboarding step.
- (b) A getting-started item plus Mail's existing "Mail lives on your Mac" card.
- **Recommend (b).** Not everyone needs it on day one.
- **Maciej, 2026-11-29:** b.

**21 · App-connect consent screen** (when Claude or another app connects).
- (a) Restyle it into the new look, no flow change.
- (b) Leave it.
- **Recommend (a).**
- **Maciej, 2026-11-29:** a.

## 5. Agent's choices (not asked; confirmed for building, may be reconsidered)

- **A1 · Remove the vault, PIN and recovery-phrase screens from the sign-in panel.** Why: no runtime turns them on; the offline lite runtime will design its own. Rejected: restyling dead screens.
- **A2 · Keep 6 numeric digits, 10 minutes, 60 s between sends.** Why: they match Auth, the code email and NIST's numbers. Rejected: 8 digits (longer to type for little gain at 10 minutes and Auth's attempt limits).
- **A3 · One real input under drawn slots.** Why: one label, one tab stop, native paste and autofill. Rejected: six separate inputs.
- **A4 · Signed-out screens stay mono and dark-first; light follows the system once light-mode tuning is in scope.** Why: brand "black is home"; light tuning is out of scope now. Rejected: a light-first sign-in.

## 6. Seams with other mini-projects

- **#4 auth-emails-live:** (1) confirm 6 digits, numeric, 10 minutes, and the shared words "It works once, for 10 minutes"; (2) if call 7 is (c), print the code as "482 913" in the email's code box and match its type (Geist Mono vs sans tabular); (3) link targets: B1 → app.moduo.app, B3 → `/join?invite=`, A1b (dashboard invite) → the verify link that lands on sign-in (call 10); (4) whether TX-4 (sign-ups on behind the allow-list) ships in the same train, which decides whether people ever see the "sign-ups off" wording.
- **#6 themes:** signed-out screens are mono, dark-first (A4); the onboarding has no look step if call 14 is (a), so "Make it yours" deep-links into Appearance.
- **#8 home widgets:** the Getting started card (call 17) and any role-based first Home layout.
- **#5 command bar:** which keys the first-run teaches (⌘⇧K capture, ⌘K) and their final bindings.
- **#1 Settings, #7 nav:** where module visibility would live if call 13 goes (b); the default nav layout a new person lands in.

## 7. Found (not calls)

- The onboarding footnote says a 7-day trial; `plans.ts` says 14.
- A wrong code shows Auth's raw text.
- The code screen never names the address.
- `/join` names neither workspace nor inviter, and there's no way to read an invite before accepting it (needs Mike).
- Invitees skip onboarding, so their name is never asked.
- Onboarding copy lists four modules ("tasks, notes, calendar and contacts").
- First Home's Tasks widget says "No open tasks" while Inbox holds three starter tasks.
- A new solo person has no Chat tab and `/chat` sends them to Home (probably gated by plan or members; not checked yet). Onboarding should say nothing that promises it.
