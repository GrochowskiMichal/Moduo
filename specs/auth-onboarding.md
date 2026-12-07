# Spec: Sign-in, onboarding, invites and agent connection

> Status: **Ready for the client blocks; the AO-S blocks wait on Mike** · Owner: maciej (server blocks: mike) · Plan and every decision: [.design/auth-onboarding/REPLAN.md](../.design/auth-onboarding/REPLAN.md) (calls 1–40, answered 2026-11-29 to 2026-12-01) · Prototype: [round-4.html](../.design/auth-onboarding/prototypes/round-4.html) (https://claude.ai/artifact/9n8gKNaWX1Si94i8TJAMLq, version 7) · Tobi's photo: [assets/tobi-card.jpg](../.design/auth-onboarding/assets/tobi-card.jpg)

## Scope

This covers what a person sees before they're in Moduo and on their first day:
- the signed-out screens and notices;
- the emailed code;
- the waitlist, with Tobi;
- onboarding: You, Who it's for, What you'll run, Invite;
- the invite path;
- the agent connection, for several workspaces with owner control;
- hiding a tab;
- the first-visit modal frame.

Every signed-out and first-run screen sits on one card system, the app's own Dialog (call 36a: no preview panel).

The React app is the web app and today's Tauri desktop app. The native app (`specs/native-foundation.md`) keeps its own sign-in, and its AC9 copies the web wording. The new wording is a seam for Mike (Out of scope).

Screen IDs (S, C, I, O, K, T, M) are the frames in `round-4.html`. Every block cites the frames it builds and ends with a screenshot compared against them.

Server work is Mike's, cut as the AO-S blocks:
- **Confirmed by Mike (2026-11-29):** trial per answer, joiners' trials, members after a lapsed trial, Team trial seats (calls 25–27, 33).
- **Not yet confirmed:** the invite preview read, the waitlist bump, the multi-workspace grant and the agent policy.

Client blocks that need those wait for them in the table.

## Product behavior & UX

### The card system (call 2, 22, 36; round 4)
- **The card:** the Dialog's radius token (`--radius-xl`, 16 px on the default theme) and 24 px padding. Controls are 36 px high with the control radius. Inside a card, a heading sits 6 px from its line and groups sit 24 px apart. Type uses the app's 12, 14 and 20 px steps only.
- **Context card:** a small card above the main card. It has the same corner radius, 12 px padding, and a tile with a concentric radius. It names the app, workspace or confirmation the screen is about, and the main card never moves when it appears.
- **Photos and clips:** they sit 6 px inside the card, with corners equal to the card radius minus 6. Text below keeps the card's 24 px edge.
- **Layout:** cards hang from the same top offset on every screen, so nothing jumps between steps. The mark (`moduo-mark.tsx`, unchanged) sits on every signed-out card. Onboarding shows a step bar instead of the mark.
- **Buttons:** two-button rows are secondary, then primary. A link under the buttons is never the focused control.
- **Surface:** signed-out screens use Dark, or the surface this device used last (call 32c). Light follows when TH-3 ships, because only tokens are used.

### Sign-in (S0–S9, calls 3–5, 10)
- **S0:** the session check is the mark alone, centred.
- **S1:** "Sign in to Moduo" / "We'll email you a 6-digit code." One email field, then Continue.
- **S2:** the button reads "Sending your code" with a spinner while the code is sent.
- **S3, S4: notices sit in a context card**, the same style for all of them (call 10a):
  - Address confirmed: "Your address is confirmed / Enter it below to get your code."
  - App connecting: "[App] wants to connect to your Moduo / Sign in to continue."
  - The other notices from today keep their meaning in this style. All five are in round-4's copy table.
- **S5: not on the list yet** (call 5b). "Join the waitlist" adds the typed address in one click, with "Use another email" and "Invited? Use the address the invite went to."
- **S6:** "You're on the list", with the link "Look at Mike's dog".
- **S6b–S6d: Tobi** (call 35a). His photo, "This is Tobi / Mike's dog. He has a say in who gets in next.", and two buttons, both "Good boy" (secondary, primary). Either one moves the address up 10 places, and the line "Tobi moved you up 10 places on the waitlist." takes the buttons' place at the same height. A second visit shows "Tobi already moved you up. He's still a good boy."
- **S7: too many codes.** The line under the field reads "Too many codes asked for." The button stays off and reads "Try again in m:ss", counting down. At zero it reads Continue again. Screen readers hear the wait once.
- **S8: couldn't send.** "We couldn't send your code. Try again in a minute." with Try again.
- **S9:** S1 on Light.

### The code (C1–C6, calls 7c, 8a, 9a, 23a)
- **Heading:** "Check your email" / "We sent a code to **[address]**. Change".
- **Six slots**, split 3–3 with a dash. They are one real field marked as a one-time code:
  - Paste anywhere fills it; spaces and dashes are ignored.
  - It submits itself on the 6th digit, and Enter works too.
  - There's no Continue button.
  - The help line reads "It works once, for 10 minutes."
- **C1b, autofill:** Safari's "From Mail" suggestion (iPhone: above the keyboard) fills all six and checks the code.
- **Mail button (call 23a):**
  - On the web, for gmail/outlook/icloud/proton/yahoo addresses only, "Open Gmail" (and so on) opens a search for the newest email from Moduo.
  - In the Mac app, "Open [default mail app]" shows for every address.
- **New code:** "Send a new code in m:ss" counts down, then becomes the link "Send a new code".
- **C3:** "Checking" shows inline and the rest of the card dims in place. On success the app opens; there's no "Signed in" screen.
- **C4, wrong code:** the slots clear, and the line reads "That code isn't right. Check the newest email from Moduo." No shake.
- **C5, expired code:** the code stays dimmed, the line reads "This code has expired.", and the primary button is "Send a new code".
- **C6, a new code sent:** the line reads "We sent a new code to **[address]**. The earlier one no longer works."

### Invite path (I1–I6, calls 19a, 26a)
Every invite is for one address (Mike, 2026-12-01). There's no shareable join link anywhere.
- **The context card** "[Workspace] / Invited by [inviter]" stays above every invite step.
- **I1, signed out:** "Join [workspace]" / "We'll email you a 6-digit code to join." The invited address is filled in, with the note "The invite was sent to this address." Once the field holds another address, the note becomes "This invite is for [address]. Another address won't join the workspace." (call 8b, 2026-12-08); an empty field shows neither.
- **I2:** the code card, the same as C1, mail button and timer included.
- **Then onboarding** You (O1) and What you'll run (team wording), and the person lands in that workspace. No trial starts (26a).
- **I3, signed in with an account:** "Join [workspace]?" / "You'll join as a [role], signed in as **[address]**." Not now, then Join.
- **I4, wrong address:** "This invite is for another address" / "[Inviter] invited **[a]**, and you're signed in as **[b]**." The buttons are "Sign in as [a]" and the link "Go to my workspaces".
- **I5, expired or withdrawn** (one screen for both): "This invite has expired / Ask [inviter] to send a new one." with the secondary button "Sign in to Moduo".
- **I6, already used:** "This invite has been used / It already brought someone into [workspace]. If that was you, sign in." with "Sign in to Moduo".

### Onboarding (O1–O6, calls 11, 15, 16, 24, 25, 28, 33, 34, 36, 40)
One 440 px card. A step bar counts the steps: 4 for two or a team, 3 for just me.
- **O1, You:** "What should we call you?" / "Your teammates see this on tasks, comments and messages." The photo button sits in line with the name field; only the name is required.
  - **O1b:** the button opens the system file picker, and dropping a photo on the card does the same. The card shows "Position your photo / Drag to move it. Zoom with the slider.": a circle crop, a zoom slider, then Cancel or Use photo.
  - **O1c:** the circle shows the photo. Clicking it opens Change photo and Remove photo.
  - A file that isn't a readable photo, or is over 10 MB, keeps O1 with "That file isn't a photo. Use a JPG, PNG or HEIC up to 10 MB." under the field.
  - The photo uploads on Continue.
- **O2, Who's it for:** "Who's it for? / You can change this later." Three tiles: Just me (For yourself), Two of us (You and one more), A team (Three or more). Then "Workspace name", filled with "[First name]'s workspace" until typed over.
- **O3, What you'll run:** "What will you run in Moduo? / Your Home is set up to match." Six tiles of one height, worded by the O2 answer (call 34 table), with the link "Something else" under the button.
- **O5, just me:** the last step is O3, with the button "Start using Moduo" and the trial line.
- **O4, Invite** (two or a team): "Invite your team" (for two: "Invite the other person") / "They'll get an email from Moduo with a link to [workspace]."
  - There's always one empty row: "Add another, or paste a list". Typing in it adds the next row, and a pasted list fills a row per address.
  - Past five rows the list scrolls inside the card (O4b).
  - The button reads "Send invites", or "Send [n] invites" once more than one is filled. The link "Later" sits under it.
  - The Team trial adds a seat per invite, up to 10 (call 33a).
- **The trial line**, on the last step (call 15a): "You're on Pro / Duo / Team for 14 days. No card needed." for a new trial, "You're on Free." when the trial was used before, nothing for founders.
- **O6** (call 40a): a person whose trial is used, back with no workspace, who picks Two of us or A team. The invite step is replaced by "Inviting needs Duo or Team / You've used your free trial, so this workspace is on Free, which is for one person. You can invite people after you pick a plan." with See plans and the link "Continue on my own".

### Hiding a tab (T1, call 29a)
- Right-click a module tab to get a menu with icons: Open in new window, Hide tab, Edit tabs.
- Hide tab removes the tab, and a toast reads "[Module] is hidden. Open it from search or any link." with Undo.
- Edit tabs opens the list in Settings. Home can't be hidden. Every tab is visible at the start.
- A hidden module, when opened, offers "Show in top bar".

### First-visit modals (M1, call 31a)
- A modal opens the first time a module is opened on purpose (its tab or ⌘ number), never on arrival from a link, search, notification or capture.
- It shows once per person per module, synced across devices. Skip or Esc ends it for good, and "Show me around" in Help reopens it.
- There are at most three highlights, each a clip set 6 px inside the modal, with dots plus Skip and Next.
- This spec builds the frame and the Calendar content as a still. The clips come with each module's rebuild.

### Agent connection (K1–K6, calls 21, 37–39)
- **The context card:** "[App] wants to connect to your Moduo / Asked from [domain]". The card reads "Choose what [App] can use" / "Signed in as **[address]**. To use another account, connect again from [App]." (call 17b, 2026-12-08: no Change link, since a sign-in belongs to the person who first opened it).
- **All workspaces / Pick workspaces** (PostHog's model).
  - **Pick:** a row per workspace with a checkbox and a level: Can view, Can edit, Custom, or No access.
  - **Custom:** None, View or Edit per module (the seven `MCP_KEY_MODULES`), each capped at what the person can do there.
  - **The default (37a):** only the workspace the person came from is ticked, at Can edit.
- **All workspaces (38b)** means the ones the person has now. The line reads "Covers [workspaces]. Workspaces you join later aren't included; add them in Settings."
- **Owner limits (K5, 39a):**
  - When the owner allows View only, the level is fixed at Can view, with the line "The owner allows View only".
  - When the owner has turned agents off, the row can't be ticked: "The owner has turned agents off".
- **More options** (call 41b): a quiet line under the workspaces opens how long the connection lasts (default 90 days) and whether it reads private channels you're in (default off).
- **The buttons:** Cancel, then Allow, with the note "Remove access any time in Settings, under Connected apps."
- **K4:** "[App] is connected / It can use [workspaces]. You can close this window." with Manage in Settings.
- **K6, the owner's Agents section in workspace settings:**
  - "Agents / Apps like Claude that people connect to [workspace]."
  - Three tiles: Allowed (Up to what each person can do), View only (Agents can read, not change), Off (No agents here). Allowed is the default.
  - "Connected now" lists each connection with the line "Connected by [person]", its level and Remove.
  - The note reads "Turning agents off pauses every connection here. They come back when you allow agents again."
- **When an agent reaches an uncovered workspace**, the connector answers that it isn't connected there.

## Edge cases

- **Uninvited address:** S5, never a red box. A waitlist join that fails keeps S5 with "We couldn't add you. Try again in a minute."
- **Rate limits:** too many codes → S7 with the server's wait; a send that fails → S8.
- **Wrong code:** C4; the slots clear and focus returns to slot 1. **Expired code:** C5. **A fourth wrong try**, if Auth locks the code: C5's wording with "Send a new code".
- **Paste** of "482 913", "482-913" or a whole sentence with the code: the six digits fill. Paste of fewer digits fills from the caret.
- **The person changes the address** with Change: back to S1 with the address kept in the field, and the countdown dropped for the new address.
- **Desktop window too narrow** (below 1024): not designed (desktop only, min 1024 × 700).
- **Invite read fails** (offline or server): I1 without the context card and with "Join Moduo", never a blank card.
- **Invite for another address** while signed in: I4. **Expired, withdrawn or used:** I5, I6.
- **Photo:** HEIC on a browser that can't decode it → the not-a-photo line. A file over 10 MB → the same line. Upload fails on Continue → onboarding continues, a toast "Your photo didn't upload. Add it in Settings." and the name is saved.
- **Onboarding left halfway:** the next sign-in returns to the first unanswered step with earlier answers kept (synced preferences).
- **Invites:** an address already in the workspace → its row shows "Already in [workspace]" and isn't sent. An invalid address → "Check this address". The Team trial at 10 seats → the empty row goes away and the line "The trial covers 10 people" shows.
- **Tobi bump:** a second press, or the same address on another device → S6d. The bump fails → the buttons stay with "Try again" in place of the line.
- **Agent consent:**
  - The person has one workspace: no All/Pick switch, only that row.
  - Every workspace is Off: Allow is off, with "No workspace here allows agents. Ask an owner."
  - A returning app: the rows pre-fill from its current grant.
  - The redirect from Auth is held until Allow (MCPO-4).
- **The owner turns agents Off** while connections exist: they pause and come back when the owner turns them on again. View only caps them, and doesn't delete them.
- **Hide tab:** the last visible module besides Home can be hidden, and Home stays. A hidden module's ⌘ number still opens it.
- **First-visit modal:** opened from a link → no modal. Both devices open at once → the synced flag means the second one never shows it again after sync.

## Acceptance criteria

- **AC1** — Every signed-out and onboarding screen uses one card: the Dialog's radius token, 24 px padding, 36 px controls, 6 px between a heading and its line, and 24 px between groups. Context cards share its radius; photos and clips sit 6 px inside with concentric corners. Cards start at the same top offset on every screen.
- **AC2** — Sign-in shows S1's copy and states S0–S9 as drawn. Notices sit in a context card, and the main card doesn't move when one appears.
- **AC3** — An uninvited address gets S5, where "Join the waitlist" adds it in one click and shows S6.
- **AC4** — Too many codes shows S7: the reason under the field and a countdown in the off button, which reads Continue at zero. A send failure shows S8.
- **AC5** — The code step shows six slots split 3–3 over one real field marked `one-time-code`. Paste (with spaces or dashes) and Safari's code suggestion fill all six. The 6th digit submits, and Enter does too.
- **AC6** — C1–C6 copy and states as drawn: address with Change, "It works once, for 10 minutes.", resend countdown then link, Checking inline, wrong code clears, expired keeps the code dimmed with "Send a new code", new code names the address.
- **AC7** — The mail button: on the web only for the five providers; Gmail opens a search for Moduo's newest email in that address's account, and Outlook, iCloud Mail, Proton Mail and Yahoo Mail open their inbox (Maciej, 2026-12-01). In the Mac app, "Open [default mail app]" for every address, named by the app's file name ("Open Spark Desktop"; Maciej, 2026-12-01).
- **AC8** — Signed out, an invite link shows I1 with the workspace and inviter in a context card, the invited address filled, and the code on the same card (I2). After the code: You, then What you'll run (team wording), then that workspace. No trial starts.
- **AC9** — Signed in, an invite shows I3 with the role; a different address shows I4; expired or withdrawn shows I5; used shows I6.
- **AC10** — O1 asks the name; the photo button opens the file picker, then O1b's crop, then O1c; Remove clears it; the photo uploads on Continue.
- **AC11** — O2 records who it's for and names the workspace; O3 shows six equal tiles worded by O2 plus "Something else", and stores the role; just me finishes on O3 (O5).
- **AC12** — The last step's trial line follows the plan: Pro / Duo / Team for 14 days for a new trial, "You're on Free." after a used trial, none for founders.
- **AC13** — O4 always has one empty row; typing adds a row, paste fills a row per address, past five rows the list scrolls; the button counts the invites; "Later" skips. There's no copy-link control.
- **AC14** — A person whose trial was used and who picks Two of us or A team sees O6 in place of O4.
- **AC15** — Waitlist: "Look at Mike's dog" opens S6b; "Good boy" moves the address up 10 places once; S6c then, S6d on any later visit.
- **AC16** — T1: right-click a tab → Hide tab hides it with an Undo toast; Edit tabs opens the list in Settings; Home can't be hidden; a hidden module offers "Show in top bar".
- **AC17** — The first-visit modal opens once per person per module, only when the module is opened on purpose, and closes for good with Skip or Esc; Help → "Show me around" reopens it.
- **AC18** — K1–K3: All workspaces or Pick workspaces, a level per workspace (Can view, Can edit, Custom, No access) with Custom per module, capped at the person's own access; the workspace the person came from opens ticked at Can edit; All covers today's workspaces and says so.
- **AC19** — K5: View only fixes that workspace at Can view; Off makes it unselectable; each with its line.
- **AC20** — One Allow creates one connection covering every ticked workspace at its level; the connector reaches each of them, and answers "not connected to this workspace" for any other. The Auth redirect is still held until Allow.
- **AC21** — K6: owners (and admins) set Allowed, View only or Off; Off pauses every connection in that workspace and On brings them back; View only caps them; the list shows each connection, who connected it and Remove.
- **AC22** — Signed-out screens render on Dark, or the surface this device last used, and change to Light without component changes once TH-3 ships.
- **AC23** — Every new string matches round-4's copy table; no "please", "just", "simply", "successfully" or "·" in UI copy.
- **AC24** — In Settings → Connected apps a person can add one of their workspaces to an existing connection, or remove one, each with its level (K3's "add them in Settings").

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `apps/app/src/components/auth/auth-card.test.tsx` · "card, context card and media inset use the tokens" | AC1 | The card, context card and photo slot read their radius and padding from tokens, and the photo's radius is the card's minus its inset. |
| Playwright `e2e/tests/visual/auth-onboarding.spec.ts` · each frame | AC1, AC2, AC22 | Screenshots of S1–S9, C1–C6, I1–I6, O1–O6, K1–K6 compared against round-4's frames at 720-wide crops. |
| `apps/app/src/components/auth/email-auth-panel.test.tsx` · "notices sit above the card" | AC2 | Each of the five notices renders in a context card and the main card keeps its position. |
| `email-auth-panel.test.tsx` · "uninvited address joins the waitlist" | AC3 | The refusal shows S5, and Join the waitlist calls `waitlist-join` with the typed address, then shows S6. |
| `email-auth-panel.test.tsx` · "rate limit counts down in the button" | AC4 | The button is off, reads "Try again in m:ss", ticks, and reads Continue at zero; the reason line stays. |
| `apps/app/src/components/ui/code-input.test.tsx` · "paste, autofill, submit" | AC5 | The field is `autocomplete="one-time-code"`, numeric, six long; pasting "482 913" or "482-913" fills six slots and fires submit once. |
| `email-auth-panel.test.tsx` · "code states" | AC6 | Wrong code clears and focuses slot 1 with the right line; expired keeps the digits dimmed with Send a new code; resend counts down then becomes a link. |
| `apps/app/src/features/auth/mail-app.test.ts` · "provider buttons" | AC7 | gmail.com → Open Gmail with the search URL; a custom domain → none on the web; the desktop path asks the native command. |
| `apps/app/src/routes/pages/join-page.test.tsx` · "signed-out invite is one page" | AC8 | The context card shows workspace and inviter, the address is filled, the code step is on the same card, and no trial call is made. |
| `join-page.test.tsx` · "signed-in invite states" | AC9 | I3 shows the role; another address shows I4; expired/withdrawn shows I5; used shows I6. |
| `apps/app/src/features/onboarding/photo-step.test.tsx` · "pick, crop, remove, upload on continue" | AC10 | A picked file opens the crop; Use photo shows it; Remove clears it; nothing uploads until Continue; a 12 MB file shows the not-a-photo line. |
| `apps/app/src/features/onboarding/onboarding-flow.test.tsx` · "steps follow the answers" | AC11, AC14 | Just me → 3 steps ending "Start using Moduo"; two or team → 4 steps with Invite; trial used + team → O6. Tile wording follows O2. |
| `onboarding-flow.test.tsx` · "trial line" | AC12 | New trial per answer, used trial, founder → the three lines. |
| `apps/app/src/features/onboarding/invite-step.test.tsx` · "rows grow, paste splits, count" | AC13 | Typing in the empty row adds one; pasting three addresses fills three rows; the button reads Send 3 invites; no copy-link control exists. |
| `apps/app/src/components/auth/tobi.test.tsx` · "one bump per address" | AC15 | Good boy calls the bump once and shows S6c; a repeat answer shows S6d. |
| `apps/app/src/components/app/app-chrome.test.tsx` · "hide a tab" | AC16 | The tab menu hides a module with Undo; Home has no Hide; the hidden module's page offers Show in top bar. |
| `apps/app/src/features/first-visit/first-visit.test.ts` · "opens once, on purpose" | AC17 | Opened by tab → modal once; opened from a link → none; Skip writes the synced flag; Help reopens. |
| `apps/app/src/features/settings/oauth-consent.test.ts` · "multi-workspace choices" | AC18, AC19 | Default ticks the origin workspace at Can edit; All lists today's workspaces; levels cap at the person's access; View only fixes Can view; Off disables. |
| `supabase/tests` pgTAP · "one grant, several workspaces" (AO-S4) | AC20 | Approving with two workspaces creates one connection with two scoped rows; the connector's lookup returns "not connected" for a third. |
| `supabase/tests` pgTAP · "agent policy" (AO-S5) | AC21 | Off blocks every connector call in that workspace and On restores it; View only refuses writes; only owners and admins can change it. |
| `apps/app/src/features/settings/sections/connected-apps.test.tsx` · "add a workspace" | AC24 | Adding a workspace to Claude's connection asks for its level and calls the update; removing one drops only that workspace. |
| `apps/app/src/features/settings/sections/agents-section.test.tsx` · "owner controls" | AC21 | The tiles change the policy; the list shows connections with who connected them; Remove revokes one. |
| `apps/app/src/features/onboarding/copy.test.ts` · "no banned words" (new) | AC23 | Every string in the auth, onboarding, join and consent copy modules is free of please, just, simply, successfully and "·". |

## Assumptions & technical decisions

All are agent's choices unless noted; the product calls are Maciej's (REPLAN calls 1–40).

- **The card is a primitive, `components/auth/auth-card.tsx`** (`AuthCard`, `ContextCard`, `CardMedia`), built from the Dialog's tokens (`--radius-xl`, the spacing scale), not pixel values, so the sharp and round themes carry through. A new token `--inset-media` (6 px) goes in `tokens.css`. Rejected: styling each page (round 3's drift).
- **The code field: add `input-otp` through shadcn's `InputOTP`** as `components/ui/code-input.tsx`. One real input with `autocomplete="one-time-code"`, `inputmode="numeric"`, `pattern="\d{6}"` and `maxlength=6`, drawn as slots. Rejected: hand-rolling it (paste, selection, autofill and IME edge cases are what the library exists for). It's MIT, small, and the pattern shadcn uses.
- **The mail button:** the web picks by the address's domain from a fixed table. The Mac app adds a Tauri command, `default_mail_app`, that reads the `mailto:` handler's name and opens it (`.claude/rules/desktop-rust.md`). Rejected: `mailto:` on the web, which opens a blank message. Decided by Maciej, 2026-12-01: only Gmail has a documented search link, so the other four open their inbox; the Mac button uses the app's file name, as Finder and the Dock show it.
- **A failed code check** (offline, Auth down; not drawn): the code stays in the slots, the line reads "We couldn't check your code. Try again in a minute.", and Enter retries (Maciej, 2026-12-01).
- **Profile photo:** the crop runs in the browser and exports a 512 × 512 JPEG, uploaded with the existing `uploadProfileAvatar` (`features/branding/upload-image.ts:45`, bucket `avatars`, 4 MB cap holds after the crop). The picker accepts JPG, PNG, WebP, GIF and HEIC up to 10 MB before cropping; HEIC works where the webview decodes it (Safari and the Mac app). No server change. Rejected: uploading the original.
- **Onboarding answers:** who it's for (`solo | duo | team`, new key `madeFor`) joins the role in the existing synced `tasks_onboarding` domain (`TasksOnboardingPrefs`, `apps/app/src/lib/preferences.ts:221`). `TASKS_ROLES` (`vocabularies.ts:1604`) gains `personal` and drops `pm`, with old `pm` normalized to `founder`. It's JSON only with no Postgres CHECK (its comment at `vocabularies.ts:1596`), so no migration. Tasks' welcome stops asking the role (call 12a) and reads it. The trial plan comes from the answer through `start-trial` (AO-S1).
- **Waitlist from the app:** `waitlist-join` was built for the landing page (Origin allowlist at `supabase/functions/waitlist-join/index.ts:33`, honeypot and time-on-page). AO-2 adds the app's origins (app.moduo.app, the Tauri origin, local dev) and sends its fields. Deploying the function asks first (AGENTS.md rule 11).
- **Invite rows:** the client splits pasted text on commas, spaces and new lines and checks each address. Sending reuses today's invite call per address; no shareable link exists or is added (Mike, 2026-12-01).
- **Waitlist:** Tobi is a state of `/auth`, not a route (AGENTS.md rule 7). The photo ships as WebP and JPEG at 1× and 2×, from `.design/auth-onboarding/assets/tobi-card.jpg`.
- **Hidden tabs:** `hiddenModules: ModuleId[]` in the synced `preferences` domain (opaque jsonb, `apps/app/src/lib/preferences.ts:12`; no migration). Not the appearance `tabs` field, which is per-device; the top bar and the ⌘ keys read it. Rejected: a per-workspace setting (call 29 is per person).
- **First-visit modals:** generalize Tasks' welcome (`features/tasks/ui/use-tasks-welcome.ts`) into `features/first-visit/`, a registry of module, highlights and flag. Flags live in the synced `preferences` domain (`firstVisit: Record<ModuleId, string>`), and Tasks' existing `welcomeSeenAt` maps onto its entry. Tasks moves onto it.
- **Agent connection (needs AO-S4 and AO-S5):**
  - The consent page keeps MCPO-4's reading path and holds Auth's redirect until Allow (`docs/decisions/mcp.md:15`).
  - **Expiry and private channels (call 41b, Maciej 2026-12-01):** a quiet "More options" line under the workspaces on K1–K3 opens both, set to today's defaults: the connection lasts 90 days (`DEFAULT_KEY_EXPIRY`), and private channels are off. Both reuse `KeyExpiryField` and today's private-channels switch, with the same wording. Settings → Connected apps can change them later.
  - Replacing a duplicate connection (MCPO-5) stays as a line under the workspaces when the app already has one.
- **Agent policy vocabulary** `allowed | view_only | off` lives once in `@contracts` with a matching CHECK (AGENTS.md rule 4). It's a column on `workspaces` from AO-S5's migration, default `allowed`.
- **Placement of K6** is a section in workspace settings today. Settings v2 (#1) may move it.
- **Trial per answer (AO-S1; agent's choices, confirmed for building, revisitable):**
  - **The plan:** `start-trial` takes `{ madeFor }` and picks the plan itself (solo → Pro, duo → Duo, team → Team at quantity 3). It never takes a plan or seats from the caller. An empty body is today's first-sign-in call and reads as solo. Rejected: the client sending a plan, because then any client could ask for Team.
  - **Joiners (26a):** the server starts nothing for a person who owns no live workspace, whatever the body says. The app's first-sign-in latch no longer sticks on that answer, so a joiner who later makes a workspace gets their trial on a later load. Rejected: a flag stored at invite acceptance, which goes stale if they make a workspace later.
  - **Team trial seats (33a):** derived in SQL, not stored. A Team trial (Stripe metadata `source = auto_trial`, still trialing) caps the workspace at 10 people. The reported seat count is `max(3, min(10, people + open invites))`, so it starts at 3 and grows by one per invite. The Stripe quantity stays 3 during the trial. Checkout's switch sets the seats someone picks, but adding a card in the Billing Portal on the same plan converts at 3. Setting the seats at conversion is Pricing v2's (Mike). Rejected: changing the Stripe quantity per invite, because an invite is a table insert and can't call Stripe.
  - **Members read only (27b):** `workspaces.team_plan_since` is stamped the first time a workspace's owner is on Duo or Team (trial or paid), from the plan itself, so a plan switched in place still counts. It stays with the workspace through a hand-off and never clears. The server owns it, and a client's write is ignored. While a workspace has it and its owner is on Free or Pro, every member except the owner reads as a viewer in `perm_members_resolve`: view permissions only, and the role text `viewer`. So every check on `workspace_members.perms` or `.role` follows (the ops, `perm_enforce_write`, RLS, agent keys, the email lane, the app's gates). The member's own role (`role_id`) is kept and comes back. A dated plan grant on the workspace (TX-9b's `plan_grant_effective_tier`, read the way chat reads it) keeps the plan on. A change of the owner's plan, or of the owner, re-resolves the members both ways. TX-9b must call `plan__reresolve_members` when a grant starts and when it ends, its expiry included. Picking Pro keeps members read only, because Pro is one person. Picking Duo, Team or founders gives writing back. Workspaces that never had Duo or Team are unchanged. Rejected: "owner on Free with members", which would also lock workspaces from before Pricing v2; and a stamp on the person, which a hand-off would carry away.
  - **The plan read:** `billing_plan_state(workspace)` is a definer function that answers for the caller only. Its workspace facts come only to a member. Its states are `PLAN_STATES` in `@contracts`, with no column and so no CHECK; a drift test checks the SQL. `start-trial`'s own answer carries the state too, because the Stripe mirror lags by seconds.
  - **Tests:** pgTAP-style SQL tests for the database rules and rstest for the function's pure half. The Stripe call itself isn't exercised locally.

## Execution blocks

Client blocks end with `bun run verify`, the validator, and before/after screenshots against the round-4 frames they build. AO-S blocks are Mike's: he confirms or reshapes them before they're claimed. After `queue:import`, set AO-S1 to AO-S5 to Backlog and assign them to Mike in Moduo, so `bun run queue next` never hands one to a build session.

Interim states while server blocks are pending: after AO-4 and AO-5, Two of us and A team end on O3 like Just me (no invite step) until AO-6; the trial line shows the plan the server actually started.

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| 1 | **AO-1** Card and code primitives | `AuthCard`, `ContextCard`, `CardMedia`, `--inset-media`; `CodeInput` on `input-otp`; Storybook for both | AC1, AC5 | — |
| 2 | **AO-2** Sign-in screens | S0–S9 on the card except Tobi; notices as context cards; S5 waitlist join and S6 (the dog link waits for AO-8); `waitlist-join` accepts the app's origins; S7 countdown in the button; copy | AC2, AC3, AC4, AC22, AC23 | AO-1 |
| 3 | **AO-3** Code step | C1–C6, C1b on `CodeInput`; mail button (web table, Tauri `default_mail_app`) | AC5, AC6, AC7 | AO-1 |
| 4 | **AO-4** You, with photo | O1, O1b, O1c; step bar; name saved, photo upload on Continue | AC10 | AO-1 |
| 5 | **AO-5** Who it's for and What you'll run | O2, O3, O5; answers in synced prefs; `TASKS_ROLES` change; workspace creation; trial line from the plan the server reports (Pro until AO-S1 lands) | AC11, AC12 | AO-4 |
| 6 | **AO-6** Invite step | O4, O4b, O6; rows, paste, count, seats line | AC13, AC14 | AO-5, AO-S1 |
| 7 | **AO-7** Invite path | I1–I6 on the card; one-page code; joiner onboarding | AC8, AC9 | AO-3, AO-5, AO-S2 |
| 8 | **AO-8** Tobi | The "Look at Mike's dog" link and S6b–S6d with the photo and the bump | AC15 | AO-2, AO-S3 |
| 9 | **AO-9** Hide a tab | T1: tab menu, Undo toast, Settings list, Show in top bar | AC16 | — |
| 10 | **AO-10** First-visit modal frame | M1 registry and modal; Tasks moved onto it; Calendar still | AC17 | AO-1 |
| 11 | **AO-11** Agent consent | K1–K5 on the card; multi-workspace choices; held redirect; More options for expiry and private channels (call 41b) | AC18, AC19, AC20 | AO-1, AO-S4, AO-S5 |
| 12 | **AO-12** Owner's agent controls | K6 section; Connected apps by workspace, with adding a workspace to a connection | AC21, AC24 | AO-S4, AO-S5 |
| 13 | **AO-S1** Trial per answer (Mike) | `start-trial` takes plan and seats; joiners skip; lapsed members read-only; Team seats grow per invite to 10 | AC12, AC14 | — |
| 14 | **AO-S2** Invite preview read (Mike) | Read of an invite's workspace, inviter, role and state before accepting | AC8, AC9 | — |
| 15 | **AO-S3** Waitlist bump (Mike) | One-time move up 10 places per address | AC15 | — |
| 16 | **AO-S4** One grant, several workspaces (Mike) | Connection across workspaces with levels per workspace; adding or removing a workspace later; connector workspace choice; "not connected" answer | AC20, AC24 | — |
| 17 | **AO-S5** Agent policy (Mike) | `workspaces.agent_policy` + CHECK; enforced on every connector call; owner list and revoke | AC19, AC21 | — |

## Block briefs

### AO-1 · Card and code primitives

- **Goal:** the one card every signed-out and first-run screen uses, plus the six-slot code field, both in Storybook.
- **Acceptance criteria:**
  - AC1: one card everywhere: the Dialog's radius token, 24 px padding, 36 px controls, 6 px between a heading and its line, and 24 px between groups. Context cards share its radius; photos and clips sit 6 px inside with concentric corners; cards start at the same top offset.
  - AC5: six slots split 3–3 over one real field marked `one-time-code`. Paste (spaces or dashes) and Safari's suggestion fill all six; the 6th digit submits, and Enter too.
- **Tests:** `components/auth/auth-card.test.tsx` · "card, context card and media inset use the tokens"; `components/ui/code-input.test.tsx` · "paste, autofill, submit".
- **Start here:**
  - `apps/app/src/components/ui/dialog.tsx:31` (the Dialog's classes to match).
  - `apps/app/src/styles/tokens.css:820` (radius tokens; add `--inset-media`).
  - shadcn `input-otp` docs; frames S1, C1, S6b in `.design/auth-onboarding/prototypes/round-4.html`.
- **Decisions that apply:** spec Assumptions "The card is a primitive" and "The code field"; AGENTS.md rule 3 (tokens only, primitives wrap shadcn).
- **Traps:**
  - No raw hex or arbitrary Tailwind values (lint).
  - `controls` lint holds icon 12/14/16 and font 14/14/16.
  - The media radius must be `calc(card radius − inset)` so the sharp theme gives 0.
- **Not in this block:** any page.

### AO-2 · Sign-in screens

- **Goal:** `/auth` rebuilt on the card: S0–S9 except Tobi, with notices in context cards and the waitlist join from the app. S6 ships without the dog link until AO-8.
- **Acceptance criteria:**
  - AC2: S1's copy and states S0–S9 as drawn; notices in a context card; the main card doesn't move.
  - AC3: an uninvited address gets S5; "Join the waitlist" adds it in one click and shows S6.
  - AC4: S7 shows the reason under the field and a countdown in the off button, Continue at zero; S8 on send failure.
  - AC22: Dark or the device's last surface; Light via tokens later.
  - AC23: copy table; no banned words or "·".
- **Tests:** `email-auth-panel.test.tsx` · "notices sit above the card", "uninvited address joins the waitlist", "rate limit counts down in the button"; the visual spec for S frames.
- **Start here:**
  - `apps/app/src/components/auth/email-auth-panel.tsx:50`, with its countdown at `:124`.
  - `apps/app/src/components/auth/otp-send-error.ts` (refusal mapping).
  - `apps/app/src/routes/pages/auth-page.tsx`.
  - `supabase/functions/waitlist-join/index.ts:33` (add the app's origins; send its honeypot and time fields; deploy asks first); frames S0–S9.
- **Decisions that apply:** REPLAN calls 3a, 4a, 5b, 10a, 32c; S7 countdown (REPLAN §13).
- **Traps:**
  - Announce the wait once (`aria-live` polite on start), not every second.
  - `preWorkspace()` scoping for pre-workspace routes (`tokens.test.ts`).
- **Not in this block:** the code step (AO-3), the dog link and S6b–S6d (AO-8).

### AO-3 · Code step

- **Goal:** C1–C6 and C1b on `CodeInput`, with the mail button.
- **Acceptance criteria:**
  - AC5: as AO-1, wired to verify.
  - AC6: address with Change; "It works once, for 10 minutes."; resend countdown then link; Checking inline; wrong code clears; expired keeps the code dimmed with "Send a new code"; new code names the address.
  - AC7: web buttons only for gmail, outlook, icloud, proton and yahoo; Gmail opens a search for Moduo's newest email, the others their inbox; the Mac app shows "Open [default mail app]" for every address, by the app's file name.
- **Tests:** `email-auth-panel.test.tsx` · "code states"; `features/auth/mail-app.test.ts` · "provider buttons".
- **Start here:**
  - `email-auth-panel.tsx:373` and `:527` (today's field, already `one-time-code`).
  - `OTP_RESEND_SECONDS` and `OTP_VALID_MINUTES` imports at `:20`.
  - `apps/desktop/src-tauri/src/commands/` for the new command.
- **Decisions that apply:** calls 7c, 8a, 9a, 23a; Assumptions "The mail button".
- **Traps:**
  - `.claude/rules/desktop-rust.md`: `bun run verify` covers no Rust, so run cargo checks.
  - Auth's raw error text must never show.
- **Not in this block:** the invite variant (AO-7).

### AO-4 · You, with photo

- **Goal:** onboarding's first step on the card, with the name and the photo pick, crop and upload.
- **Acceptance criteria:** AC10: O1 asks the name; the photo button opens the file picker, then O1b's crop, then O1c; Remove clears it; the photo uploads on Continue.
- **Tests:** `features/onboarding/photo-step.test.tsx` · "pick, crop, remove, upload on continue".
- **Start here:**
  - `apps/app/src/routes/pages/onboarding-page.tsx:23`.
  - `features/branding/upload-image.ts:45` (`uploadProfileAvatar`).
  - `features/branding/image-asset.ts:6` (4 MB cap; the crop output fits).
  - `features/profile/profile-storage`; frames O1, O1b, O1c.
- **Decisions that apply:** Assumptions "Profile photo"; call 36a (single card, step bar).
- **Traps:**
  - Never upload before Continue.
  - Hand HEIC that can't be decoded to the not-a-photo line, not an exception.
  - Flash nothing on the crop when zooming.
- **Not in this block:** steps 2–4. Until AO-5 lands, O1 is followed by today's workspace-name card, unchanged.

### AO-5 · Who it's for and What you'll run

- **Goal:** O2, O3, O5 with the answers stored, the workspace created and the trial line.
- **Acceptance criteria:**
  - AC11: O2 records who it's for and names the workspace; O3 shows six equal tiles worded by O2 plus "Something else" and stores the role; just me finishes on O3.
  - AC12: the trial line follows the plan: Pro, Duo or Team for 14 days; "You're on Free." after a used trial; none for founders.
- **Tests:** `features/onboarding/onboarding-flow.test.tsx` · "steps follow the answers", "trial line".
- **Start here:**
  - `onboarding-page.tsx`.
  - `apps/app/src/lib/preferences.ts:221` (`TasksOnboardingPrefs`; add `madeFor`).
  - `vocabularies.ts:1604` (`TASKS_ROLES`), `features/tasks/onboarding.ts` (`ROLE_DEFAULTS`, add `personal`).
  - `features/tasks/ui/tasks-welcome-dialog.tsx:129` (stops asking the role).
  - `drift-gates.test.ts:539` (starter templates).
  - `supabase/functions/start-trial`; REPLAN call 34 table; frames O2, O3, O5.
- **Decisions that apply:** calls 11, 15a, 24a, 25a, 28a, 34a; Assumptions "Onboarding answers".
- **Traps:**
  - `pm` answers normalize to `founder`.
  - Never start a trial for a joiner.
  - The tile height must match whether or not a line wraps.
- **Not in this block:** the invite step (AO-6); until it lands, Two of us and A team end on O3. Home's layout (#8 reads the answers).

### AO-6 · Invite step

- **Goal:** O4, O4b and O6.
- **Acceptance criteria:**
  - AC13: there's always one empty row; typing adds a row and paste fills a row per address; past five rows the list scrolls; the button counts; "Later" skips; no copy-link control.
  - AC14: a used trial plus Two of us or A team shows O6 instead of O4.
- **Tests:** `features/onboarding/invite-step.test.tsx` · "rows grow, paste splits, count"; `onboarding-flow.test.tsx` · O6 case.
- **Start here:** today's invite call in `features/settings/sections/workspace-section.tsx`; frames O4, O4b, O6.
- **Decisions that apply:** calls 16a, 33a, 40a; invites are per address (Mike, 2026-12-01).
- **Traps:** the seat limit comes from the server (AO-S1), not a client constant.
- **Not in this block:** the invitee's side (AO-7).

### AO-7 · Invite path

- **Goal:** I1–I6 on the card with the invite's names, the one-page code and the joiner's onboarding.
- **Acceptance criteria:**
  - AC8: signed out, I1 shows workspace and inviter in the context card, the address filled, and the code on the same card. After the code: You, then What you'll run (team wording), then that workspace; no trial.
  - AC9: signed in, I3 shows the role; another address shows I4; expired or withdrawn shows I5; used shows I6.
- **Tests:** `routes/pages/join-page.test.tsx` · "signed-out invite is one page", "signed-in invite states".
- **Start here:**
  - `apps/app/src/routes/pages/join-page.tsx`.
  - `features/workspaces/invite-join.ts:13` (pending join), and its `:60` mismatch copy.
  - AO-S2's read; frames I1–I6.
- **Decisions that apply:** calls 19a, 26a; REPLAN §13 I3 copy.
- **Traps:** if the read fails, show I1 without the context card, never blank.
- **Not in this block:** the trial logic (AO-S1).

### AO-8 · Tobi

- **Goal:** S6's "Look at Mike's dog" link and S6b–S6d with his photo and the one-time bump.
- **Acceptance criteria:** AC15: "Look at Mike's dog" opens S6b; Good boy moves the address up 10 places once; S6c then, S6d on later visits.
- **Tests:** `components/auth/tobi.test.tsx` · "one bump per address".
- **Start here:**
  - `.design/auth-onboarding/assets/tobi-card.jpg` (ship WebP and JPEG at 1× and 2×; alt "Tobi, a golden cocker spaniel, on a forest path").
  - AO-S3's call; frames S6b–S6d.
- **Decisions that apply:** call 35a; REPLAN §13 photo note (280 px slot).
- **Traps:** a state of `/auth`, not a route; the line replaces the buttons at the same height.
- **Not in this block:** the waitlist ranking itself.
- **Built (2026-12-01, `t/maciej/ao-8-tobi`):**
  - **Where:** `components/auth/tobi.tsx` holds S6 (`OnListStep`, now with the link) and S6b–S6d (`TobiStep`). `sign-in-steps.tsx` re-exports `OnListStep`, so `email-auth-panel.tsx` (at its 32 KB ratchet) is unchanged.
  - **Photo:** `apps/app/public/auth/tobi@{1x,2x}.{webp,jpg}` from `assets/tobi-card.jpg`, in a `<picture>` 280 px high (`h-70`), preloaded while S6 is up.
  - **The press:** either Good boy asks once (a ref guard; the buttons are `aria-disabled`, not disabled, so focus stays), and the pressed one shows the wait orb as S5's Join does. The answer's line keeps the buttons' height (`min-h-(--auth-ctrl-h)`) and takes focus.
  - **Later visits:** a SHA-256 digest of the address (never the address) is kept in `localStorage` (`moduo:auth:tobi-bumped`, last 20) after "first" or "already". S6b opens on S6d with no call; on another device S6d shows after the press. Agent's choice · why: a signed-out device shouldn't hold readable waitlist emails · rejected: storing the address.
  - **A failed ask:** both buttons stay and read "Try again", with no failure line (Maciej, 2026-12-01: keeps the card at one height; rejected: a line under the buttons in the S5 style).
- **Tests:** `components/auth/tobi.test.tsx` · "one bump per address" and 6 more; `email-auth-panel.test.tsx` · the S6 link opens S6b in the panel; stories `Components/auth/tobi`.

### AO-9 · Hide a tab

- **Goal:** T1's tab menu, hidden tabs per person, and the Settings list.
- **Acceptance criteria:** AC16: right-click a tab → Hide tab hides it with an Undo toast; Edit tabs opens the list in Settings; Home can't be hidden; a hidden module offers "Show in top bar".
- **Tests:** `components/app/app-chrome.test.tsx` · "hide a tab".
- **Start here:** `apps/app/src/components/app/app-chrome.tsx` and `app-chrome-constants.ts`; `apps/app/src/lib/preferences.ts:12` (synced `preferences` domain; add `hiddenModules`); frame T1.
- **Decisions that apply:** call 29a; Assumptions "Hidden tabs".
- **Traps:**
  - The top bar is shared with #7 (nav): touch only the tab menu.
  - 3×3 layout rules: no new strips.
- **Not in this block:** the Getting started item for hiding (#8).

### AO-10 · First-visit modal frame

- **Goal:** one first-visit modal for every module, with Tasks moved onto it and Calendar's content as a still.
- **Acceptance criteria:** AC17: once per person per module, only when opened on purpose; Skip or Esc ends it for good; Help → "Show me around" reopens it.
- **Tests:** `features/first-visit/first-visit.test.ts` · "opens once, on purpose".
- **Start here:** `features/tasks/ui/use-tasks-welcome.ts`, `tasks-welcome-dialog`; `components/app/help-menu.tsx`; `apps/app/src/lib/preferences.ts:12` (add `firstVisit`) and `:221` (`welcomeSeenAt` maps onto Tasks' entry); frame M1.
- **Decisions that apply:** calls 18, 31a.
- **Traps:**
  - Arrival from a link, search, notification or capture must not open it.
  - The clip sits 6 px inside (`CardMedia`).
- **Not in this block:** recording clips (each module's rebuild).

### AO-11 · Agent consent

- **Goal:** `/oauth/consent` rebuilt as K1–K5 for several workspaces.
- **Acceptance criteria:**
  - AC18: All or Pick workspaces; a level per workspace (Can view, Can edit, Custom, No access) with Custom per module, capped at the person's access; the origin workspace opens ticked at Can edit; All covers today's workspaces and says so.
  - AC19: View only fixes Can view; Off disables; each has its line.
  - AC20: one Allow, one connection across the ticked workspaces; the redirect is held until Allow.
  - Call 41b: a quiet "More options" line under the workspaces opens expiry (default 90 days) and private channels (default off), reusing `KeyExpiryField` and today's switch.
- **Tests:** `features/settings/oauth-consent.test.ts` · "multi-workspace choices".
- **Start here:**
  - `routes/pages/oauth-consent-page.tsx`.
  - `features/settings/oauth-consent.ts`.
  - `sections/key-scope-fields.tsx`, `api-keys.ts`.
  - `docs/decisions/mcp.md:15`, `:7`, `:17`; frames K1–K5.
- **Decisions that apply:** calls 21a, 37a, 38b, 39a; Assumptions "Agent connection".
- **Traps:**
  - Auth approves a returning app on read (`docs/gotchas/supabase.md`): hold the redirect.
  - The domain via `agreedDomain`.
  - A returning app sends its current levels for an Off or View-only workspace it already reaches, even though the row can't be ticked or raised: the Approve ends any workspace it leaves out, while restating levels keeps the connection paused there (AO-S5).
- **Not in this block:** K6 (AO-12).
- **Built (2026-12-01, `t/maciej/ao-11-agent-consent`, draft PR #1110, stacked on AO-S5 and AO-S4; decision in [docs/decisions/mcp.md](../docs/decisions/mcp.md), "AO-11"):**
  - **Screen:** `routes/pages/oauth-consent-page.tsx` on `AuthStack` + `ContextCard` + `AuthCard` (lg). The rules are in `features/settings/consent-workspaces.ts` (rows, levels, caps, the Allow list, its lines and blockers), the list, K2's modules, K3's level and More options in `features/settings/consent/`. Screenshots against K1–K5 are in the notes folder (`ao-11-screens`).
  - **Allow:** `connectOAuthApp` now calls `workspace_api_keys_connect_oauth_grant` with one entry per workspace. A returning app (its own connection, or the one a ticked replacement ends) starts from what it reaches; a workspace where agents are paused is restated at its stored levels.
  - **Tests:** `features/settings/oauth-consent.test.ts` "multi-workspace choices (AO-11)" (AC18, AC19, the AC20 payload); `routes/pages/oauth-consent-page.test.tsx` (AC18–AC20 on the page, the held redirect, call 41b); `lib/runtime.web.oauth-connections.test.ts` (the grant call and the reads).

### AO-12 · Owner's agent controls

- **Goal:** K6 in workspace settings, and Connected apps listed by workspace, where a person adds or removes a workspace on a connection.
- **Acceptance criteria:**
  - AC21: owners and admins set Allowed, View only or Off; Off pauses and On restores; View only caps; the list shows each connection, who connected it and Remove.
  - AC24: in Connected apps a person adds one of their workspaces to an existing connection, or removes one, each with its level.
- **Tests:** `features/settings/sections/agents-section.test.tsx` · "owner controls"; `connected-apps.test.tsx` · "add a workspace".
- **Start here:** `features/settings/sections/workspace-section.tsx`, `api-keys-section.tsx`; frame K6.
- **Decisions that apply:** call 39a and its agent's choices (REPLAN §12).
- **Traps:** placement is a seam with Settings v2 (#1).
- **Not in this block:** server enforcement (AO-S5) and the grant update itself (AO-S4).
- **Built (2026-12-01, `t/maciej/ao-12-agent-controls`, stacked on AO-S5; decision in [docs/decisions/mcp.md](../docs/decisions/mcp.md), "AO-12"):**
  - **K6** is a card in Workspace settings (`sections/agents-section.tsx`), shown only to owners and admins: the three tiles, "Connected now" with "Connected by", a level menu that only lowers someone else's connection, Remove with a confirm, and the pause note.
  - **Connected apps** is the first group in Settings → API keys (`sections/connected-apps.tsx`, `connection-card.tsx`), shown whatever the person's role: each connection lists its workspaces with Can edit, Can view or Custom and Remove, "Add a workspace" (asks the level), private channels and Disconnect (every workspace). The anchor is `data-settings-sub="connected-apps"` in section `apikeys`, for AO-11's "Manage in Settings".
  - **Data:** `runtime.agentAccess` (`lib/runtime.web.agent-access.ts`) wraps AO-S4's and AO-S5's calls; API keys' Disconnect on my own connection now ends it everywhere.
  - **Tests:** `sections/agents-section.test.tsx` "owner controls" (AC21); `sections/connected-apps.test.tsx` "add a workspace" (AC24); `features/settings/connected-apps.test.ts`; `lib/runtime.web.agent-access.test.ts`.

### AO-S1 · Trial per answer (Mike)

- **Goal:** the trial follows who it's for.
- **Acceptance criteria:** AC12, AC14. Mike OK'd calls 25a, 26a, 27b and 33a on 2026-11-29:
  - Pro for just me, Duo for two, Team for a team, all 14 days with no card.
  - Joiners don't start a trial until they create their own workspace.
  - Members of an unpaid Duo or Team trial read only until a plan is picked.
  - A Team trial starts at 3 seats and gains one per invite, up to 10.
- **Tests (built 2026-12-01, `t/maciej/ao-s1-trial-per-answer`):** both kinds.
  - `supabase/tests/trial_per_answer.test.sql` (`bun run db:test trial_per_answer`) covers the database side. Plans come from Stripe mirror rows through the real sync trigger. It checks:
    - Team trial seats: 3, one per invite, 10, the 11th refused. A paid Team keeps its paid seats.
    - The trial ending: member, admin and agent key refused; the owner writes; a late joiner reads only; Pro keeps members read only; Duo gives writing back.
    - A plan switched in place, an unfinished checkout, a dated plan grant, and hand-offs both ways.
    - The email lane.
    - A Free workspace that never had a team plan, unchanged.
    - The plan read per caller, and grants.
  - `supabase/functions/_shared/trial-request.test.ts` covers the plan per answer, the empty body, refusing unknown answers, joiners and founders, metadata, idempotency, and the state per profile or subscription list.
  - `apps/app/src/features/billing/checkout.test.ts` covers the client call and the first-sign-in latch.
  - `drift-gates.test.ts` checks that `billing_plan_state` answers exactly `PLAN_STATES` and that the seat numbers match `TEAM_TRIAL_SEATS`.
- **Files:**
  - `supabase/migrations/20261208100400_ao_s1_trial_per_answer.sql`;
  - `supabase/functions/start-trial/index.ts` and `_shared/trial-request.ts`;
  - `@contracts` `MADE_FOR_ANSWERS`, `TRIAL_PLAN_FOR`, `TEAM_TRIAL_SEATS`, `PLAN_STATES`, `START_TRIAL_SKIP_REASONS` and `startTrialBodySchema`;
  - in the app, `features/billing/checkout.ts` (`startTrial(accessToken, madeFor)`) and `routes/layouts/app-gate.tsx`.
- **For AO-5 and AO-6:**
  - Call `startTrial(accessToken, madeFor)` right after creating the workspace at O2. Its answer (`state`, `plan`, `trial_ends_at`) is the last line. A joiner's call answers `no_workspace` and starts nothing.
  - `supabase.rpc("billing_plan_state", { p_workspace_id })` gives `state`, `plan`, `trial_ends_at` and `workspace { owner_plan, seats_used, seat_limit, trial_seats, read_only }`. `seat_limit` is null for founders, and `trial_seats` is null outside a Team trial.
  - O6 shows when `state` is `trial_used` and the answer is duo or team.
- **Start here:** `supabase/functions/start-trial`; REPLAN §9 table.
- **Not in this block:** the onboarding screens (AO-5, AO-6).

### AO-S2 · Invite preview read (Mike)

- **Goal:** before accepting, the app can read an invite's workspace name, inviter name, role and state (valid, expired or withdrawn, used, other address with a masked hint), with nothing else of the workspace exposed.
- **Acceptance criteria:** AC8, AC9.
- **Start here:** `features/workspaces/invite-join.ts`; REPLAN call 19.
- **Built (2026-12-01, PR #1088, Mike agreed):**
  - The app calls `runtime.workspace.previewInvite(token)`. It goes through the Edge Function `workspace-invite-preview` (POST `{ token }`), which calls the server-only SQL read `workspace_invite_preview`. Signed-out pages reach the database only through Edge Functions, as waitlist-join does.
  - It answers an `InvitePreview` (`invite-join.ts`) and never throws:
    - `valid`: workspace, inviter, role name and key, and the invited address (I1 fills it in; I3 shows the role).
    - `other_address`: the masked hint only (I4).
    - `used`: the names (I6).
    - `expired`: the names (I5). This covers withdrawn and past its date too.
    - `not_found`: nothing. This covers unknown tokens and deleted workspaces.
    - `rate_limited`: nothing.
    - `unavailable`: the app's own value, for any failure. AO-7 shows I1 without the context card.
  - Used and expired win over the address check. `inviterName` is null when the inviter has no name.
  - An invitee who is already a member reads `valid`; accepting then answers "You're already a member", which AO-7 maps.
  - Guessing: each caller (an HMAC of the IP) gets 20 unknown-token reads in any hour, then reads nothing until its oldest miss is an hour old.
  - Decision: `docs/decisions/permissions.md` 2026-12-01. Tests: `supabase/tests/workspace_invite_preview.test.sql`, `invite-join.test.ts`, `runtime.web.invite-preview.test.ts`.
  - Not live until the migration is applied and the function deployed.
- **Not in this block:** the screens (AO-7).

### AO-S3 · Waitlist bump (Mike)

- **Goal:** one call that moves a waitlisted address up 10 places, once per address, answering whether it was the first time.
- **Acceptance criteria:** AC15. Mike agreed it gets built (Maciej, 2026-12-01).
- **Built (2026-12-01, `t/maciej/ao-s3-waitlist-bump`):**
  - **Call:** `bumpWaitlist(email)` in `features/auth/waitlist-bump.ts` → `"first"` (S6c), `"already"` (S6d) or `"failed"` (keep the buttons). It posts `{ email }` to the Edge Function `waitlist-bump`, which answers `{ success: true, first }`.
  - **The move:** `waitlist_bump()` (`20261208100200_waitlist_bump.sql`) gives a pending row a `queue_place` halfway between the row 10 ahead and the one before it, or ahead of the head when fewer than 10 are ahead, and stamps `bumped_at`, once. `waitlist_invite_next` sorts on that place.
  - **No leak:** first or already comes from `waitlist_bumps`, a ledger of keyed hashes of addresses, not from the waitlist. An address that never joined answers the same and gets no row. An address asked about before it joined still moves on its first press after joining (answer: already).
  - **Abuse:** waitlist-join's origin allowlist (`_shared/waitlist-origin.ts`), a 512-byte body, 20 asks/hour per IP and 500/10 min overall, in their own ledger.
  - **Erasure:** delete-account removes the account's ledger row by hash; a daily job (`waitlist-bump-purge`) expires ledger rows after 12 months and asks after 2 days.
  - **Timing:** an address that isn't in the line runs the same reads as one that is, so the answer's speed doesn't tell them apart.
- **Tests:** `supabase/tests/waitlist_bump.test.sql` · "10 places, once" (34 checks); `functions/waitlist-bump/handler.test.ts`; `features/auth/waitlist-bump.test.ts`; `account-erasure.test.ts` · "Tobi's ledger".
- **For AO-8:** there is no read-only check. To show S6d on a later visit without a press, remember the bumped address on the device; elsewhere S6d shows after the press.
- **Not in this block:** S6b–S6d (AO-8).

### AO-S4 · One grant, several workspaces (Mike)

- **Goal:**
  - One OAuth approval creates one connection covering several workspaces, each with its own module levels capped at the person's access there.
  - A person can add or remove a workspace on an existing connection later.
  - The connector reaches the right workspace, by a workspace argument or a switch tool, and answers "not connected to this workspace" for any other.
- **Acceptance criteria:** AC20, AC24.
- **Start here:**
  - `docs/decisions/mcp.md:17` (a connection is a key row; one live per person and app).
  - `workspace_api_keys_connect_oauth`; `supabase/functions/moduo-mcp`.
- **Not in this block:** the consent screen (AO-11).
- **Built (2026-12-01, `t/maciej/ao-s4-multi-workspace-grant`; decision in [docs/decisions/mcp.md](../docs/decisions/mcp.md), "AO-S4"):**
  - **Data:** a connection is one key row per workspace, grouped by `workspace_api_keys.connection_id`; existing connections became one-workspace connections in place. Name, expiry and private channels are the connection's, written to every row.
  - **Approve (for AO-11):** `workspace_api_keys_connect_oauth_grant(p_authorization_id, p_workspaces, p_expires_in_days, p_include_private_chat, p_replace_ids)`, with `p_workspaces = [{workspace_id, scopes, di_id?}]`. The connection covers exactly the listed workspaces, so the screen sends "All workspaces" as the list it showed (38b). It answers `{connection_id, name, expires_at, include_private_chat, created, workspaces: [{id, workspace_id, scopes, di_id, added}], removed, moved_from, replaced}`. Errors name the workspace when there are several. The one-workspace `workspace_api_keys_connect_oauth` still works, unchanged. `workspace_api_keys_oauth_request` adds `connection.connection_id` and `connection.workspaces` for the reconnect pre-fill.
  - **Settings (for AO-12, AC24):** `workspace_api_keys_my_connections()`; `workspace_api_keys_connection_set_workspace(p_connection_id, p_workspace_id, p_scopes, p_di_id?)` adds a workspace or changes its levels; `workspace_api_keys_connection_remove(p_connection_id, p_workspace_id)` answers `remaining` (0 = ended: withdraw the Auth grant as Disconnect does); `workspace_api_keys_disconnect(p_connection_id)`.
  - **Connector:** a `workspace` argument (name or id), listed as required on every tool only when a connection reaches several workspaces; a call runs with that workspace's key. Rejected: a switch tool, which needs state shared by every conversation on the connection. Any other workspace answers "Not connected to this workspace. This connection reaches … ; to add another, its person opens Moduo → Settings → Connected apps." `reachWorkspace` in `moduo-mcp/server.ts` and `workspace_api_keys__app_connection` are where AO-S5's policy goes.
  - **Tests:** `supabase/tests/oauth_connection_workspaces.test.sql` (AC20, AC24); `moduo-mcp/oauth.test.ts` "one connection, several workspaces".

### AO-S5 · Agent policy (Mike)

- **Goal:** each workspace has an agent policy, set by owners and admins and checked on every connector call:
  - **Allowed** (the default): agents work up to what each person can do.
  - **View only:** caps every connection at View.
  - **Off:** pauses connections until turned back on.

  Owners can list the workspace's connections and revoke any.
- **Acceptance criteria:** AC19, AC21.
- **Start here:** `workspaces` table; `supabase/functions/_shared/contracts/` (new vocabulary + CHECK, rule 4); `moduo-mcp` key check.
- **Not in this block:** the K6 screen (AO-12).
- **Built (2026-12-01, `t/maciej/ao-s5-agent-policy`, stacked on AO-S4; decision in [docs/decisions/mcp.md](../docs/decisions/mcp.md), "AO-S5"):**
  - **Data:** `workspaces.agent_policy` (`allowed | view_only | off`, default `allowed`; `@contracts` `AGENT_POLICIES`). Members read it with the workspace row; the consent screen (AO-11) reads it per workspace for K5's lines.
  - **Enforcement:** the last cap in `module_api_key_scope` (patched into the live body, keeping ANW-15's rule) and `module_api_key_effective_scopes` (Off → none, View only → at most view); stored levels never change, so On restores every key. The connector answers Off with "The owner has turned agents off in "Work", so this connection is paused there. It works again when they allow agents." (a 403 when every workspace is Off, never a 401) and refuses write tools under View only. A trigger on `workspace_api_keys` refuses any key or connection gaining a level in an Off workspace ("The owner has turned agents off in Work.") and gaining Edit under View only ("The owner allows View only in Work."), measured against the row's own levels, so a reconnect that restates a paused workspace keeps it. It covers pasted keys as well as connections.
  - **K6 (for AO-12), owners and admins only** (the owner, or `role` `admin`): `workspace_agent_policy_set(ws, policy)` → `{workspace_id, agent_policy, previous}`; `workspace_agent_connections(ws)` → `[{key_id, connection_id, name, client_domain, client_scheme, connected_by: {id, name}, scopes, effective, created_at, last_used_at, expires_at}]`; `workspace_agent_connection_remove(ws, key_id)` → `{id, workspace_id, connection_id, remaining}` (ends that workspace only).
  - **Tests:** `supabase/tests/agent_policy.test.sql` (AC19 server side, AC21); `moduo-mcp/oauth.test.ts` "agent policy (AO-S5)"; `contracts/agent-policy-drift-gates.test.ts`.
  - **Maciej's calls (2026-12-01):** Off also pauses pasted API keys; K6's "Connected now" lists app connections only; Mike's ANW-15 gets a matching guard so it can't drop the policy cap (raised on Mike's Moduo task by the main session).

## Out of scope

- The first Home's layout and the Getting started widget (H1, W51): mini-project #8 owns them and reads this spec's stored answers.
- Recording first-visit clips for each module.
- Settings v2's final placement of K6 and Hidden tabs (#1).
- The native app's sign-in (`specs/native-foundation.md` AC9). Seam for Mike: its copy tests follow the web wording, which this spec changes (S1's heading, the code copy, S5–S8).
- The code email's design and subject line (#4, auth-emails-live); this spec asks for the code printed "482 913" and stated in the subject.
- Pricing pages and the plans dialog itself (Pricing v2).
- Mobile and tablet layouts.

---

## Definition-of-Ready gate

- [x] **Scope, Product behavior, Edge cases, Acceptance criteria** are filled and unambiguous.
- [x] **Every acceptance criterion has at least one test** with its plain-English note.
- [x] **Open questions is empty** for the blocks marked ready (call 41 answered 41b). The AO-S blocks wait on Mike's confirmation (below).
- [x] **Data model is named and Supabase-first:**
  - Onboarding answers and hidden tabs go in synced preferences (no migration).
  - Photos use the existing `avatars` bucket.
  - The agent policy column and the multi-workspace grant come from AO-S4 and AO-S5.
- [x] Module feature checklist: not a module (app-wide entry and onboarding); no spine wiring, MCP tools or widget beyond AO-S4's connector change.
- [x] **Execution blocks** are decomposed, sequenced and context-sized.
- [x] **Every block has a brief** under 3 KB.
- [x] **Design constraints acknowledged:** tokens only (a new `--inset-media` token), shadcn-wrapped primitives (`InputOTP`), DESIGN_RULES R1–R10.
- [x] **Manual-test surfaces identified:**
  - sign-in on web and Mac;
  - Safari's code suggestion;
  - an invite opened signed out and signed in;
  - onboarding as just me, two of us and a team;
  - a photo pick;
  - Claude connecting with two workspaces;
  - an owner switching agents Off.

**Ready to execute:** AO-1, AO-2, AO-3, AO-4, AO-5, AO-9, AO-10. AO-6, AO-7, AO-8, AO-11 and AO-12 wait for their AO-S dependency.

## Open questions

- [ ] AO-S2, AO-S3, AO-S4, AO-S5 need Mike's confirmation of approach (server side, his area).
