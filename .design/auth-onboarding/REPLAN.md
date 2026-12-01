# Sign-in and onboarding: re-plan

Mini-project #3 of the hub "Moduo mini-projects". Read-only planning until Maciej ratifies; nothing in the app changes in this round.

## Status (re-entry point)

- **Round:** every call (1–35) answered by 2026-11-30. Round 4 sent 2026-11-30 (same artifact URL, notes kept): one card system for every screen, the preview panel dropped from first run, inset photos and clips, and the agent connection redrawn for several workspaces. Calls 36–39 answered the same day (§12). His round-4 notes came in 2026-12-01: 36 screens Right, 4 Close; all fixed in version 6 (§13), with Tobi's real photo. Version 7 the same day adds the profile-photo steps, the code filled from Mail, drops "Copy link", and asks call 40 (§14). Round 3 v2 sent the same day: real mark, real shell bars and icons, real widget content, Tobi screens S6b–S6d, and a notes box under every screen that saves to the artifact's store (`notes/<screen ID>`). Read his notes with ArtifactData `list` on collection `notes`.
- **Artifact (round 1):** current screens + direction frames: https://claude.ai/artifact/LU4BudsCeTpVDnfU9TTUtm ("Moduo Sign-in Round 1"; screenshots live only there, not in the repo).
- **Artifact (round 2):** card vs no card on Dark, the reordered first run, plans and trials for every starting state, roles, tab hiding, Getting started and first-visit modals: https://claude.ai/artifact/Jm3CQLZ4NEyNtiDBgtC8s8
- **Artifact (rounds 3 and 4):** https://claude.ai/artifact/9n8gKNaWX1Si94i8TJAMLq, version 7 since 2026-12-01 (sources: `prototypes/round-3.html`, `prototypes/round-4.html`). Notes are kept across versions.
- **Branch:** `t/maciej/auth-onboarding-plan`, cut from `origin/maciej` (e566e71ef), with `origin/maciej` merged in on 2026-11-29 (maciej had caught up with develop by then). The auth code didn't change in that range.
- **Next:** every call answered (1–40, by 2026-12-01). Spec written: `specs/auth-onboarding.md` (AO-1…AO-12 client, AO-S1…AO-S5 Mike's server work). Ready now: AO-1, AO-2, AO-3, AO-4, AO-9, AO-10. Then queue import (needs the `moduo` connector, which returned 401 on 2026-12-01). Mike OK'd calls 25–27 and 33 on 2026-11-29 (AO-S1); AO-S2 to AO-S5 await his confirmation.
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
- **A4 · Signed-out screens stay mono.** Superseded in part: which surface they use (Dark, Light, last used) is call 32, since #6 made Dark the default and put Light in scope.

## 6. Seams with other mini-projects

- **#4 auth-emails-live:** (1) confirm 6 digits, numeric, 10 minutes, and the shared words "It works once, for 10 minutes"; (2) if call 7 is (c), print the code as "482 913" in the email's code box and match its type (Geist Mono vs sans tabular); (3) link targets: B1 → app.moduo.app, B3 → `/join?invite=`, A1b (dashboard invite) → the verify link that lands on sign-in (call 10); (4) whether TX-4 (sign-ups on behind the allow-list) ships in the same train, which decides whether people ever see the "sign-ups off" wording.
- **#6 themes:** signed-out screens are mono; which surface they use is call 32 (recommended: Dark, or the device's last surface). No look step (call 14 a); "Make it yours" deep-links into Appearance. Welcome and first-visit clips need Black, Dark and Light versions (call 31).
- **#8 home widgets:** W51 Getting started on the role starter page (call 30, agreed with #8's agent). Onboarding stores team size and role as two raw answers; #8 maps them to its five pages (Agency, Freelancer, Student, Founder, Personal) and adds team widgets for two or a team.
- **#5 command bar:** which keys the first-run teaches (⌘⇧K capture, ⌘K) and their final bindings.
- **#1 Settings, #7 nav, #5 keys:** per-person tab hiding (call 29): #7 owns the bar and the right-click item, #1 the Settings list, #5 the fact that ⌘1–7 follow visible tabs. Separate from permission hiding and Chat's plan gate. Also: the default nav layout a new person lands in.
- **Pricing v2 / Mike:** calls 25–27 and §9 (which trial starts, joiners' trials, members after a lapsed trial, plan from the pricing page); call 19's invite preview read.

## 7. Found (not calls)

- The onboarding footnote says a 7-day trial; `plans.ts` says 14.
- A wrong code shows Auth's raw text.
- The code screen never names the address.
- `/join` names neither workspace nor inviter, and there's no way to read an invite before accepting it (needs Mike).
- Invitees skip onboarding, so their name is never asked.
- Onboarding copy lists four modules ("tasks, notes, calendar and contacts").
- First Home's Tasks widget says "No open tasks" while Inbox holds three starter tasks.
- A new solo person has no Chat tab and `/chat` sends them to Home (probably gated by plan or members; not checked yet). Onboarding should say nothing that promises it.

## 8. Round 2 calls (sent 2026-11-29)

Artifact (round 2): https://claude.ai/artifact/Jm3CQLZ4NEyNtiDBgtC8s8 ("Moduo Sign-in Round 2"; every frame on the Dark default). Calls 2, 13 and 18 continue as 22, 29 and 31. Calls 15 and 16 reopen because of the seat limits found in 25.

**Note on call 9 (why no shake).**
- A shake blames you without saying what to do.
- It's motion that performs, and the brand's rule is that things arrive.
- Screen readers don't get it, and reduced-motion settings have to switch it off anyway.
- With auto-submit, a single typo shakes the screen before you've noticed it.

The cleared slots and one plain line carry the same message, and they carry it to everyone. Apple's password shake is a known pattern, so this is taste, not a rule; it can be revisited.

**15 (reopened) · The trial line.** Under 25(a) the plan depends on step 2.
- (a) The line follows the plan:
  - "You're on Pro / Duo / Team for 14 days. No card needed."
  - "You're on Free." when the trial was used before.
  - Nothing for founders.
- (b) No line.
- **Recommend (a).**
- **Maciej, 2026-11-29:** a.

**16 (reopened) · Inviting teammates.**
- (a) An invite step after "Two of us" or "A team", within the trial's seats. "Later" is a plain link.
- (b) No invite step; a Getting started item instead.
- **Recommend (a).** Pro has one seat, so under today's trial the invite step can't work; it depends on 25.
- **Maciej, 2026-11-29:** a.

**22 ★ · Card or no card (continues call 2).** Drawn on Dark in the artifact for sign-in, code, not on the list, and onboarding with the preview.
- (a) **Card.** A panel on canvas for sign-in, code and invite. In onboarding the card stays and a preview panel opens beside it.
- (b) **No card.** A column on canvas. In onboarding the preview panel opens on the right.
- **Recommend (a), changed from round 1.**
- **Maciej, 2026-11-29:** a.
  - Round 1 was drawn on pure black with a glow, where a card read as a dialog floating in a void. On Dark the card is simply the app's panel.
  - Onboarding's two panels on canvas are the app's own layout.
  - States change inside one edge.
  - B's case is real but small:
    - nothing moves between sign-in and onboarding;
    - it matches the code email and moduo.app;
    - the reveal animates one thing;
    - there's one less surface to tune.
  - On feel, Maciej's preference decides.
- **Conditions if (a):**
  - no glow;
  - the shell's panel token and radius;
  - a fixed width that grows downward between states;
  - the reveal plays on canvas, then the card fades in under the mark.

**23 · A button that opens your mail (from call 8).** On the web a `mailto:` link opens a blank new message, not the inbox.
- (a) Two forms of the button:
  - **Web:** "Open Gmail / Outlook / iCloud / Proton / Yahoo", only for those domains. It opens a search for the newest email from Moduo.
  - **Mac app:** "Open <the default mail app>" (Mail, Spark, Outlook) for every address. This needs a small native command in the desktop app.
- (b) The web provider buttons only, on both.
- (c) No button.
- **Recommend (a).** Agency people often use their own domain, and only the Mac app can serve them.
- **Maciej, 2026-11-29:** a.

**24 ★ · Step order.** Maciej asked for "who it's for" before the role.
- (a) You (name, photo) → Who's it for (Just me / Two of us / A team, plus the workspace name) → What you'll run (the list depends on the previous answer) → Invite (two or a team only).
- (b) Who's it for first, then You.
- **Recommend (a).** The name is the easiest first answer, and the invites and activity need it.
- **Maciej, 2026-11-29:** a.
- There are three answers because Duo is exactly two seats.

**25 ★ · Which trial starts.**
- **What happens today:**
  - Seats follow the workspace owner's plan: Free and Pro have 1, Duo 2, Team the paid seats (at least 3), founders unlimited.
  - Every new person gets a 14-day Pro trial at first sign-in.
  - So "A team" couldn't invite anyone.
- (a) The trial follows step 2:
  - Just me → Pro;
  - Two of us → Duo;
  - A team → Team, starting at 3 seats.
  - All 14 days, no card.
- (b) Everyone gets a Team trial and picks a plan at the end.
- (c) Everyone gets Pro, and inviting asks to upgrade.
- **Recommend (a).** It's honest and keeps checkout out of the path. This is a Pricing v2 change on Mike's side.
- **Maciej, 2026-11-29:** a. "You mean 3 or more, right?" Yes: Team is 3 seats or more. How many seats the trial gives is call 33.

**26 · Trials for people who join someone else's workspace.** Today joining also starts the joiner's own Pro trial, and it's their only one.
- (a) Their trial starts the first time they create a workspace of their own.
- (b) Keep today's behaviour.
- **Recommend (a).**
- **Maciej, 2026-11-29:** a.

**27 · When a Duo or Team trial ends unpaid.** Today nobody is removed; only new invites are refused.
- (a) Members keep full access, as today.
- (b) Members can read, and the workspace is read-only for them until the owner picks a plan.
- (c) Members lose access.
- **Recommend (b).** Nothing is lost, and the end is felt. This belongs to Pricing v2, but the trial line promises something about it.
- **Maciej, 2026-11-29:** b.

**28 ★ · Roles (from call 12).**
- (a) One list, worded by the step-2 answer. Each role is shown as Just me / Two of us / A team, with the Home page it seeds:
  - **client_work:** "Client work" / "Client work" / "An agency or studio". Home: Freelancer or Agency.
  - **founder:** "My own business" / "Our business" / "A company or startup". Home: Founder.
  - **developer:** "Software" / "Software" / "A software team". Home: Founder.
  - **creator:** "Content" / "Content" / "A content team". Home: Freelancer.
  - **student:** "School or study", Just me only. Home: Student.
  - **personal (new):** "My life outside work" / "Our home", not offered for a team. Home: Personal.
  - **"Something else"** is always last. It gives neutral defaults.
- (b) The same list for everyone, unfiltered.
- (c) Fewer roles: Client work, Business, Personal, Something else.
- **Recommend (a).**
- **Maciej, 2026-11-29:** a. "What can we replace the school with for teams so it keeps the grid size?" Call 34.
- **Notes:**
  - "pm" (Projects for a team) folds into the company and software answers.
  - The `TASKS_ROLES` contract gains `personal` and drops `pm`, with old `pm` answers normalized to `founder`.
  - Answers are stored in synced preferences, so there's no database migration.
  - #8 composes Home from both raw answers, and "Two of us" and "A team" add the team widgets. Onboarding stores team size and role separately.

**29 ★ · Hiding tabs (continues call 13).**
- (a) Hiding exists outside onboarding:
  - right-click a tab → "Hide <module> from the top bar", with Undo;
  - a list in Settings;
  - every tab visible at the start;
  - a Getting started item a week in.
- (b) As (a), plus an onboarding step with every module ticked.
- (c) No hiding.
- **Recommend (a).**
- **Maciej, 2026-11-29:** a.
  - At minute one nobody knows that Moduo's Contacts and Notes are where a client's work meets.
  - A fifth step with seven switches would be the longest step in the flow.
  - ⌘1–7 follow the visible tabs (#5), so hiding on day one shifts keys before anyone learns them.
- **Rules for all options:**
  - Hiding is per person and synced.
  - Home can't be hidden.
  - A hidden module keeps its items, its links, search and capture.
  - Opening one from a link shows a quiet "Show in top bar".
  - This is separate from permission-based hiding and from Chat's plan gate (`visibleModuleNavItems`, `chatTabShows`).
- Seams: #7 owns the bar, #1 the Settings list, #5 the key numbers.

**30 · Getting started (from call 17, agreed with #8's agent; not yet ratified by #8).**
- (a) Widget **W51 Getting started**:
  - 2×2 in the top-left of the role starter page, with free cells left (DF-15);
  - a 2×1 size shows "2 of 5 done" and the next step;
  - items open their own setup and tick themselves;
  - "Make it yours" ticks on adding, moving or resizing a widget, or naming a page;
  - dismissing it is the normal widget remove;
  - the shortcut text is read from the keys registry;
  - it isn't shown in the dock and isn't a native widget.
- (b) A card above the grid.
- **Recommend (a).** Home is a fixed 8×4 grid that never scrolls, so a card above it breaks the grid.
- **Maciej, 2026-11-29:** a.

**31 ★ · First visit to each module (continues call 18).**
- **The record:**
  - Tasks v3 call 34 says: "Per-module onboarding: yes, as a first-open *moment* rather than a tour. Once per person per module."
  - Round 1 read "moment" as a card; Maciej says modals were the plan.
- (a) Modals in every module, with these rules:
  - only when the module is opened on purpose (its tab or ⌘ number), never on arrival from a link, search, notification or capture;
  - once per person per module, synced;
  - at most three highlights, each a short real clip;
  - Skip or Esc closes it for good;
  - "Show me around" in Help reopens it;
  - call 34's one setup card still follows where something needs connecting;
  - clips are re-shot for Black, Dark and Light.
- (b) A first-visit card inside each module.
- (c) Modals for Tasks, Calendar and Email; cards elsewhere.
- **Recommend (a).** A short modal is fine. The real risk is interrupting someone mid-thought, and the "opened on purpose" rule removes it.
- **Maciej, 2026-11-29:** a.

**32 · Which surface the signed-out screens use** (asked by #6; supersedes A4). Themes made Dark the default and put Light in scope.
- (a) Always Dark.
- (b) Follow the system (Dark or Light).
- (c) Dark, or the surface this device used last. A returning Light user doesn't get a dark flash, and a new person sees the default they'll get.
- **Recommend (c).**
- **Maciej, 2026-11-29:** c.

Accept every round-2 recommendation: **15a 16a 22a 23a 24a 25a 26a 27b 28a 29a 30a 31a 32c**

## 9. Every starting state (for Mike; assumes 25a, 26a, 27b)

It's one flow, not one per state. Three switches decide what changes, and each changes at most one line or one step:
- **Creating or joining.** Joining skips "Who's it for" and "Invite".
- **Who it's for.** Decides the trial plan, the role list and the invite step.
- **Plan state.** Trial available, trial used, paying or founder. It changes the trial line and whether inviting needs an upgrade.

| Who arrives | Plan on arrival | Steps | Last line | Inviting |
| --- | --- | --- | --- | --- |
| New, from a waitlist invite, creating a workspace | None; trial available | You, Who's it for, What you'll run, Invite (two or team) | "You're on Pro / Duo / Team for 14 days. No card needed." | Within the trial's seats |
| New, invited into someone's workspace (call 19) | None; no trial starts (26a) | One page with the code, then You, What you'll run (team list) | None | As the workspace role allows |
| Existing account, invited into another workspace | Unchanged | "Join Northwind Studio?", then in; role already known | None | As the workspace role allows |
| Founder (allow-list) | Founders' plan | Full flow | None | Unlimited |
| Trial already used, back with no workspace | Free | You (filled), Who's it for, What you'll run | "You're on Free." | Two or team: "Inviting needs Duo or Team" plus a plans link. Onboarding finishes anyway; no card in the path. |
| Paying, back with no workspace | Pro / Duo / Team | Full flow | None | Up to the plan's seats, then the plans link |
| Payment failing (past due) | Keeps the plan during retries | Full flow | None (Billing shows it) | Up to the plan's seats |
| Later: from the pricing page with a plan picked | None; the landing passes no plan today | "Who's it for" preselected from the plan | That plan's trial | Within that trial |
| Today, any new person | Pro trial at first sign-in | One screen: workspace name | "Your 7-day trial is active" (wrong: 14) | Refused on Pro; the invite panel asks for Duo or Team |

**What changes on the server for this:**
- `start-trial` takes the plan, and the team seat count.
- An invitee's first sign-in skips the trial (26a).
- The "trial ended" behaviour for members (27).
- A way to read an invite's workspace and inviter names before accepting (call 19).

All of it is Mike's area and part of Pricing v2.

## 10. Round 2b calls (follow-ups, 2026-11-29)

**33 · How many seats a Team trial gives** (from 25). Team is 3 seats or more. A trial with no card costs nothing, but it needs some limit.
- (a) Start at 3, and add a seat for each invite sent during the trial, up to 10. Past 10 the team picks a plan.
- (b) A fixed 3 seats.
- (c) No limit during the trial.
- **Recommend (a).** A 4- or 6-person agency can try Moduo with the whole team. 10 keeps a no-card trial from becoming free Team for a big company. The number is Mike's to tune.
- **Maciej, 2026-11-29:** a.

**34 · Keep the role grid the same size in every column** (from 28). Every role shows in all three columns, and only the wording changes. Six options make a 2×3 grid. "Something else" is a quiet link under the grid, not a seventh tile.

| Role | Just me | Two of us | A team | Home page (#8) |
| --- | --- | --- | --- | --- |
| client_work | Client work | Client work | An agency or studio | Freelancer, or Agency for a team |
| founder | My own business | Our business | A company or startup | Founder |
| developer | Software | Software | A software team | Founder |
| creator | Content | Content | A content team | Freelancer |
| student | School or study | Studying together | **A class or study group** | Student, plus team widgets |
| personal | My life outside work | Our home | **A club or community** | Personal, plus team widgets |

- (a) The table above. A class or study group replaces school for a team. A club or community replaces "outside work". There are no new roles, so #8 keeps its five pages and adds team widgets.
- (b) For a team, replace both with one new role: "A nonprofit". That makes a seventh role, and #8 needs a page or a fallback for it.
- (c) Leave the gaps. Team gets 4 tiles, Two of us 5, Just me 6.
- **Recommend (a).** Same grid everywhere and no new vocabulary. Clubs and study groups are real teams that use tasks, calendars and chat.
- **Maciej, 2026-11-29:** a.

Accept both: **33a 34a**

**Mike, 2026-11-29 (present with Maciej):** OK on calls 25, 26, 27 and 33 and the §9 table. They're Pricing v2 changes on his side.

## 11. Round 3 notes and additions

**35 · Tobi (Maciej's idea, 2026-11-29).** S6 ("You're on the list") drops "Back to sign in", because there's nothing to sign in to yet. Its link becomes **"Look at Mike's dog"**. That opens S6b:
- **"This is Tobi"** with a photo.
- Two buttons at the bottom, both reading **"Good boy"**: one primary, one secondary, and they do the same thing.
- A press moves that address up the waitlist. The buttons are replaced by "Tobi moved you up 10 places on the waitlist." (S6c)

How many places is still open:
- (a) 10.
- (b) 50.
- (c) 100.
- **Recommend (b):** big enough to notice, small enough not to skip the line.

**Maciej, 2026-11-30:** "10 places is what I would go for." → (a), 10 places.

**Agent's choices:**
- **One bump per address.** A second visit shows "Tobi already moved you up. He's still a good boy." (S6d)
- **The bump happens on the server.** Waitlist invites go out strictly in join order (`waitlist_invite_next`), so this needs a small change on Mike's side: a boost per address, with that function sorting on it.
- **The photo.** It's a real photo (Maciej supplied it 2026-12-01; crop in `assets/tobi-card.jpg`, §13), the one photo in an otherwise picture-free flow. It's Maciej's exception to the brand's "the product is the only picture".

**Round 3 notes from Maciej (2026-11-29), applied in round 3 v3:**
- **Spacing.** "Shouldn't the smaller text be closer to the heading than the component below?" Yes. A heading and its line are one group, 6 px apart, with 24 px from that group to the field or control under it. The mark sits 24 px above the heading. This applies to every card.
- **Context lines get their own card (amends call 10).** Notices ("Your address is confirmed", "Claude wants to connect") and the invite context ("Northwind Studio, invited by Jamie Ross") move out of the main card into a small card 8 px above it, with an icon or the app or workspace tile. The main card never changes or moves between states, so the mark stays where it is on S1. With the workspace in the context card, the invite heading shortens to "Join Northwind Studio".

## 12. Round 4 (2026-11-30)

**Maciej's notes on round 3 (2026-11-30):**
- "There's a bit too much space around the cards' content. The padding is different on the upper cards (smaller) and looks better. The upper mini cards also have different corner radius and look weird next to each other."
- "Tobi's photos will need to have almost no padding and match corner radius on all screens."
- "The first-visit modals also have a huge frame around the images and the corners aren't matching."
- "The split views on first run look very bad. Bad enough that I'm tempted to resign from the right panels on split view entirely. If you can't figure out a better way to display that content, I'm happy to drop the split view."
- "Go through all screens and make sure they're correct and up to current industry standards. For most people this is going to be the first contact with our product."
- "The agent connection screen will have to change a bit. I want to use PostHog's way of connecting agents to give users the ability to choose multiple workspaces or all of them. Someone has 2 workspaces (personal and work, like I do) and wants their agent to have access to both. These would probably need separate permissions."
- S1, S2 and S3 were marked Right before round 4. Round 4 changed their padding, so they're worth a second look.

**What round 4 changed (agent's choices, confirmed for building, may be reconsidered):**
- **One card system, the app's own Dialog** (`dialog.tsx`: `rounded-xl`, `p-6`). Agent's choice · every card uses a 16 px corner and 24 px padding; controls are 36 px tall with 8 px corners · why: the first screens should match the dialogs people meet next · rejected: a separate auth look with its own numbers.
- **Spacing inside a card.** Agent's choice · the heading and its line sit 6 px apart, groups sit 24 px apart and items in a group 12 px apart, a field's help line sits 6 px under it, and type is 12, 14 or 20 px only · why: a fixed scale ends the drift · rejected: per-screen spacing.
- **Context cards share the card's corners** (16 px) with 12 px padding, and their tile corner is 16 − 12 = 4 px. Agent's choice · why: concentric corners read as one family · rejected: 12 px corners.
- **Photos and clips (Tobi, first-visit modals) sit 6 px inside the card**, with corners of 16 − 6 = 10 px. Text below keeps the card's 24 px edge. Agent's choice · why: one rule for every picture, which follows the card if the radius token changes (the sharp theme sets it to 0) · rejected: full-bleed, which needs clipping per screen.
- **Cards hang from the same height.** Every signed-out card's top edge sits at the same place on every screen, instead of being centred. Agent's choice · why: a centred card jumps when its height changes between steps · rejected: vertical centring.
- **The mark is on every signed-out card**, including the code and invite screens. Agent's choice · why: the card's top stays put between steps · rejected: the mark on S1 only.
- **The code row fills the card's content width.** In round 3 it spilled about 10 px past the right edge. Found and fixed.
- **Tiles in a group share one height,** whether or not their second line wraps. In O2 every tile now has a second line.
- **Two-button rows are secondary then primary** (Not now / Join, Good boy / Good boy, Cancel / Allow).
- **Onboarding counts steps with a bar** at the top of the card instead of dots.
- **Home (H1, T1).** The widgets fill the top half in two even rows. Free cells show only in edit mode, so the dashed outlines are gone.
- **Checked by measurement.** A script measured every card on the page: equal insets on both sides, nothing spilling, photo corners concentric, tiles one height. All 38 screens passed.

**36 · First run without the preview panel (amends call 2's "split works for onboarding").**
- (a) **Drop the preview panel.** First run uses one card, the same as sign-in, where sign-in left it. Home is the preview, one step later. *(Drawn as O1–O6.)*
- (b) **Keep a preview, drawn differently.** The real Home fills the right half of the window, edge to edge and cut off at the edge, and changes with each answer. *(Not drawn.)*
- (c) **Show a preview only on step 3** (What you'll run), the one answer that changes the most.
**Maciej, 2026-11-30:** 36a. The preview panel is dropped.

- **Recommend (a).** The round-3 panel was mostly empty because three of the four steps change very little that you can see. Linear, Notion and Vercel run first-run as one centred column. The real reward is H1, one click later.

**37 · Agent connection: what's picked when the screen opens** (amends call 21; drawn as K1–K4).
The screen follows PostHog's authorize screen (`OAuthAuthorize.tsx` and `UserDefinedAccessSelector.tsx` in PostHog's public repo). PostHog offers All access, chosen organisations or chosen projects. Moduo has no organisations, so this becomes **All workspaces** or **Pick workspaces**. Each picked workspace gets **Can view**, **Can edit** or **Custom**. Custom opens None, View or Edit for each of the seven modules, the same levels as today's API keys (`mcp-key-scopes.ts`).
- (a) **The workspace you came from**, set to Can edit.
- (b) **The workspace you came from**, set to Can view.
- (c) **All workspaces**, set to Can edit.
- **Recommend (a).** Agents are connected to do things, and widening access is one click away.
- Asked again 2026-11-30 ("would you still recommend the same answers if the user's ability to control what their agents can see is important to the product?"): the agent switched to (b), because Edit is where a misled agent does damage and most people accept the default.

**Maciej, 2026-11-30:** 37a. The workspace you came from opens set to Can edit.

**38 · Does "All workspaces" include workspaces joined later?**
- (a) **Yes**, as PostHog's All access does. The line under the choice says so.
- (b) **No**: only the workspaces you have now. A new workspace asks again the first time the agent reaches for it.
- **Recommend (a),** with Settings → Connected apps listing every workspace the grant covers. Asked again on 2026-11-30 with control as a product value, the agent switched to (b): with (a), a grant quietly reaches workspaces joined months later, including a client's, whose owner never agreed.

**Maciej, 2026-11-30:** 38b. "All workspaces" means the ones the person has when they allow it. When the agent reaches for a workspace the grant doesn't cover, the connector answers that it isn't connected there, and the person adds it in Settings → Connected apps (agent's choice, deferred: confirmed for building, may be reconsidered; rejected: reopening the consent screen from inside the agent's session).

**39 · Do workspace owners control agents in their workspace?** (added 2026-11-30)
- (a) **Yes.** Workspace settings get an Agents section: Allowed, View only or Off, plus a list of the agents connected to this workspace and who connected each one, with Remove.
- (b) **No.** Each person decides for their own agent.
- **Recommend (a).** A member's agent reads what teammates share; without this the owner has no say.

**Maciej, 2026-11-30:** 39a. Drawn as K5 (the consent screen when an owner has limited or turned off agents) and K6 (the owner's setting).
- **Agent's choices (confirmed for building, may be reconsidered):**
  - View only caps every grant in that workspace at View, whatever the person picked. Off stops every grant there at once; the grants come back when the owner allows agents again. Rejected: deleting grants, which would make the owner's switch hard to undo.
  - The default for new and existing workspaces is Allowed, so nothing breaks for people who already use the connector.
  - Who can change it: the workspace owner (and admins, if workspace roles grow an admin).

**Seam for Mike (agent connection):**
- Today a Moduo API key belongs to one workspace.
- K1–K4 need one OAuth grant that covers several workspaces, each with its own module levels, still capped at what the person can do there.
- The connector also needs to reach the right workspace: either each tool names its workspace, or there's a "switch workspace" tool the way PostHog's MCP switches projects.
- Settings → Connected apps then lists each grant by workspace.
- Call 38b: no grant grows by itself. A tool call for a workspace outside the grant gets a plain "not connected to this workspace" answer.
- Call 39a: a per-workspace agent policy (Allowed, View only, Off) that the connector checks on every call, and a list of grants per workspace that the owner can read and revoke. Settings placement is a seam with #1 (Settings).

## 13. Round-4 notes (2026-12-01)

Read from the artifact's `notes` store. 36 screens marked Right and 4 Close (S7, I2, I3, O4); C5, H1 and T1 carried notes too. All fixed in version 6 and measured again: every card passes.

**Tobi's photo.** Maciej supplied it (`IMG_0614`, 3024 × 4032, iPhone). It's good enough:
- The card shows it at 386 × 280, so a 2× screen needs 772 × 560. The original has about four times that.
- Up close the fur is a little smeared by the phone's low-light processing. At card size it isn't visible.
- It crops well to landscape: the whole dog, with headroom, the path behind him and the tail on the left balancing the head on the right.
- The crop is `assets/tobi-card.jpg` (772 × 560, 140 KB, metadata stripped). The photo slot grows from 240 to 280 px for it (agent's choice · why: the whole dog fits with room above his ears · rejected: 240 px, which cut his paws or ears).
- For the build: ship it as WebP and JPEG at 1× and 2×, with alt text "Tobi, a golden cocker spaniel, on a forest path".

**S7 · "Could the information and countdown be in the button?"** Yes, drawn that way. The button reads "Try again in 4:12" and stays off until zero, then reads Continue again. The line under the field keeps the reason ("Too many codes asked for."), so the reason doesn't depend on a greyed button. Screen readers hear the wait once, when it starts. Agent's choice, deferred (confirmed for building, may be reconsidered) · why: the countdown sits where the person will click, the common pattern for resend and rate-limit waits · rejected: the countdown in the line under the field with a plain off button, which splits the cause from the place you act.

**C5 · "that" or "this"?** "This code has expired." The expired code is still in the boxes, so "this" points at it. C4 keeps "That code isn't right", because the boxes are cleared there.

**I2 · "Shouldn't it also have an option to send a new code?"** Yes. It now matches C1: the mail button ("Open Spark") and "Send a new code in 0:42" under it. Only the context card differs.

**I3 · "Not sure 'you'll keep your own workspaces' makes sense."** Replaced with what the person is joining as: "You'll join as a member, signed in as tom@becker.studio." The inviter is already in the context card, so the line no longer repeats it.

**O4 · "How do we add more? Limiting users to 3 seems wrong."** There's no limit of 3. There's always one empty row at the bottom ("Add another, or paste a list"), and typing in it adds the next one. Pasting a list fills a row per address. O4b is new: after pasting seven, the list scrolls inside the card past five rows so the buttons never move, and the button counts them ("Send 7 invites"). The Team trial still caps at 10 seats (call 33). Agent's choices (confirmed for building, may be reconsidered) · rejected: one chip field, which hides typos in a long line.

**T1 · "Can we add icons and shorten the hide label?"** The menu now has an icon per item: Open in new window, **Hide tab**, Edit tabs. The menu text is 14 px, like the rest of the type scale.

**H1 · "Not sure about this one, but let's roll with it until I figure out something better."** Kept as drawn. It belongs to #8 (home widgets), which may replace it.

## 14. Version 7 (2026-12-01)

**His notes on version 6:** S7, C5, I2, I3, O4 and T1 now Right. O4b Close:
- "Mike's saying that we can't (or won't) generate a single link to join, and they're always targeted to a specific user. This means that 'copy link' doesn't make sense here. Check other screens for errors like that."
- Fixed: O4 and O4b have one button, Send invites. Every invite is for one address.
- Checked every other screen and the copy table for a shared or generic join link. None left. I1–I6 already treat the invite as sent to one address, and I4 covers opening it while signed in as someone else.

**His questions:**
- **"What happens if someone clicks to add the profile pic?"** Drawn as O1b and O1c:
  - The photo button opens the Mac's own file picker. Dropping a photo on the card does the same.
  - O1b: the card shows the photo under a circle. Drag to move it, zoom with the slider, then Cancel or Use photo.
  - O1c: the circle shows the photo. Clicking it opens Change photo and Remove photo.
  - A file that isn't a photo, or is over 10 MB, keeps O1, with "That file isn't a photo. Use a JPG, PNG or HEIC up to 10 MB." under the field.
  - Agent's choices (confirmed for building, may be reconsidered):
    - The photo uploads only on Continue, so a photo picked and then removed is never stored · rejected: uploading on pick.
    - The crop stays inside the card · rejected: a separate dialog over the card, a second layer for one step.
- **"Can we make the code input compatible with Apple's prefill?"** Yes. Drawn as C1b.
  - Safari offers a code from Apple Mail under the first box; on an iPhone it appears above the keyboard. One click fills all six boxes and checks the code (C3).
  - How: the six boxes are one real field marked as a one-time code (`autocomplete="one-time-code"`, numeric keyboard, six digits), laid over the boxes. This is the pattern shadcn's InputOTP uses. Today's single field is already marked this way, so this keeps what works.
  - Paste fills all six too, with or without a space or dash.
  - Not confirmed yet inside the Mac app's window (WKWebView); checked in the build. Paste works there either way.
  - Seam with #4 (auth-emails-live): Safari finds the code more reliably when the email states it plainly, ideally in the subject ("482913 is your Moduo code").
- **"In what situation would someone see O6?"** Rarely. It needs someone whose 14-day trial is already used, back with no workspace (§9's "Trial already used" row): they left or deleted every workspace, or were removed from all of them, and then picked "Two of us" or "A team". A second workspace made from the switcher today doesn't go through onboarding, so it never shows O6. If the switcher later reuses this flow, O6 would become common.

**40 · Keep O6?** (added 2026-12-01)
- (a) Keep it. Someone whose trial is used and who picks Two of us or A team sees "Inviting needs Duo or Team" as the last step, with See plans or Continue on my own.
- (b) Drop it. For them the Invite step is skipped, and the last step says "You're on Free." They see the plans when they first try to invite from the app.
- **Recommend (b).** It's a rare case, onboarding stays free of a sales step, and the person learns about plans at the moment it matters.

**Maciej, 2026-12-01:** a. "I think we can keep it, I just didn't know when it would appear." O6 stays as drawn.

**Found and fixed:** a focused empty field showed its example text in white, like typed text (S1, S3, S4, S9, O4). It's grey now, with the caret before it.

## 15. Spec (2026-12-01)

`specs/auth-onboarding.md`: twelve client blocks (AO-1 to AO-12) and five server blocks for Mike (AO-S1 to AO-S5). Ready now: AO-1, AO-2, AO-3, AO-4, AO-5, AO-9, AO-10.

**41 · How long an agent connection lasts, and private channels** (added 2026-12-01). Today's consent screen also asks two things the drawn K screens don't show: how long the connection lasts (default 90 days, then the app signs in again) and whether it reads private channels you're in (default off; direct messages are never readable).
- (a) Keep them off the consent screen. Allow uses the defaults, and both can be changed per connection in Settings → Connected apps.
- (b) A quiet "More options" line under the workspaces on K1–K3 opens both, with the defaults set.
- (c) Show both on the consent screen every time, as today.
- **Recommend (b).** You said control over what agents see matters: private channels are exactly that, so the choice belongs at the moment of consent, but most people keep the defaults and shouldn't have to read them every time.

**Maciej, 2026-12-01:** 41b, More options.

