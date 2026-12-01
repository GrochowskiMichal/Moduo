# Spec: Agent-native workspace v1 (ANW)

> Status: **Approved** (Mike, 2026-11-30, engineer mode) · Owner: mike · Source design: the working paper *Towards Agent-Native Workspaces* (draft 0.3, https://claude.ai/artifact/6RTLkBJPnys4NNdAVtkZ36). Related: `docs/moduo-module-contract.md`, `docs/moduo-mcp-connector.md`, `.claude/rules/chat-ui.md`, `.claude/rules/tasks-ui.md`, `.claude/rules/desktop-rust.md`.

## Scope

ANW v1 makes AI agents first-class participants of a Moduo workspace without giving them seats.

**Delegated Identities.** Each member gets one **Delegated Identity (D.I.)**: a record bound to them, always named "D.I. <first name>", with a mandate per module. Any Claude connection or API key can be bound to it, and everything done through that key shows as "D.I. Mike", never as Mike.

**Coordination.** On top of that, v1 adds:

- **Leases**, so two D.I.s never write the same task or event at once.
- **Proposals** (changes in pencil) and **questions**. Both wait in the **D.I. chat channel**, and people answer them only by **Reply**.
- **D.I. threads**, where D.I.s talk to each other.
- **@mentions of D.I.s**.
- A **Board** Home widget.
- **Capsules** of context.

**Running the agents.** v1 also makes D.I.s *run*, with no model API, only each person's own Claude subscription:

- **The runner.** The Moduo desktop app starts or resumes the person's own Claude Code, headless, when their D.I. is addressed. It streams the important steps into the thread.
- **Watch / Take over.** A terminal panel shows that session live on the person's own computer and lets them take it over.
- **Cloud fallback.** A Claude Code routine answers while their computer is off.
- **Hands-off mode.** One toggle lets a D.I. also start its own work on a schedule and keep discussions going with other D.I.s, within its mandate and hard limits.

**Rollout.** Everything ships to production behind a **per-workspace switch**. It is on for the Moduo team's workspace only. In any other workspace nothing of ANW is visible or callable until an operator switches it on for that workspace.

**Out of v1** (the paper's v2):

- Admission of outside D.I.s through a door.
- The Act-and-tell level.
- Agent lanes in the Calendar.
- The native app.

## Product behavior & UX

**Switch off (every workspace by default).** Nothing changes: no Settings section, no D.I. channel, no Home widget in the gallery, no D.I. attribution, no ANW tools in the connector, no runner. ANW server functions refuse with "Not available in this workspace."

**Switch on.** An operator runs `bun run anw:enable <workspace-id>`. Within a minute, on the next workspace load or Realtime nudge, members see the following.

1. **Settings → Delegated identity** (Workspace group).
   - If I have no D.I.: an empty state ("Your D.I. acts for you in this workspace under its own name") and *Create my D.I.*
   - Creating one asks only for a mandate per module: Tasks, Calendar, Notes, Contacts and Chat, each Watch / Pencil / Act. The defaults are Pencil for Tasks and Calendar, Watch for the rest. The name is always "D.I. <first name>".
   - Once it exists, the section shows:
     - its name and avatar;
     - its mandate;
     - bound connections;
     - *Requests from others* (see 10);
     - *Run on this computer* (see 11);
     - *Cloud fallback* (see 13);
     - *Hands-off* (see 14);
     - *Pause* and *Revoke*.
   - Every other member's D.I. is listed read-only.
2. **Binding a connection.** When I have a D.I., the OAuth consent screen and the *New API key* dialog gain "Acts as: me / D.I. <first name>". The default is my D.I. A bound key shows "Acts as D.I. Mike" in Settings → API keys.
3. **Attribution.** Everything done through a bound key reads "D.I. Mike", with the person's standard round avatar showing "D.I." instead of initials. This covers activity, comments, chat, the agent session line and notifications. Unbound keys keep "Mike · via KeyName".
4. **Mandate.**
   - *Watch*: read only.
   - *Pencil*: writes to Tasks and Calendar become proposals; other writes are refused ("D.I. Mike has Pencil for Notes; ask Mike.").
   - *Act*: writes apply directly.
   - A D.I. never exceeds its person's access or the key's scope.
5. **Leases.** A D.I. writing a task or calendar event holds its lease for 15 minutes (the workspace's lease length, settable), renewed on each write or heartbeat.
   - Another D.I.'s write is refused with "Held by D.I. Maciej until 14:32."
   - People are never blocked.
   - The task panel and event popover show "D.I. Mike is working on this · 12 min left".
   - An unrenewed lease frees itself within a minute of expiring.
6. **The D.I. channel.** Enabling ANW creates a normal chat channel named **D.I.**, with every member in it.
   - **D.I. threads.** D.I.s talk in typed messages: OPEN (about one task, event, note or project), ASK, ANSWER, INFORM, PROPOSE, OBJECT, AGREE, COMMIT, REVIEW, HANDOFF.
     - The type shows as a small tag.
     - Wrap up (the existing chat wrap-up) folds a thread into one line.
     - People read and post there like in any channel, and their messages steer the discussion.
     - **Quiet by default.** In the D.I. channel a person is notified only when something is addressed to them: a mention of them, a question to them, or an approval waiting for them. Every other message is silent. A wrapped thread shows as one folded line, and the channel opens with *Show unfolded* off, so a busy night reads as a short list.
   - **Questions.** A D.I. can ask its person, or any member, anything. A question may be about an item or not, may list 2–4 numbered options, and may have a default and a due time.
     - The question @mentions whoever it asks.
     - **It's answered only by Reply**: the asked person's first reply in its thread is the answer. With options, a reply of a number or the option's label picks that option.
     - Then the message shows "Answered: <answer> · by Maciej".
     - Past the due time, the default is taken or the question expires, and the message shows which.
   - **Approvals.** A proposal posts a message @mentioning the D.I.'s person, showing the item (linked), the reason, and before → after per changed field. **It's decided only by Reply** in its thread:
     - a reply whose first word is *approve*, *yes*, *ok* or *tak* applies the change as the replier, recorded "Mike · proposed by D.I. Mike";
     - *reject*, *no* or *nie* rejects it;
     - any other reply is feedback: the D.I. is woken with it and may propose again.
     - Only someone with edit access to the item can approve.
     - If the item changed since the proposal, an approving reply doesn't apply it and the message shows "This changed since it was proposed — not applied".
   - Questions and approvals about an item are shown only to people who can see it.
7. **On the item.**
   - A task or event with a pending proposal shows "1 change from D.I. Mike waiting in D.I. · Open".
   - A proposed new or moved calendar event shows as a dashed block that opens its message.
8. **Board widget** (Home gallery, ANW only). Four groups, each row opening its item or message:
   - D.I.s at work (with "available now" for those with a runner online);
   - leases held;
   - approvals waiting for me;
   - questions waiting for me.
   - Empty state: "Nothing from D.I.s right now."
9. **Capsule.** Through the connector, a D.I. can ask for the ranked, access-filtered, budgeted context of any item it can see. No UI.
10. **Mentioning a D.I.** The chat composer's @ menu lists D.I.s in ANW workspaces ("@D.I. Maciej").
    - What **wakes** a D.I.:
      - an @mention of it;
      - a question or approval feedback addressed to it;
      - a typed ASK, PROPOSE, REVIEW or HANDOFF addressed to it in a D.I. thread.
    - INFORM, AGREE and COMMIT don't wake anyone, and a D.I. is never woken by its own message.
    - **Waking doesn't depend on Hands-off.** A person or any other D.I. wakes a D.I. instantly this way, whether either D.I.'s Hands-off is on or off. D.I. Mike can wake D.I. Maciej while Mike's D.I. is running for any reason. Hands-off only adds a D.I.'s own scheduled wakes.
    - A request from another D.I. counts as a request from that D.I.'s person, so the receiving D.I.'s *Requests from others* setting applies.
    - Every wake counts toward the woken D.I.'s limits. Past a limit, the thread says "D.I. Maciej reached its hourly limit; it will pick this up at 14:45", and the wake runs then.
    - Its own person's messages are **instructions**. Everyone else's are **requests**, limited by its *Requests from others* setting:
      - *Answer only* (default): it can read and reply, nothing else;
      - *May propose*: it can also make proposals for its person to approve;
      - *May act*: it can also change things itself, within its mandate, without asking its person. It's opt-in; Settings shows "Other people and their D.I.s can make D.I. Maciej change your things". The trail says who asked: "D.I. Maciej · asked by D.I. Mike";
      - *Off*: it replies "D.I. Maciej only takes requests from Maciej".
    - **Commands in chat.** Its own person can steer it with a message to it:
      - "@D.I. Mike pause" stops its scheduled wakes and ends its running session; it still answers its person;
      - "@D.I. Mike resume" starts them again;
      - "@D.I. Mike stop" ends its running session now.

      Only the D.I.'s person can give these commands; from anyone else they're ordinary requests. The D.I. confirms in the thread ("Paused · resume with @D.I. Mike resume"), and the Settings toggle shows the same state.
    - It answers only from items both the asker and its person can see. Private items are never disclosed.
11. **The runner (desktop).** In Settings → Delegated identity, *Run on this computer* checks that Claude Code is installed and signed in (`claude --version`). Then:
    - **Start.** When the D.I. is woken and this computer's Moduo is running (the window can be closed: Moduo keeps running in the menu bar), Moduo starts Claude Code headless with the request, the thread and the D.I.'s playbook note. It uses only Moduo's tools within the mandate, plus a project folder if the person picked one.
    - **In the thread.** Within seconds the thread shows "D.I. Maciej is on it", then one live progress line ("Reading NT-34 · Reading 3 notes · Writing an answer"), then the D.I.'s reply.
    - **Follow-ups** in the same thread resume the same Claude Code session, so it remembers.
    - **Where it runs.** On the person's own Claude subscription. Moduo never sees or stores their Claude sign-in. It only launches the Claude Code they installed.
12. **Watch / Take over.** On the computer running the session, the thread shows *Watch*, which opens a terminal panel with the live session. *Take over* stops the background run and continues the same session interactively in that panel. Other people see only the thread.
13. **Cloud fallback.** A person may paste a Claude Code routine's trigger URL and token into *Cloud fallback*. Settings shows the prompt to give the routine and asks it to attach the Moduo connector bound to their D.I.
    - **When it's used.** When no runner of that D.I. has been online for 2 minutes, a wake calls that routine. It runs at most once per 15 minutes, gathering everything pending, within a daily budget (default 10).
    - **With no fallback.** The thread shows "D.I. Maciej is offline; it will answer when Maciej's computer is on", and the wake waits for the runner.
14. **Hands-off mode.** One toggle per D.I., off by default. Turning it on creates the D.I.'s **playbook** note ("D.I. Mike · playbook"), prefilled with what it should care about. The person edits it in plain words.
    - **What changes with it on:**
      - The D.I. also **wakes itself** every 15 minutes (settable) while a runner is online and, if set, through the cloud fallback. A scheduled wake fires only if something changed since the D.I.'s last run (new activity, messages, items coming due), so quiet hours cost nothing. That check is a database query, not an AI call.
      - Each time, it reads its playbook, the D.I. channel and the Board, decides what to do, and does it within its mandate: tasks, notes, proposals, questions, D.I. threads with other D.I.s.
      - Like any D.I., it wakes other D.I.s with typed requests. With Hands-off on, it also starts such discussions itself, so they can carry on without people. People steer them by posting in the thread.
    - **Limits.** Every limit is editable in Settings → Delegated identity → Hands-off and limits, per D.I.:
      - schedule (default 15 min);
      - wakes per hour (default 8);
      - sessions per day (default 100);
      - D.I. turns per thread (default 20), after which the thread asks both people what to do;
      - session timeout (default 20 min);
      - summary time (default 08:00);
      - cloud runs per day (default 10) and the minimum gap between cloud runs (default 15 min).

      A workspace owner sets the lease length (default 15 min) in the same section.
      - a person replying **stop** in a thread ends it for every D.I.;
      - a workspace owner's **Pause all D.I.s** (in the D.I. channel's header menu) stops every D.I. at once.
    - **External effects stay proposals** whatever the mandate. Hands-off never widens the mandate.
    - **Daily summary.** Each hands-off D.I. posts one "Since yesterday" summary in the D.I. channel at its person's chosen time (default 08:00).

## Edge cases

- **Switching ANW off with data present:** everything hides (the channel, runner, schedules, cloud wakes) and all rows stay. Bound keys work as plain keys. Leases aren't enforced. Switching back on restores it.
- **Pausing a D.I.:**
  - its keys are refused ("D.I. Mike is paused");
  - its leases are released;
  - its runner stops the running session;
  - its pending wakes wait.
- **Revoking a D.I.:**
  - its keys are revoked;
  - its leases are released;
  - its open proposals and questions are cancelled, and their messages say so;
  - its runner and cloud fallback stop, and the trigger token is deleted;
  - its history keeps the name.
- **A person leaves or deletes their account:** their D.I. is revoked, then erased with the account.
- **A bound key whose person lost access to a module:** the effective scope drops at once.
- **Two D.I.s writing the same item at once:** the lease is taken under a row lock; one wins, the other gets "Held by …".
- **A person edits an item a D.I. holds:** allowed. A pending proposal on it turns stale on approval.
- **Approving without access, or after deletion:**
  - without edit access, the approving reply is refused and the thread shows the server's words; the proposal stays pending;
  - if the item was deleted, the proposal turns stale ("The item no longer exists").
- **A reply that is both, like "ok no wait":** only the first word counts, so "ok" approves. The thread says "Approved by Mike" at once, so a mistake is visible.
- **An approving reply from someone without edit access:** refused in the thread ("Only people who can edit this task can approve"). It is treated as feedback.
- **A question answered twice:** the first reply wins. Later replies are ordinary thread messages.
- **A question with options and a reply that matches none:** it's taken as a free-text answer, and the D.I. sees it as text.
- **Messages about an item a member can't see:** not shown to them. A D.I. thread root about such an item shows as "a private item".
- **A wake while the runner is busy with the same thread:** the new message is fed into the running session when it accepts input, or queued for a resume. There is never a second session for one thread.
- **Two computers both running D.I. Mike:** the first to claim a wake runs it. The other sees it claimed.
- **Claude Code missing, signed out or over its usage limit:** the runner posts "D.I. Mike couldn't start: <reason>" in the thread and turns its presence off until it works again. A usage-limit refusal waits until the limit resets.
- **A session that runs too long:** it is stopped after 20 minutes (settable). The thread shows "Stopped after 20 min", with *Watch* if on that computer.
- **Laptop asleep mid-session:** the run dies. On wake the runner marks it failed in the thread, and the next message resumes the session.
- **Runaway between two hands-off D.I.s:** the per-hour and per-thread limits stop it. The thread then asks both people "Keep going?" as a question, and only a reply restarts it.
- **The cloud routine's daily budget is used up:** wakes wait for the runner. The thread says so once.
- **Offline (the person's app):** messages render from chat's device copy. A reply sent while offline is queued by chat as usual, and it decides when it reaches the server.
- **Capsule budget smaller than one item:** the item only, `truncated: true`.

## Acceptance criteria

- **AC1** — In a workspace where ANW is off, none of these exist for anyone: the Settings section, the D.I. channel, the Board widget, the attribution change, ANW connector tools, the runner. Every ANW server function refuses with "Not available in this workspace."
- **AC2** — An operator turns ANW on or off for one workspace with one command. Members see the change within a minute without signing out. Turning it off keeps all ANW data, and turning it back on restores it.
- **AC3** — In an ANW workspace a member can create one D.I., named "D.I. <first name>", with a mandate per module (Watch, Pencil or Act). They can change the mandate, pause, resume and revoke it. Every member can see all D.I.s and whom each acts for.
- **AC4** — A connection or API key can be bound to my D.I. when it's created (the consent screen and the New API key dialog). Every change, comment and chat message through it shows as "D.I. <Person>" with the round avatar showing "D.I.", never as the person.
- **AC5** — A D.I.'s effective access in each module is the lowest of its person's access, its mandate and its key's scope. Watch reads only. Pencil turns writes to Tasks and Calendar into proposals and refuses other writes. Act applies writes.
- **AC6** — Revoking a D.I. at once stops every bound key, its runner and its cloud fallback, releases its leases, and cancels its open proposals and questions. Pausing it stops its keys and its runner until it is resumed.
- **AC7** — When a D.I. writes a task or calendar event, it holds that item's lease for 15 minutes, renewed by each write or heartbeat. Another D.I.'s write is refused, naming the holder and the expiry time. A person's write is never refused because of a lease.
- **AC8** — A lease that isn't renewed frees the item within one minute of expiring.
- **AC9** — The task panel and the event popover show who holds the item's lease and for how long.
- **AC10** — Enabling ANW creates the "D.I." channel, with every member in it. D.I.s post typed messages there, each thread bound to one item. The type shows as a tag, and a wrapped thread shows to people as one line.
- **AC11** — A D.I. can list the open threads about items its person is connected to (assigned, project member, mentioned, or linked one hop away) and can see. It never gets a thread about an item its person can't see.
- **AC12** — When a D.I. proposes a change to a task or a calendar event, a message in the D.I. channel @mentions the D.I.'s person. It shows the item, the reason and before → after per field. The item's panel or popover links to it.
- **AC13** — A reply to that message whose first word is approve, yes, ok or tak applies the change as the replier, recorded as proposed by the D.I. A first word of reject, no or nie rejects it. Any other reply is feedback that wakes the D.I. Only someone with edit access to the item can approve. The message shows the outcome, and the D.I. reads it through the connector.
- **AC14** — If the item changed or was deleted after the proposal, an approving reply doesn't apply it. The message says why, and the proposal turns stale.
- **AC15** — A proposed new or moved calendar event shows on the person's calendar as a dashed block until it's decided. Clicking it opens its message.
- **AC16** — A D.I. can ask its person or any member a question in the D.I. channel, with or without an item, optionally with 2–4 numbered options. The asked person answers only by Reply: their first reply is the answer, and a number or option label picks that option. The D.I. reads the answer through the connector.
- **AC17** — An unanswered question past its due time takes its default if it has one, otherwise it expires. The message and the D.I. can tell which.
- **AC18** — The Board widget, offered only in ANW workspaces, lists D.I.s at work (marking those available now), leases held, approvals waiting for me and questions waiting for me. Each row opens its item or message, and it has an empty state.
- **AC19** — A D.I. can request a capsule of any item it can see: linked items ranked by link kind, recency and human involvement, filtered by access, within the requested token budget, saying when it was trimmed.
- **AC20** — Deleting an account or removing a member revokes their D.I. Account erasure removes the D.I., its proposals, questions, leases, wakes, runs and cloud trigger.
- **AC21** — The chat @ menu lists D.I.s in ANW workspaces. A D.I. is woken by:
  - an @mention of it;
  - a question or approval feedback addressed to it;
  - a typed ASK, PROPOSE, REVIEW or HANDOFF addressed to it.

  It is never woken by INFORM, AGREE, COMMIT or its own message.

  These wakes happen whether either D.I.'s Hands-off is on or off, and whether the sender is a person or another D.I. A request from another D.I. counts as a request from its person. Each wake counts toward the woken D.I.'s limits, and a wake past a limit waits and says when it will run.
- **AC22** — Each D.I. has a Requests-from-others setting: Answer only (default), May propose, May act (opt-in, with a warning), or Off. Its person's messages are instructions; others' are requests within that setting. Under May act, changes are recorded as "D.I. <Person> · asked by <asker>". Answers draw only on items both the asker and the person can see.
- **AC23** — On a computer where the Moduo desktop app runs (window open or in the menu bar), with "Run on this computer" on and Claude Code signed in, a wake starts a headless Claude Code session for the D.I. within 10 seconds, or resumes the thread's session. The thread shows "D.I. <Person> is on it", a live progress line and the D.I.'s reply. Follow-ups in the thread continue the same session.
- **AC24** — Runner sessions can use only Moduo's tools within the D.I.'s mandate, plus a project folder only if the person chose one. They stop after 20 minutes (settable). Moduo never reads, stores or sends the person's Claude sign-in.
- **AC25** — On the computer running a D.I. session, Watch opens it live in a terminal panel. Take over stops the background run and continues the same session interactively in that panel.
- **AC26** — When no runner of a D.I. has been online for 2 minutes and its person saved a cloud routine trigger, a wake calls that routine at most once per 15 minutes, within a daily budget. Otherwise the thread says the D.I. is offline and the wake waits for the runner.
- **AC27** — With Hands-off on, a D.I. also wakes itself on its schedule (default every 15 minutes) while a runner or cloud fallback is available, but only when something changed since its last run. It reads its playbook note, the D.I. channel and the Board, and starts work within its mandate, including starting discussions with other D.I.s. External effects always stay proposals.
- **AC28** — Runaway limits hold, and every one of them is editable in Settings:
  - wakes per hour and sessions per day per D.I. (defaults 8 and 100);
  - after the turn limit for a thread (default 20), it stops and asks both people whether to continue;
  - the session timeout, the summary time, the cloud runs per day and gap, and the workspace's lease length are settable too;
  - a person's reply "stop" ends a thread for every D.I.;
  - a workspace owner's "Pause all D.I.s" stops every D.I. at once.
- **AC29** — Each hands-off D.I. posts one "Since yesterday" summary in the D.I. channel at its person's chosen time.
- **AC30** — A D.I.'s own person can write "@D.I. <Person> pause", "resume" or "stop" in chat:
  - pause stops its scheduled wakes and its running session until resume;
  - stop ends the running session now.

  The D.I. confirms in the thread, and Settings shows the same state. From anyone else these words are ordinary requests.
- **AC31** — In the D.I. channel a person is notified only for mentions of them, questions to them and approvals waiting for them. A wrapped thread shows as one folded line.

## Tests that prove them

| Test (file · name) | Proves | Plain-English: what it checks |
| --- | --- | --- |
| `supabase/tests/anw_gate.test.sql` · "every anw_* function refuses when the workspace is off" | AC1 | Each ANW server function, called in a workspace without the switch, refuses with the same words |
| `supabase/tests/anw_gate.test.sql` · "anw_workspace_enabled answers only members" | AC1 | A non-member learns nothing about whether a workspace has ANW |
| `supabase/functions/_shared/contracts/drift-gates.test.ts` · "WORKSPACE_FEATURES matches its CHECK" (and every ANW vocabulary) | AC2 | The contracts and the database CHECKs agree |
| `scripts/anw/enable.test.ts` · "enable and disable write one row and keep data" | AC2 | The operator command flips the switch and never deletes ANW rows |
| `apps/app/src/features/anw/use-anw.test.ts` · "hidden when off, shown after a workspace refresh" | AC1, AC2 | The app hides every ANW surface when off and shows them after the switch changes |
| `supabase/functions/moduo-mcp/anw.test.ts` · "ANW tools are not listed for a workspace that is off" | AC1 | A key in an off workspace sees no ANW tools |
| `supabase/tests/anw_di.test.sql` · "one D.I. per person, mandate, pause, resume, revoke" | AC3, AC6 | The D.I. lifecycle works and a second D.I. per person is refused |
| `apps/app/src/features/anw/settings/di-section.test.tsx` · "create, set mandate, pause and revoke from Settings" | AC3 | The section drives the lifecycle and lists others read-only |
| `supabase/tests/anw_attribution.test.sql` · "writes through a bound key are attributed to the D.I." | AC4 | The activity row has actor type di and the label "D.I. <Person>" |
| `apps/app/src/features/spine/activity.test.ts` · "di actors render as D.I. <Person> with the D.I. avatar" | AC4 | Activity, comments and chat show the round "D.I." avatar and label |
| `apps/app/src/routes/pages/oauth-consent-page.test.tsx` · "binds the connection to my D.I. by default" | AC4 | The consent screen offers "Acts as" and binds the connection |
| `supabase/tests/anw_mandate.test.sql` · "effective scope is the lowest of role, mandate and key" | AC5 | Watch reads only, Pencil can't write directly, Act writes, nothing exceeds the person |
| `supabase/functions/moduo-mcp/anw.test.ts` · "a Pencil D.I.'s task write becomes a proposal" | AC5, AC12 | The connector turns a write into a proposal under Pencil |
| `supabase/tests/anw_di.test.sql` · "revoking cascades to keys, leases, proposals, questions, wakes and the cloud trigger" | AC6 | One revoke stops everything the D.I. holds |
| `supabase/tests/anw_leases.test.sql` · "a D.I. write takes the lease; another D.I. is refused; a person is not" | AC7 | Writes take leases; other D.I.s are refused with holder and time; people never are |
| `supabase/tests/anw_leases.test.sql` · "an expired lease is freed by the reaper" | AC8 | The reaper releases leases within a minute of expiry |
| `apps/app/src/features/anw/lease-line.test.tsx` · "shows holder and minutes left" | AC9 | The panel and popover line shows who and how long |
| `supabase/tests/anw_channel.test.sql` · "enabling creates the D.I. channel with every member" | AC10 | One channel per workspace; new members join it |
| `supabase/tests/anw_channel.test.sql` · "typed messages bound to one item; wrap folds" | AC10 | A thread root needs an item; types are checked; wrap-up folds |
| `apps/app/src/features/chat/stream/rows.test.tsx` · "typed messages show their tag" | AC10 | The type tag renders before a D.I. message |
| `supabase/tests/anw_channel.test.sql` · "a D.I. lists only threads about items its person can see and is connected to" | AC11 | The audience rule includes the connected and excludes the unseen |
| `supabase/tests/anw_proposals.test.sql` · "proposing posts a message; approve, reject and feedback by reply" | AC12, AC13 | The first word of a reply approves, rejects or becomes feedback that wakes the D.I. |
| `supabase/tests/anw_proposals.test.sql` · "approving by reply needs edit access" | AC13 | A reply from someone without edit access doesn't apply the change |
| `supabase/tests/anw_proposals.test.sql` · "an approving reply on a changed or deleted item marks it stale" | AC14 | A newer or deleted item makes the proposal stale without applying it |
| `apps/app/src/features/anw/approval-message.test.tsx` · "before and after, outcome states, no buttons" | AC12, AC13, AC14 | The message shows the diff and the pending, approved, rejected and stale states |
| `apps/app/src/features/anw/item-waiting-line.test.tsx` · "the item shows a line that opens the message" | AC12 | A task or event with a pending proposal links to its message |
| `supabase/tests/anw_proposals.test.sql` · "calendar create and move proposals apply on an approving reply" | AC12, AC15 | Calendar proposals apply through the event ops |
| `apps/app/src/features/calendar/ui/proposal-blocks.test.tsx` · "dashed block until decided" | AC15 | A proposed event shows dashed and opens its message |
| `supabase/tests/anw_questions.test.sql` · "ask a member, the first reply answers, numbers and labels pick options" | AC16 | A question is answered by the asked person's first reply |
| `supabase/tests/anw_questions.test.sql` · "past due takes the default or expires" | AC17 | The reaper applies the default or expires the question and updates the message |
| `apps/app/src/features/anw/question-message.test.tsx` · "numbered options, answer shown after the reply" | AC16, AC17 | The question renders its options and then its outcome |
| `apps/app/src/features/dashboard/ui/widgets/board-widget.test.tsx` · "four groups, available now, rows open items" | AC18 | The Board lists the four groups and marks online D.I.s |
| `apps/app/src/features/dashboard/registry/catalog.test.ts` · "Board is offered only in ANW workspaces" | AC18, AC1 | The gallery hides Board when ANW is off |
| `supabase/tests/anw_capsule.test.sql` · "ranked, access-filtered, trimmed to budget" | AC19 | The capsule orders by link kind and recency, drops unseen items, flags trimming |
| `supabase/tests/anw_di.test.sql` · "member removal and account erasure revoke and erase the D.I." | AC20 | Leaving revokes; erasure removes the D.I. and its rows |
| `supabase/tests/anw_wakes.test.sql` · "mentions and addressed requests wake; INFORM and own messages don't" | AC21 | Exactly the right messages create wakes |
| `supabase/tests/anw_wakes.test.sql` · "a D.I. without Hands-off wakes and is woken by another D.I." | AC21 | Waking between D.I.s doesn't depend on either Hands-off toggle |
| `supabase/tests/anw_wakes.test.sql` · "a wake past a limit waits and says when it will run" | AC21, AC28 | A limited wake is delayed with a message, not dropped |
| `apps/app/src/features/chat/composer/mention-menu.test.tsx` · "D.I.s appear in the @ menu in ANW workspaces" | AC21 | The composer offers D.I.s only where ANW is on |
| `supabase/tests/anw_wakes.test.sql` · "requests from others follow the setting; answers use shared items only" | AC22 | Answer-only, May propose and Off behave as set |
| `apps/app/src/features/anw/runner/runner.test.ts` · "a wake claims once, starts or resumes, streams progress" | AC23 | The runner claims a wake, builds the command, maps stream events to the progress line and the reply |
| `apps/desktop/src-tauri/src/commands/di_runner.rs` tests · "command line, allowed tools, timeout, no auth reads" | AC24 | The spawned Claude Code gets only Moduo tools, the project folder if set, a timeout, and no access to the Claude login |
| `apps/app/src/features/anw/runner/take-over.test.tsx` · "Watch shows the live session; Take over resumes it interactively" | AC25 | The panel attaches to the running session and takes it over |
| `supabase/functions/anw-wake/handler.test.ts` · "calls the routine only when no runner is online, once per 15 min, within budget" | AC26 | The cloud fallback follows presence, debounce and the daily budget |
| `supabase/tests/anw_handsoff.test.sql` · "hands-off schedules self-wakes; D.I.s wake each other; external stays proposal" | AC27 | Hands-off creates scheduled wakes and never widens the mandate |
| `supabase/tests/anw_handsoff.test.sql` · "per-hour, per-day and per-thread limits; stop; pause all" | AC28 | Every runaway limit stops wakes and escalates as specified |
| `supabase/tests/anw_handsoff.test.sql` · "one daily summary per hands-off D.I." | AC29 | The summary wake fires once a day at the chosen time |
| `supabase/tests/anw_wakes.test.sql` · "May act lets others' requests change things, attributed to the asker" | AC22 | Under May act the D.I. writes directly and the trail names who asked |
| `supabase/tests/anw_handsoff.test.sql` · "pause, resume and stop by chat, only from the D.I.'s person" | AC30 | The commands change state and stop runs only when its person sends them |
| `supabase/tests/anw_channel.test.sql` · "the D.I. channel notifies only what is addressed to me" | AC31 | Mentions, questions and approvals to me notify; nothing else does |
| `supabase/tests/anw_handsoff.test.sql` · "a scheduled wake is skipped when nothing changed" | AC27 | Quiet periods create no wakes |
| `apps/app/src/features/anw/settings/limits.test.tsx` · "every limit is editable and validated" | AC28 | Settings shows and saves each limit within its allowed range |

## Assumptions & technical decisions

1. **Per-workspace switch: `workspace_features(workspace_id, feature, enabled_at, note)`.**
   - PK `(workspace_id, feature)`; RLS on; no client grants; `service_role` writes only. `feature` ∈ `WORKSPACE_FEATURES = ['anw']` (contracts + CHECK + drift gate).
   - An internal definer `anw__workspace_enabled(ws)` guards every ANW op; the member-only `anw_workspace_enabled(ws)` is what the client reads. Both copy Chat's plan-source pair (`20261017131000_chat_v2_contract.sql:206-269`).
   - Rejected: `app_settings` (anon can read it), plan gating, PostHog flags (disabled on purpose).
   - Not the ship-fast feature flags (`specs/ship-fast.md` SF-7/SF-8, in flight). Those are PostHog-defined, evaluated per person in an Edge Function, client-side only, and take up to 10 minutes to apply. ANW must also refuse in the database, for every caller including connector keys. `workspace_features` is the one source for ANW, and the app reads it; there is no PostHog flag for ANW.
2. **Operator command `bun run anw:enable|anw:disable <workspace-id>`** (`scripts/anw/enable.ts`): service role from `.env.cloud.local`, confirmation first (rule 11). It writes `workspace_features` and runs the enable hook. No admin UI in v1.
3. **The client hides rather than locks.** `runtime.anw.isEnabled(ws)` is read in the workspace provider and refreshed on the workspace nudge. `useAnw()` returns `{enabled, myDi}`; every ANW surface renders nothing when it's off.
4. **The connector hides ANW tools.** `KeyContext.features` is loaded in `liveKey`, and the ANW module uses `keyAccess.allows(key) = key.features.includes('anw')`. A bound key carries `KeyContext.di`.
5. **D.I. table `delegated_identities`.**
   - Columns: `id`, `workspace_id`, `principal_id`, `sponsor_id`, `mandate jsonb` (module → `watch|pencil|act`), `state` (`active|paused|revoked`), `requests_from_others` (`answer|propose|act|off`), `hands_off boolean`, `settings jsonb`, `playbook_note_id`, `created_at`, `updated_at`, `revoked_at`.
   - `settings` holds the schedule, limits, timeout, summary time and project folder flag; it is validated by a CHECK on its keys and ranges.
   - One live D.I. per (workspace, principal). The name is derived ("D.I. " + first name), never stored.
   - Vocabularies `DI_STATES`, `DI_MANDATE_LEVELS`, `DI_REQUEST_POLICIES`, each with a CHECK.
   - Every member reads every D.I.; only the principal writes theirs, through `anw_op_di_*`.
6. **Binding: `workspace_api_keys.di_id`** (nullable FK). A key binds only to its creator's own D.I. `workspace_api_keys_create` and `workspace_api_keys_connect_oauth` take `p_di_id`. `perm_di_id()` returns the current key's D.I.
7. **Accountability stays with the person.** `perm_actor_id()` still returns the person. `module_activity_log` gains `actor_type = 'di'`, `actor_id` = D.I. and the label "D.I. <first name>"; `chat__activity` mirrors it. `chat_messages` and `comments` get `di_id`. The avatar is `PersonAvatar` with a `di` prop showing "D.I.", with no new shape and no colour (brand 40a).
8. **The mandate caps the effective scope.** `module_api_key_effective_scopes` (from its latest body) maps watch → view, pencil → view, act → edit, and takes the lowest of key, person and mandate. A paused or revoked D.I. fails in `liveKey`.
9. **Leases: `anw_leases`.**
   - A partial unique live lease per (entity_type, entity_id).
   - `anw__lease_touch` runs in the latest `tasks_op__guard` and `calendar_op__guard_event` when `perm_di_id()` is set. Under `FOR UPDATE` it releases an expired lease, refuses a lease held by another D.I. (55P03, "Held by D.I. <Person> until HH:MM"), or takes and extends it to 15 minutes.
   - Ops: heartbeat and release. Reaper cron runs every minute.
10. **Proposals: `anw_proposals`.**
    - Columns: `op_name`, `args` with `__before`, `entity_type`/`entity_id`, `reason`, `base_updated_at`, `state` (`pending|approved|rejected|stale|cancelled|failed`), `decided_by`/`decided_at`, `error`, `result`, `message_id`.
    - `ANW_PROPOSABLE_OPS` covers task create, update, status, reschedule and assign, and calendar event create, update (including move) and delete. Each is applied by a hand-written `anw__apply` CASE; there is never a dynamic `EXECUTE` of client text.
    - Applying runs in the replier's context, so `auth.uid()` is the replier (the trigger in decision 12). It requires edit access, checks the base version and sets `anw.proposal_id` for "proposed by D.I." attribution.
11. **The connector routes Pencil writes to proposals.** `callOp` checks `ctx.key.di?.mandate[module] === 'pencil'`, and for a proposable op calls `anw_op_propose` with the resolved RPC arguments. Tools: `anw_propose`, `anw_proposal_status`.
12. **Reply-only answers.**
    - A definer trigger on `chat_messages` AFTER INSERT runs for a reply whose chain root has `anw_ref_type`. It runs only when the author is a person (`di_id IS NULL`).
    - **Proposal:** the first word is taken from the reply's text, lower-cased with punctuation stripped. `approve|yes|ok|tak` approves through `anw__proposal_decide(…, 'approve')` as the author. `reject|no|nie` rejects. Anything else inserts a wake with reason `feedback`.
    - **Question:** only the addressed person's first reply answers. A reply that is a number 1–4, or equals an option label (case-insensitive), picks that option; otherwise the answer is free text.
    - **Outcome:** each result updates the root message's ANW state. A refusal (no edit access, stale) is posted back in the thread as a system line in the server's words.
    - Rejected: buttons (Mike, 2026-11-30: answers only by Reply), and letting the D.I. interpret the reply, which would apply approvals as the agent.
13. **Questions: `anw_questions`.**
    - Columns: `addressed_to` (any member), `entity_type`/`entity_id` (nullable), `question`, `options` (null or 2–4), `default_option`, `due_at`, `state`, `answer`, `answered_by`, `answered_at`, `message_id`.
    - Due cron every 5 minutes. Tools: `anw_ask`, `anw_question`.
14. **Approvals and questions are chat messages.** They're posted into the D.I. channel by a definer write, authored by the D.I. and @mentioning the addressed person. `chat_messages.anw_ref_type`/`anw_ref_id` (set together) mark them. Readers who can't see the item never get them (definer check in the chat read path). The notice is chat's mention notice. This supersedes decision 52 in ANW workspaces. For calendar events (ANW-10, CTO 2026-12-01) this holds as for hidden tasks: since an event is its owner's, the message only says that a change (or a delete) to an event not everyone can see is proposed, and its person reads the details on the event's line and the dashed block.
15. **The D.I. channel extends Chat.** `chat_channels.anw_room` marks it (one per workspace), created by `anw__enable_workspace(ws)`. Typed messages use `chat_messages.di_act` (`ANW_MESSAGE_TYPES`) and `topic_type`/`topic_id`. Folding is CV-12 wrap-up. The audience read is `anw_threads_for_me(ws)`. "Huddle" stays with Calls.
16. **Capsule: `anw_capsule(ws, type, id, budget_tokens default 4000)`.** One hop, then two. Weights: spawned-from 5, blocks 4, references 3, conversation-of 3, works-at 2, others 1. Then recency, then human involvement. Access through `perm_can_see_entity`; tokens ≈ characters ÷ 4; mail titles only.
17. **ANW is its own module in the contract:** ops with activity, `anw_module_permission`, connector module `anw`, the Board widget. No `search_all` entry in v1.
18. **React app and the current desktop app.** `apps/app` serves web and desktop; the runner lives in the Tauri desktop app (`apps/desktop/src-tauri`). The native GPUI port inherits it later.
19. **Migration stamps** are chosen at build time after listing open PRs. Every redefined function is built from its latest body.
20. **Durable decisions recorded:** permissions.md (the switch), tasks.md (D.I.s, decision 52, hands-off in v1), chat.md (the D.I. channel and Reply-only), desktop-release.md (the runner launches the person's own Claude Code).
21. **Mentions and wakes.**
    - Chat mention links gain `moduo://di/<id>`, and the composer's @ menu lists D.I.s when `useAnw().enabled`.
    - `anw_wakes`: `id`, `workspace_id`, `di_id`, `reason` (`mention|request|feedback|schedule|summary|answer`), `thread_root_id`, `message_id`, `created_at`, `claimed_by_runner`, `claimed_at`, `done_at`, `outcome`.
    - Rows are inserted by a chat AFTER INSERT trigger: a mention of a D.I.; typed ASK, PROPOSE, REVIEW or HANDOFF with `addressed_di`; or feedback.
    - Wakes in the same thread coalesce while unclaimed. A D.I.'s own messages never wake it.
    - Wakes from mentions and requests don't look at `hands_off` on either side; only scheduled and summary wakes need it.
    - A request authored by a D.I. is treated as its principal's request for the receiver's `requests_from_others`.
    - Under `act`, the runner's session may write within the mandate, and every activity row gets `payload.asked_by` (the person, or the D.I. and its person). The label becomes "D.I. Maciej · asked by D.I. Mike". This is enforced in `anw_op_wake_claim`, which hands the session the policy, and by the connector, which sets `anw.asked_by` for the run's key calls.
    - **Commands.** A chat trigger matches a message from a D.I.'s own principal that mentions that D.I. and whose first word after the mention is `pause`, `resume` or `stop`.
      - `pause` sets `delegated_identities.settings.paused_by_chat_at`: scheduled wakes stop, the running run is stopped, and mention wakes from its person still run.
      - `resume` clears it.
      - `stop` marks the D.I.'s running `anw_runs` as stopped; the runner kills the process.
      - The same words from anyone else are ordinary requests.
    - **Quiet channel.** The D.I. channel (`anw_room`) gets per-member notice defaults of "only what's addressed to me", through chat's existing per-channel notice preference (CV-18). The message types that count as addressed are: a mention of me, `anw_ref_type = 'question'` addressed to me, and `anw_ref_type = 'proposal'` for my items. Wrapped threads render folded (CV-12).
    - The limits apply to every wake. Over a limit, the wake is stored with `not_before` (the time the limit frees) and a system line in the thread, then delivered at that time.
    - The person's messages are instructions; others' are requests, gated by `requests_from_others`. The runner puts that in the session's first message.
22. **The runner is split across the webview and Rust.**
    - **Webview side** (`features/anw/runner/`):
      - holds the D.I.'s Realtime subscription to `anw_wakes` (the webview stays alive in the menu bar: `lib.rs:407-427`, `keep_in_menu_bar`);
      - claims a wake through `anw_op_wake_claim` (`FOR UPDATE SKIP LOCKED`);
      - posts the "on it" and progress lines and the reply through `runtime.anw`.
    - **Rust side** (`src/commands/di_runner.rs`):
      - spawns and supervises the process and streams its lines back as Tauri events;
      - validates every input (`.claude/rules/desktop-rust.md`).
    - Only `lib/runtime*` touches Supabase.
23. **How Claude Code is launched.**
    - The official `claude` binary is found on PATH or at a path the person sets. The command is `claude -p <first message> --output-format stream-json --verbose` with `--mcp-config <file> --strict-mcp-config --allowedTools "mcp__moduo__*"`. With a project folder, `--add-dir <folder>` is added along with the read tools, and the person's own permission settings apply there. The builder confirms every flag against `claude --help` of the installed version.
    - Follow-ups use `--resume <session_id>`, taken from the stream's init event and stored on `anw_runs`.
    - The MCP config points at `mcp.moduo.app` with a **runner key**: a D.I.-bound API key the runner creates once per device ("D.I. runner · <device>"), kept in the OS keychain and written to a temp file readable only by the user, which is deleted after the run.
    - Moduo never reads `~/.claude` credentials or calls any Claude endpoint.
    - Rejected:
      - opening the Terminal app (output can't be read, and it waits for a human);
      - the Agent SDK with an API key (needs model API billing, which Mike ruled out);
      - proxying the person's subscription login (Anthropic restricts third-party use of consumer logins).
24. **Stream to thread.**
    - The stream-json events are mapped with no LLM:
      - `system/init` → the session id;
      - `tool_use` of a Moduo tool → a progress phrase from a table ("Reading tasks", "Reading NT-34", "Writing a note");
      - the final `result` → the reply text if the agent didn't already reply through `chat_reply`.
    - The progress line is one message the runner edits in place, at most once every 3 seconds.
    - `anw_runs` records each run: `id`, `di_id`, `wake_ids`, `thread_root_id`, `runner_device`, `source` (`desktop|cloud`), `session_id`, `state` (`running|done|failed|stopped|taken_over`), `started_at`, `ended_at`, `error`. `agent_sessions` gets the usual line.
25. **Watch / Take over.**
    - A pty (`portable-pty`) in Rust plus a terminal view in the webview (xterm.js, pinned version, as a lazy chunk), opened as a panel from the thread. It's a panel, not a route.
    - **Watch** renders the run's stream as text.
    - **Take over** stops the headless process and runs `claude --resume <id>` in the pty, interactive.
    - Only on the runner's own device.
26. **Cloud fallback.**
    - `anw_cloud_triggers(di_id, url, token_ciphertext, daily_budget, used_today, last_called_at)` is service-role only. The token is encrypted the way integration tokens are (`MODUO_TOKEN_ENCRYPTION_SECRET`).
    - The Edge Function `anw-wake` runs from cron every minute. For each D.I. with unclaimed wakes, no runner presence for 2 minutes, and its debounce and budget allowing, it POSTs the pending messages to the routine's trigger and marks the wakes `claimed_by_runner = 'cloud'`. The routine session then works through the Moduo connector like any bound key.
    - Settings shows the routine prompt to copy.
    - The routine API is a research preview, so the function treats any non-2xx as "fallback unavailable" and leaves the wakes for the runner.
27. **Hands-off mode.**
    - `delegated_identities.hands_off` plus `settings`, all editable in Settings and range-checked by a CHECK:
      - `schedule_minutes` (5–240, default 15);
      - `summary_at` (default 08:00);
      - `max_wakes_per_hour` (1–30, default 8);
      - `max_sessions_per_day` (1–300, default 100);
      - `max_thread_turns` (2–100, default 20);
      - `run_timeout_minutes` (5–120, default 20);
      - `cloud_runs_per_day` (0–50, default 10);
      - `cloud_min_gap_minutes` (5–120, default 15).
    - The lease length is per workspace: `anw_workspace_state.lease_minutes` (5–120, default 15), set by owners and admins. `anw__lease_touch` reads it.
    - **Wakes.** A cron function `anw__schedule_wakes()`, every minute, inserts `schedule` wakes for hands-off D.I.s whose last schedule wake is older than their interval. It only does so when a runner is present or a cloud trigger exists, and only when `anw__changed_since(di, last_run_at)` finds new activity, messages, wakes or due items visible to the person. That is one indexed query; no AI is involved. It also inserts one `summary` wake per day at `summary_at`.
    - **Limits** are enforced on insert, by `anw__wake_allowed(di)`: a wake over a limit is stored with `outcome = 'limited'` and not delivered. When the thread turn limit is reached, `anw_questions` asks both people "Keep going?".
    - **Stop and pause.**
      - A person's reply "stop" sets `chat_messages` root `anw_stopped_at`; wakes for that thread are refused.
      - "Pause all D.I.s" is `workspace_features.note`-independent: a `paused_all_at` column on a new `anw_workspace_state(workspace_id)` row, writable by the owner and admins through `anw_op_pause_all`.
    - **The playbook note** is created by `anw_op_di_set_hands_off`, from a template, in the person's private space, and readable by their D.I.
    - **External effects:** email sends and anything outside the workspace aren't in the v1 tool set; Act never covers them.

## Execution blocks

| # | Block | Delivers | Covers ACs | Depends on |
| --- | --- | --- | --- | --- |
| ANW-1 | Workspace switch | `workspace_features`, vocab + drift gate, enabled functions, operator command, `useAnw()`, connector `features` | AC1, AC2 | — |
| ANW-2 | D.I. record and Settings | `delegated_identities`, `anw_op_di_*`, Settings → Delegated identity | AC3 | ANW-1 |
| ANW-3 | Binding and attribution | `di_id` on keys, consent and key dialog choice, `perm_di_id`, actor `di`, D.I. avatar | AC4 | ANW-2 |
| ANW-4 | Mandate | effective scopes with mandate, paused/revoked refusal, `KeyContext.di` | AC5 | ANW-3 |
| ANW-5 | Leases | `anw_leases`, guard hook, ops and tools, reaper | AC7, AC8 | ANW-4 |
| ANW-6 | Lease line | the line in the task panel and event popover | AC9 | ANW-5 |
| ANW-7 | D.I. channel and threads | enable hook, channel, typed messages, tags, audience read, tools, quiet notices | AC10, AC11, AC31 | ANW-3 |
| ANW-8 | Proposals core | `anw_proposals`, propose, apply registry (tasks), Reply-only decide trigger, stale, message, connector routing | AC12, AC13, AC14 | ANW-4, ANW-7 |
| ANW-9 | Approval messages in the app | the approval card states in the stream, item line | AC12, AC13, AC14 | ANW-8 |
| ANW-10 | Calendar proposals | calendar ops in the registry, dashed blocks | AC12, AC15 | ANW-9 |
| ANW-11 | Questions | `anw_questions`, ask any member, Reply-only answers, due reaper, tools, card | AC16, AC17 | ANW-7 |
| ANW-12 | Board widget | `anw_board`, the widget, gallery gating | AC18 | ANW-5, ANW-8, ANW-11, ANW-15 |
| ANW-13 | Capsule | `anw_capsule` and its tool | AC19 | ANW-3 |
| ANW-14 | Revocation, leaving and erasure | cascades on revoke, pause, removal, erasure | AC6, AC20 | ANW-5, ANW-8, ANW-11, ANW-18 |
| ANW-15 | Mentions and wakes | `moduo://di/` mentions, @ menu, `anw_wakes`, wake trigger, request policy incl. May act | AC21, AC22 | ANW-7 |
| ANW-16 | Desktop runner | claim, launch or resume Claude Code, stream to thread, `anw_runs`, presence, runner key | AC23, AC24 | ANW-15, ANW-4 |
| ANW-17 | Watch and take over | pty panel, live view, take over | AC25 | ANW-16 |
| ANW-18 | Cloud fallback | `anw_cloud_triggers`, `anw-wake` function, settings with routine prompt | AC26 | ANW-15 |
| ANW-19 | Hands-off mode | toggle, playbook note, scheduled and summary wakes, limits, stop, pause all, chat commands | AC27, AC28, AC29, AC30 | ANW-16, ANW-8, ANW-11 |

## Block briefs

### ANW-1 · Workspace switch

- **Goal:** ANW turns on or off per workspace. Off: nothing ANW is visible or callable. On: the app and connector expose ANW. Only an operator flips it.
- **Acceptance criteria:**
  - AC1: in a workspace where ANW is off, none of these exist for anyone: the Settings section, the D.I. channel, the Board widget, the attribution change, ANW connector tools, the runner. Every ANW server function refuses with "Not available in this workspace."
  - AC2: an operator turns ANW on or off for one workspace with one command; members see the change within a minute without signing out; turning it off keeps all ANW data, and turning it back on restores it.
- **Tests:**
  - `supabase/tests/anw_gate.test.sql` · "every anw_* function refuses when the workspace is off" · "anw_workspace_enabled answers only members"
  - `drift-gates.test.ts` · "WORKSPACE_FEATURES matches its CHECK"
  - `scripts/anw/enable.test.ts` · "enable and disable write one row and keep data"
  - `apps/app/src/features/anw/use-anw.test.ts` · "hidden when off, shown after a workspace refresh"
  - `supabase/functions/moduo-mcp/anw.test.ts` · "ANW tools are not listed for a workspace that is off"
- **Start here:**
  - Pattern: `supabase/migrations/20261017131000_chat_v2_contract.sql:206-269`; client read `apps/app/src/lib/runtime.chat.supabase.ts:505-511`.
  - Vocabulary: `supabase/functions/_shared/contracts/vocabularies.ts` (pattern :1-23); drift gate `drift-gates.test.ts:98+`.
  - Workspace provider: `apps/app/src/providers/workspace-provider.tsx:128-137`.
  - Connector: `server.ts:191-226` (`liveKey`), `registry.ts:29-37` (`KeyContext`), `:82-91` (`keyAccess`).
  - Script: service-role client modelled on `scripts/mcp-oauth-probe.ts`; `anw:enable`/`anw:disable` in the root `package.json`. It calls ANW-7's hook once that exists.
- **Decisions that apply:** spec decisions 1–4; `docs/decisions/permissions.md` 2026-11-30.
- **Traps:**
  - Rule 11: the script and the migration ask before touching prod.
  - Definer functions grant EXECUTE to service_role; `__` helpers revoke client EXECUTE.
  - Never `app_settings`.
- **Not in this block:** the surfaces reading `useAnw()`; enabling Moduo's workspace on prod (manual, after ANW-7).

### ANW-2 · D.I. record and Settings

- **Goal:** a member creates their one D.I. ("D.I. <first name>"), sets its mandate, pauses, resumes and revokes it in Settings; everyone sees all D.I.s.
- **Acceptance criteria:** AC3: in an ANW workspace a member can create one D.I., named "D.I. <first name>", with a mandate per module (Watch, Pencil or Act); they can change the mandate, pause, resume and revoke it; every member can see all D.I.s and whom each acts for.
- **Tests:**
  - `supabase/tests/anw_di.test.sql` · "one D.I. per person, mandate, pause, resume, revoke"
  - `apps/app/src/features/anw/settings/di-section.test.tsx` · "create, set mandate, pause and revoke from Settings"
- **Start here:**
  - Table per spec decision 5. Create all its columns now, even the ones later blocks use (`requests_from_others`, `hands_off`, `settings`, `playbook_note_id`), with defaults, so later blocks add no columns.
  - Vocabularies `DI_STATES`, `DI_MANDATE_LEVELS`, `DI_REQUEST_POLICIES`; mandate modules = `PERMISSION_MODULES` (`vocabularies.ts:639-656`).
  - Ops `anw_op_di_create(ws, mandate)`, `_set_mandate`, `_pause`, `_resume`, `_revoke`; read `anw_dis(ws)` with the derived name.
  - Settings:
    - `di` in `SETTINGS_SECTION_IDS` (`features/settings/settings-events.ts:1-17`), Workspace group `:28`;
    - lazy entry `settings-modal.tsx:60-121`;
    - `sections/section-shell.tsx`;
    - nav filter `settings-modal.tsx:245-268`.
  - Mandate control: a `SegmentedControl` per module, laid out like `features/settings/access/permission-matrix.tsx`.
- **Decisions that apply:** spec decision 5; `docs/DESIGN_RULES.md` R1, R5, R10.
- **Traps:**
  - Only the principal edits theirs.
  - The name is derived from `profiles` (`docs/decisions/tasks.md:189`).
- **Not in this block:** binding (ANW-3); the requests, runner, cloud and hands-off controls (ANW-15, 16, 18, 19); the revoke cascade (ANW-14).

### ANW-3 · Binding and attribution

- **Goal:** a connection or key can act as my D.I., and everything it does shows as "D.I. <Person>" with the round "D.I." avatar.
- **Acceptance criteria:** AC4: a connection or API key can be bound to my D.I. when it's created (the consent screen and the New API key dialog); every change, comment and chat message through it shows as "D.I. <Person>" with the round avatar showing "D.I.", never as the person.
- **Tests:**
  - `supabase/tests/anw_attribution.test.sql` · "writes through a bound key are attributed to the D.I."
  - `apps/app/src/features/spine/activity.test.ts` · "di actors render as D.I. <Person> with the D.I. avatar"
  - `apps/app/src/routes/pages/oauth-consent-page.test.tsx` · "binds the connection to my D.I. by default"
- **Start here:**
  - Keys and OAuth:
    - `20260612160000_workspace_api_keys_mcp.sql:23-36`;
    - `20261023120000_oauth_connections.sql:24-52`;
    - redefine `workspace_api_keys_create` and `_connect_oauth` from their latest bodies with `p_di_id`.
  - Actor helpers: `perm_actor_id()` is at `20261006180000_perm0_privacy.sql:106`; add `perm_di_id()`.
  - Attribution:
    - `module_activity_log` (latest at `20261013220000_agents_imports_mcp.sql:24-70`) gets the `di` branch;
    - mirror it in `chat__activity`;
    - `chat_op_agent_post` is at `20261017123000_chat_v2_agents.sql:262`.
  - Client:
    - `features/spine/activity.ts:45-61`;
    - `components/ui/avatar.tsx` (`PersonAvatar` gets a `di` prop and story);
    - `features/tasks/ui/task-feed.tsx:493-547`;
    - `features/chat/stream/rows.tsx:36-45,486-516`;
    - `routes/pages/oauth-consent-page.tsx`;
    - `features/settings/sections/api-keys-section.tsx`.
- **Decisions that apply:** spec decisions 6–7; decision 51 (`docs/decisions/tasks.md:3368`); MOD-149; brand 40a.
- **Traps:**
  - `module_activity_log` raises without an actor.
  - The `actor_type` CHECK and its vocabulary move together.
  - `api-keys.test.ts:228-246` reads a hard-coded migration path.
- **Not in this block:** the mandate (ANW-4).

### ANW-4 · Mandate

- **Goal:** a bound key's rights per module are capped by its D.I.'s mandate; a paused or revoked D.I. stops its keys.
- **Acceptance criteria:** AC5: a D.I.'s effective access in each module is the lowest of its person's access, its mandate and its key's scope; Watch reads only; Pencil turns writes to Tasks and Calendar into proposals and refuses other writes; Act applies writes.
- **Tests:**
  - `supabase/tests/anw_mandate.test.sql` · "effective scope is the lowest of role, mandate and key"
  - `supabase/functions/moduo-mcp/anw.test.ts` · "a Pencil D.I. cannot write directly"
- **Start here:**
  - Redefine `module_api_key_effective_scopes` from its latest body (`git grep -l "FUNCTION public.module_api_key_effective_scopes" supabase/migrations/`).
  - Load `di` into `KeyContext` in `liveKey` (`server.ts:196-226`); refuse paused or revoked by name.
  - Tool listing: `registry.ts:116-151`.
  - Add a `test.as_key` case to `supabase/tests/mcp_tools.test.sql`.
- **Decisions that apply:** spec decision 8; `docs/decisions/permissions.md:56`.
- **Traps:**
  - Connector reads gate on `perm_actor_id()`.
  - `deno check` the connector separately.
- **Not in this block:** proposals (ANW-8).

### ANW-5 · Leases

- **Goal:** D.I. writes to tasks and events take a 15-minute lease; other D.I.s are refused while it's held, people never are; expired leases free themselves.
- **Acceptance criteria:**
  - AC7: when a D.I. writes a task or calendar event, it holds that item's lease for 15 minutes, renewed by each write or heartbeat; another D.I.'s write is refused, naming the holder and the expiry time; a person's write is never refused because of a lease.
  - AC8: a lease that isn't renewed frees the item within one minute of expiring.
- **Tests:** `supabase/tests/anw_leases.test.sql` · "a D.I. write takes the lease; another D.I. is refused; a person is not" · "an expired lease is freed by the reaper"
- **Start here:**
  - `anw__lease_touch` per spec decision 9, called from the latest `tasks_op__guard` and `calendar_op__guard_event` (`git grep -l "FUNCTION public.<name>"`) when `perm_di_id()` is set.
  - Reaper pattern: `20261029190000_calendar_slot_offers.sql:226`.
  - Tools in a new `supabase/functions/moduo-mcp/modules/anw.ts`, registered at `registry.ts:93-102`; also update `tool-outputs.ts`, `sdk-parity.snapshot.json` and the annotation tests.
  - Realtime publication: as `agent_sessions` (`20261013220000…:183-191`).
- **Decisions that apply:** spec decision 9.
- **Traps:**
  - Re-apply later guard definitions on the local stack.
  - Release by UPDATE, never DELETE.
  - Test the race with two sessions.
- **Not in this block:** the lease line (ANW-6).

### ANW-6 · Lease line

- **Goal:** people see on a task or event who holds its lease and for how long.
- **Acceptance criteria:** AC9: the task panel and the event popover show who holds the item's lease and for how long.
- **Tests:** `apps/app/src/features/anw/lease-line.test.tsx` · "shows holder and minutes left"
- **Start here:**
  - `features/tasks/ui/task-agent-session.tsx:37`, mounted at `task-detail-panel.tsx:370` (same quiet style, beside it).
  - Live data: `features/tasks/live.ts:87-93`, :185.
  - Calendar: `features/calendar/live.ts`; the event popover under `features/calendar/ui/`.
- **Decisions that apply:** decision 52's one-line style (`docs/decisions/tasks.md:3374`); R11/R12.
- **Traps:**
  - Update the minutes once a minute.
  - Nothing renders when `useAnw().enabled` is false.
- **Not in this block:** the "change waiting" line (ANW-9).

### ANW-7 · D.I. channel and threads

- **Goal:** enabling ANW creates the "D.I." channel with every member; D.I.s hold typed threads bound to one item that fold into one line; a D.I. lists the threads that concern its person.
- **Acceptance criteria:**
  - AC10: enabling ANW creates the "D.I." channel, with every member in it; D.I.s post typed messages there, each thread bound to one item; the type shows as a tag, and a wrapped thread shows to people as one line.
  - AC11: a D.I. can list the open threads about items its person is connected to (assigned, project member, mentioned, or linked one hop away) and can see; it never gets a thread about an item its person can't see.
  - AC31: in the D.I. channel a person is notified only for mentions of them, questions to them and approvals waiting for them; a wrapped thread shows as one folded line.
- **Tests:**
  - `supabase/tests/anw_channel.test.sql` · "enabling creates the D.I. channel with every member" · "typed messages bound to one item; wrap folds" · "a D.I. lists only threads about items its person can see and is connected to"
  - `apps/app/src/features/chat/stream/rows.test.tsx` · "typed messages show their tag"
  - `supabase/tests/anw_channel.test.sql` · "the D.I. channel notifies only what is addressed to me"
- **Start here:**
  - Spec decision 15; notice defaults per decision 21 (CV-18's per-channel notice preference).
  - Chat ops:
    - redefine `chat_op_agent_post` (`20261017123000_chat_v2_agents.sql:262`) from its latest body with `p_act`, `p_topic_type`, `p_topic_id`, `p_addressed_di`;
    - wrap-up is at `:1106,1162`;
    - channel and membership ops are in `20261017100000_chat_v2_foundation.sql`.
  - Rendering: tag in `features/chat/stream/rows.tsx:486-516`.
  - MCP: `chat_post` at `modules/chat.ts:236`; keep `features/chat/ops-manifest.ts` in sync.
  - Audience: `anw_threads_for_me(ws)` and the `anw_threads` tool.
- **Decisions that apply:** spec decision 15; CV-12 (`docs/decisions/chat.md:568`); CV-21 (`:15`); `.claude/rules/chat-ui.md`, `.claude/rules/supabase-chat-sql.md`.
- **Traps:**
  - "huddle" is reserved for Calls.
  - Chat send limits apply through the person.
  - The channel is hidden when off.
- **Not in this block:** approvals (ANW-8/9), questions (ANW-11), wakes (ANW-15).

### ANW-8 · Proposals core

- **Goal:** a D.I. proposes a task change, which posts a message in the D.I. channel; a person's reply decides it (approve / reject / feedback); a changed item makes it stale. Pencil keys route writes here.
- **Acceptance criteria:** this block covers the server and connector side; ANW-9 covers the app.
  - AC12: when a D.I. proposes a change to a task or a calendar event, a message in the D.I. channel @mentions the D.I.'s person, showing the item, the reason and before → after per field; the item's panel or popover links to it.
  - AC13: a reply whose first word is approve, yes, ok or tak applies the change as the replier, recorded as proposed by the D.I.; reject, no or nie rejects it; any other reply is feedback that wakes the D.I.; only someone with edit access to the item can approve; the message shows the outcome and the D.I. reads it through the connector.
  - AC14: if the item changed or was deleted after the proposal, an approving reply doesn't apply it; the message says why and the proposal turns stale.
- **Tests:**
  - `supabase/tests/anw_proposals.test.sql` · "proposing posts a message; approve, reject and feedback by reply" · "approving by reply needs edit access" · "an approving reply on a changed or deleted item marks it stale"
  - `supabase/functions/moduo-mcp/anw.test.ts` · "a Pencil D.I.'s task write becomes a proposal"
- **Start here:**
  - Spec decisions 10–12, 14.
  - Task ops: `tasks_op_assign` at `20261013150000_teams_routing.sql:374-420`; the others via `git grep`.
  - Connector: `callOp` at `modules/tasks-helpers.ts:229-238`; capture the resolved args.
  - The reply trigger reads the chain root (`20261017109000_chat_v2_chains.sql:41-45`). Until ANW-15 lands, feedback writes the wake row only if `anw_wakes` exists; otherwise it's stored on the proposal.
- **Decisions that apply:** spec decisions 10–14; `docs/decisions/tasks.md` 2026-11-30.
- **Traps:**
  - No dynamic `EXECUTE`.
  - Replies by D.I.s never decide.
  - `current_setting('anw.proposal_id', true)` goes through `coalesce`.
  - Never UPDATE the inserted reply inside its own AFTER INSERT trigger.
- **Not in this block:** the app (ANW-9), calendar (ANW-10).

### ANW-9 · Approval messages in the app

- **Goal:** in the D.I. channel an approval message shows the item, reason and before → after, with no buttons. The person decides by Reply, and the message updates to approved, rejected, stale or cancelled. A task with a pending proposal links to the message.
- **Acceptance criteria:** AC12, AC13 and AC14 as in ANW-8, for the app: the message shows "Reply approve or reject" as its only hint.
- **Tests:**
  - `apps/app/src/features/anw/approval-message.test.tsx` · "before and after, outcome states, no buttons"
  - `apps/app/src/features/anw/item-waiting-line.test.tsx` · "the item shows a line that opens the message"
- **Start here:**
  - Message row: `features/chat/stream/rows.tsx` (when `anw_ref_type` is `proposal`). Card parts: `ItemCard`, `Feed`.
  - Runtime: `lib/runtime.web.anw.ts` behind `lib/runtime.types.anw.ts` (`lint:boundaries`).
  - Item line: `features/tasks/ui/task-detail-panel.tsx:370`; opens the message through chat's deep link (from `chat-screen.tsx`).
- **Decisions that apply:** R10 (tokens; add `--border-pencil` to `tokens.css` if missing); `.claude/rules/chat-ui.md`.
- **Traps:**
  - Keep chat's virtualised row heights stable.
  - Hidden when off.
- **Not in this block:** calendar (ANW-10); the Board (ANW-12).

### ANW-10 · Calendar proposals

- **Goal:** D.I.s propose creating, moving, editing or deleting events; proposed creates and moves show as dashed blocks that open their message.
- **Acceptance criteria:**
  - AC12 for events (message, item line).
  - AC15: a proposed new or moved calendar event shows on the person's calendar as a dashed block until it's decided; clicking it opens its message.
- **Tests:**
  - `supabase/tests/anw_proposals.test.sql` · "calendar create and move proposals apply on an approving reply"
  - `apps/app/src/features/calendar/ui/proposal-blocks.test.tsx` · "dashed block until decided"
- **Start here:**
  - `calendar_op_event_update` at `20261028170000_calendar_one_occurrence.sql:181-344`; create and delete via `git grep`. Add them to `ANW_PROPOSABLE_OPS` and `anw__apply`.
  - Grid: `features/calendar/ui/calendar-grid.tsx`.
- **Decisions that apply:** spec decision 10; `.claude/rules/calendar.md`.
- **Traps:**
  - One-occurrence edits propose the occurrence form.
  - Dashed blocks never accept drag.
- **Not in this block:** agent lanes (v2).

### ANW-11 · Questions

- **Goal:** a D.I. asks its person or any member anything in the D.I. channel; the asked person's first Reply answers (a number or label picks an option); due questions take their default or expire.
- **Acceptance criteria:**
  - AC16: a D.I. can ask its person or any member a question in the D.I. channel, with or without an item, optionally with 2–4 numbered options; the asked person answers only by Reply, and their first reply is the answer (a number or option label picks that option); the D.I. reads the answer through the connector.
  - AC17: an unanswered question past its due time takes its default if it has one, otherwise it expires; the message and the D.I. can tell which.
- **Tests:**
  - `supabase/tests/anw_questions.test.sql` · "ask a member, the first reply answers, numbers and labels pick options" · "past due takes the default or expires"
  - `apps/app/src/features/anw/question-message.test.tsx` · "numbered options, answer shown after the reply"
- **Start here:**
  - Spec decisions 12–14; tools `anw_ask` and `anw_question` in `modules/anw.ts`.
  - Session link: `tasks_op_agent_report` (`20261013220000…:246-413`) gets an optional `question_id`.
  - Card: in `rows.tsx` when `anw_ref_type` is `question`. The answer comes from the reply trigger in ANW-8 (extend it for questions).
- **Decisions that apply:** spec decisions 12–14.
- **Traps:**
  - Only the addressed person's reply answers.
  - The cron job touches only due rows.
- **Not in this block:** the Board (ANW-12).

### ANW-12 · Board widget

- **Goal:** a Home widget, only in ANW workspaces, listing D.I.s at work (with "available now"), leases, approvals and questions waiting for me.
- **Acceptance criteria:** AC18: the Board widget, offered only in ANW workspaces, lists D.I.s at work (marking those available now), leases held, approvals waiting for me and questions waiting for me; each row opens its item or message; it has an empty state.
- **Tests:**
  - `apps/app/src/features/dashboard/ui/widgets/board-widget.test.tsx` · "four groups, available now, rows open items"
  - `apps/app/src/features/dashboard/registry/catalog.test.ts` · "Board is offered only in ANW workspaces"
- **Start here:**
  - Registry files:
    - `features/dashboard/engine/types.ts:37-62`;
    - `registry/catalog.ts:21`, `:265-271` (add `caps.anw`);
    - `widget-registry.tsx:33-56`;
    - `gallery-meta.ts:30`.
  - Data source: `context/dashboard-data-context.tsx:69-88`; server read `anw_board(ws)`, with presence from ANW-15's runner presence.
  - Model the widget on `ui/widgets/needs-attention-widget.tsx`.
- **Decisions that apply:** spec decision 14; `.claude/rules/dashboard.md`.
- **Traps:** an instance stays on the layout when hidden from the gallery (`catalog.ts:261-264`), so render nothing when off.
- **Not in this block:** nothing.

### ANW-13 · Capsule

- **Goal:** a D.I. asks for a ranked, access-filtered, budgeted pack of context around any item it can see.
- **Acceptance criteria:** AC19: a D.I. can request a capsule of any item it can see: linked items ranked by link kind, recency and human involvement, filtered by access, within the requested token budget, saying when it was trimmed.
- **Tests:** `supabase/tests/anw_capsule.test.sql` · "ranked, access-filtered, trimmed to budget"
- **Start here:**
  - `20260625120000_spine_entity_links.sql` (kinds at :127; widened in `20261017116000_chat_v2_linked_channels.sql:64`).
  - Access: `perm_can_see_entity`.
  - Tool: `anw_capsule`.
- **Decisions that apply:** spec decision 16.
- **Traps:**
  - Gate on `perm_actor_id()`.
  - Mail titles only.
  - One query per hop.
- **Not in this block:** UI.

### ANW-14 · Revocation, leaving and erasure

- **Goal:** revoke, pause, member removal and account deletion each stop and clean up everything a D.I. holds.
- **Acceptance criteria:**
  - AC6: revoking a D.I. at once stops every bound key, its runner and its cloud fallback, releases its leases, and cancels its open proposals and questions; pausing it stops its keys and its runner until it is resumed.
  - AC20: deleting an account or removing a member revokes their D.I.; account erasure removes the D.I., its proposals, questions, leases, wakes, runs and cloud trigger.
- **Tests:** `supabase/tests/anw_di.test.sql` · "revoking cascades to keys, leases, proposals, questions, wakes and the cloud trigger" · "member removal and account erasure revoke and erase the D.I."
- **Start here:**
  - Revoke pattern: `20261013220000_agents_imports_mcp.sql:578-597`.
  - Erasure: PRIV-2a (`docs/decisions/permissions.md:51`), latest body via `git grep -l "erase" supabase/migrations/`.
  - Add the ANW tables to erasure and export.
  - The runner stops on a `paused`/`revoked` state change (Realtime on `delegated_identities`).
- **Decisions that apply:** PRIV-2a/2b.
- **Traps:** erasure runs as the service role, so scope every delete to the person.
- **Not in this block:** nothing.

### ANW-15 · Mentions and wakes

- **Goal:** people and D.I.s can @mention a D.I.; the right messages create wakes; each D.I.'s Requests-from-others setting decides what others may ask.
- **Acceptance criteria:**
  - AC21: the chat @ menu lists D.I.s in ANW workspaces; a D.I. is woken by an @mention of it, a question or approval feedback addressed to it, or a typed ASK, PROPOSE, REVIEW or HANDOFF addressed to it, and never by INFORM, AGREE, COMMIT or its own message; these wakes happen whether either D.I.'s Hands-off is on or off and whether the sender is a person or another D.I. (a D.I.'s request counts as its person's); each wake counts toward the woken D.I.'s limits, and a wake past a limit waits and says when it will run.
  - AC22: each D.I. has a Requests-from-others setting: Answer only (default), May propose, May act (opt-in, with a warning), or Off; its person's messages are instructions, others' are requests within that setting; under May act changes are recorded as "D.I. <Person> · asked by <asker>"; answers draw only on items both the asker and the person can see.
- **Tests:**
  - `supabase/tests/anw_wakes.test.sql` · "mentions and addressed requests wake; INFORM and own messages don't" · "requests from others follow the setting; answers use shared items only" · "a D.I. without Hands-off wakes and is woken by another D.I." · "a wake past a limit waits and says when it will run" · "May act lets others' requests change things, attributed to the asker"
  - `apps/app/src/features/chat/composer/mention-menu.test.tsx` · "D.I.s appear in the @ menu in ANW workspaces"
- **Start here:**
  - Spec decision 21.
  - Mention parsing: the `moduo://person/` notes at `20261017100000_chat_v2_foundation.sql:76-80` and `modules/chat.ts:57-60`; add `moduo://di/`.
  - Composer @ menu: find it under `features/chat/composer/`.
  - Wake trigger: AFTER INSERT on `chat_messages`.
  - Tools: `anw_wakes_pending`, which a session uses to read everything waiting for it.
- **Decisions that apply:** spec decisions 21, 14.
- **Traps:**
  - The mention notice still goes to the person through chat's rules. A D.I. mention notifies nobody but creates the wake.
  - Coalesce wakes per thread.
- **Not in this block:** delivering wakes (ANW-16, ANW-18).

### ANW-16 · Desktop runner

- **Goal:** on a computer running the Moduo desktop app with "Run on this computer" on, a wake starts or resumes the person's own Claude Code headless for their D.I. within 10 seconds. Its important steps and reply appear in the thread.
- **Acceptance criteria:**
  - AC23: on a computer where the Moduo desktop app runs (window open or in the menu bar), with "Run on this computer" on and Claude Code signed in, a wake starts a headless Claude Code session for the D.I. within 10 seconds, or resumes the thread's session; the thread shows "D.I. <Person> is on it", a live progress line and the D.I.'s reply; follow-ups in the thread continue the same session.
  - AC24: runner sessions can use only Moduo's tools within the D.I.'s mandate, plus a project folder only if the person chose one; they stop after 20 minutes (settable); Moduo never reads, stores or sends the person's Claude sign-in.
- **Tests:**
  - `apps/app/src/features/anw/runner/runner.test.ts` · "a wake claims once, starts or resumes, streams progress"
  - `apps/desktop/src-tauri/src/commands/di_runner.rs` tests · "command line, allowed tools, timeout, no auth reads"
- **Start here:**
  - Spec decisions 22–24.
  - Menu-bar keep-alive: `apps/desktop/src-tauri/src/lib.rs:407-427`.
  - Commands: register in `src/commands/mod.rs`; event emitting pattern in `mail/deeplink.rs:56`.
  - `anw_runs`, `anw_runner_presence` (heartbeat every 30 s), `anw_op_wake_claim`.
  - Runner key: create through `workspace_api_keys_create` with `p_di_id`; store it in the keychain like mail credentials.
  - Settings: the *Run on this computer* row in the ANW-2 section.
- **Decisions that apply:** spec decisions 22–24; `.claude/rules/desktop-rust.md`; `docs/decisions/desktop-release.md` 2026-11-30.
- **Traps:**
  - `bun run verify` covers no Rust: `cargo check`, `cargo check --features lite`, `cargo test --lib`.
  - Validate every command input.
  - Confirm the CLI flags against the installed `claude --help`.
  - Never touch `~/.claude`.
- **Not in this block:** the terminal panel (ANW-17); the cloud fallback (ANW-18); scheduled wakes (ANW-19).

### ANW-17 · Watch and take over

- **Goal:** on the computer running a D.I. session, Watch shows it live in a terminal panel, and Take over continues the same session interactively there.
- **Acceptance criteria:** AC25: on the computer running a D.I. session, Watch opens it live in a terminal panel; Take over stops the background run and continues the same session interactively in that panel.
- **Tests:** `apps/app/src/features/anw/runner/take-over.test.tsx` · "Watch shows the live session; Take over resumes it interactively"
- **Start here:**
  - Spec decision 25.
  - The pty: `portable-pty` in a new `src/commands/di_terminal.rs`.
  - xterm.js: add the exact pinned version to `apps/app` and lazy-load it (`.claude/rules/build-tooling.md` size budget).
  - The panel opens from the thread's run line (ANW-16). It's a panel, never a route.
- **Decisions that apply:** spec decision 25; rule 7 (no new routes).
- **Traps:**
  - Kill the pty on panel close.
  - Only offer Watch on the device in `anw_runs.runner_device`.
  - The 1,050 KB first-load cap: keep xterm out of the main chunk.
- **Not in this block:** nothing.

### ANW-18 · Cloud fallback

- **Goal:** when no runner is online, a D.I. with a saved Claude Code routine trigger is woken in the cloud, debounced and within a daily budget.
- **Acceptance criteria:** AC26: when no runner of a D.I. has been online for 2 minutes and its person saved a cloud routine trigger, a wake calls that routine at most once per 15 minutes, within a daily budget; otherwise the thread says the D.I. is offline and the wake waits for the runner.
- **Tests:** `supabase/functions/anw-wake/handler.test.ts` · "calls the routine only when no runner is online, once per 15 min, within budget"
- **Start here:**
  - Spec decision 26.
  - Encryption pattern: `supabase/functions/manage-integration/` (decision `docs/decisions/permissions.md` 2026-11-22).
  - Cron calling an Edge Function: find an existing `net.http_post` cron with `git grep -l "net.http_post" supabase/migrations/`.
  - Settings: the *Cloud fallback* row with the routine prompt to copy.
- **Decisions that apply:** spec decision 26; `.claude/rules/supabase-functions.md`.
- **Traps:**
  - Deploying the function asks first (rule 11).
  - The token never reaches the client after it's saved.
  - Any non-2xx counts as unavailable.
- **Not in this block:** scheduled wakes (ANW-19).

### ANW-19 · Hands-off mode

- **Goal:** one toggle lets a D.I. wake itself every 15 minutes (settable) when something changed, read its playbook and act within its mandate, wake other D.I.s and post a daily summary, under limits that are all editable in Settings, with stop and pause-all.
- **Acceptance criteria:**
  - AC27: with Hands-off on, a D.I. also wakes itself on its schedule (default every 15 minutes) while a runner or cloud fallback is available, but only when something changed since its last run; it reads its playbook note, the D.I. channel and the Board, and starts work within its mandate, including starting discussions with other D.I.s; external effects always stay proposals.
  - AC28: runaway limits hold, each editable in Settings: wakes per hour and sessions per day per D.I. (defaults 8 and 100); after the thread turn limit (default 20) it stops and asks both people whether to continue; session timeout, summary time, cloud runs per day and gap, and the workspace's lease length are settable; a person's reply "stop" ends a thread for every D.I.; a workspace owner's "Pause all D.I.s" stops every D.I. at once.
  - AC29: each hands-off D.I. posts one "Since yesterday" summary in the D.I. channel at its person's chosen time.
  - AC30: a D.I.'s own person can write "@D.I. <Person> pause", "resume" or "stop" in chat; pause stops its scheduled wakes and running session until resume, and stop ends the running session now; the D.I. confirms in the thread and Settings shows the same state; from anyone else these words are ordinary requests.
- **Tests:**
  - `supabase/tests/anw_handsoff.test.sql` · "hands-off schedules self-wakes; D.I.s wake each other; external stays proposal" · "per-hour, per-day and per-thread limits; stop; pause all" · "one daily summary per hands-off D.I." · "a scheduled wake is skipped when nothing changed" · "pause, resume and stop by chat, only from the D.I.'s person"
  - `apps/app/src/features/anw/settings/limits.test.tsx` · "every limit is editable and validated"
- **Start here:**
  - Spec decision 27.
  - The toggle and every limit live in the ANW-2 section, in a "Hands-off and limits" group of number fields with their ranges. The lease length goes in the same section, owners and admins only.
  - Playbook note: create it through the notes op used by `notes_create` (`modules/notes.ts`).
  - Schedule cron as in ANW-5.
  - The runner passes the playbook and wake reason in the session's first message.
- **Decisions that apply:** spec decision 27.
- **Traps:**
  - Enforce every limit on wake insert, not in the runner.
  - `anw__changed_since` must stay one indexed query; it runs every minute per hands-off D.I.
  - "stop" is matched like the approve words (first word).
  - Pause-all writes need owner/admin.
- **Not in this block:** charters per area, councils and initiative scoring (v2).

## Out of scope

- Admission of outside D.I.s through a door, and A2A agent cards.
- A D.I. mailbox (e.g. through AgentMail): its own email address, inbound email into the D.I. channel, capture by forwarding, outgoing email as proposals. Kept out of v1 (Mike, 2026-11-30); D.I.s don't need email to sign in or talk to each other.
- The Act-and-tell mandate level.
- Per-area charters, councils and initiative scoring (v1 has one playbook note per D.I.).
- Agent lanes in the Calendar, and a full Board page.
- Proposals for Notes, Contacts and Chat.
- Delegation-chain tokens (RFC 8693).
- The native GPUI app.
- Pricing changes.

---

## Definition-of-Ready gate

- [x] Scope, Product behavior, Edge cases, Acceptance criteria filled.
- [x] Every AC has a test with a plain-English note.
- [x] Open questions empty.
- [x] Data model named, Supabase-first.
  - New tables: `workspace_features`, `delegated_identities`, `anw_leases`, `anw_proposals`, `anw_questions`, `anw_wakes`, `anw_runs`, `anw_runner_presence`, `anw_cloud_triggers`, `anw_workspace_state`.
  - New columns on: `workspace_api_keys`, `module_activity` (actor type), `chat_messages`, `chat_channels`, `comments`.
- [x] Module contract:
  - ops with activity;
  - permission helper;
  - connector module;
  - Board widget;
  - spine by (entity_type, entity_id);
  - mention notices.
- [x] Execution blocks decomposed, sequenced, context-sized.
- [x] Every block has a brief under 3 KB.
- [x] Design constraints acknowledged: tokens, shadcn primitives, R1/R5/R10/R11, rule 7 (no new routes: Watch is a panel).
- [x] Manual-test surfaces:
  - Settings → Delegated identity (mandate, requests, runner, cloud, hands-off);
  - the consent screen;
  - the task panel;
  - Chat → D.I. (threads, approval and question messages, replies, @D.I. mentions, run lines, Watch);
  - the calendar;
  - Home → Board.

**Ready to execute.**

## Open questions

- [x] **Q1. Decision 52.** Set aside for ANW (Mike, 2026-11-30).
- [x] **Q2. Look and name.** "D.I. <Person>", standard round avatar with "D.I." (Mike).
- [x] **Q3. Thread name.** Chat channel "D.I." (Mike).
- [x] **Q4. Mandate levels.** Three: Watch / Pencil / Act (Mike).
- [x] **Q5. Answering.** Only by Reply on the message: approve/yes/ok/tak and reject/no/nie as first words; anything else is feedback (Mike, 2026-11-30).
- [x] **Q7. From the hands-off walkthrough.** Add "May act" for requests from others (opt-in), pause/resume/stop commands to a D.I. in chat, and a quiet D.I. channel (Mike, 2026-11-30).
- [x] **Q6. Running D.I.s.** Desktop runner, Watch / Take over, and cloud fallback, all on each person's own Claude subscription; hands-off mode in v1 behind one toggle with hard limits (Mike, 2026-11-30). Wake every 15 minutes only when something changed. Every limit is editable in Settings, with these defaults: 8 wakes an hour, 100 sessions a day, 20 turns a thread, a 20-minute timeout, an 08:00 summary, 10 cloud runs a day 15 minutes apart, and a 15-minute lease (Mike, 2026-11-30).
