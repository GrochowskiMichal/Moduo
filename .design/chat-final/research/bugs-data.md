## Chat data-layer bug hunt (read-only, origin/develop 5f1cdf001)

I edited nothing, committed nothing, and didn't reset or stop the stack. I ran only read-only SQL and EXPLAIN on the shared local stack.

**Caveat:** the local DB is behind head. Its newest applied migration is around 20261122, so none of the `anw_*` migrations or `20261201103000_catchup_done_seen_bound.sql` are applied. Findings that touch those files come from reading the migration files, not from the live DB. The local data is tiny (88 messages), so the EXPLAINs show which index ranges are used, not timings. Two subagents covered the server SQL; I spot-checked their top claims against the code.

---

### Client: store, realtime, timeline, notices

**1. MAJOR: a long message can go blank live after a reaction, reply, pin or wrap-up, and stays blank on that device (confidence 7; depends on an unverified Realtime behaviour, see below).**
- **Where:**
  - `apps/app/src/features/chat/realtime.ts:120-124`: an UPDATE payload goes straight through `mapMessage`.
  - `mappers.ts:164`: `body: str(r.body) ?? ""`.
  - `store/store.ts:1091`: `landRow` keeps a row when its `updatedAt` is newer.
- **Cause:** all chat tables have the default replica identity (`relreplident = d`, checked). `realtime.apply_rls` fills unchanged TOAST columns from the old record only. With the default identity, the old record holds just the primary key. wal2json v2 leaves unchanged out-of-line TOAST columns out of an UPDATE. So for a message whose `body` is stored out of line, any update that doesn't touch the body arrives without `body`. The limit is 8,000 characters, and `body_text` and `search_tsv` sit on the same row, so a message of a few thousand characters is likely to be stored out of line.
- **What the user sees:** the row is mapped with `body: ""` and a newer `updatedAt`, so it lands, is drawn empty and is written to the device copy. It never heals by itself: a later delta or page read has the same `updatedAt`, `isNewerRow` turns it away, and it stays blank until the row changes again. A chain root's `reply_count` changes with every reply, so long roots are hit hardest.
- **Repro:**
  1. Send a message of about 6,000 characters of non-repeating prose.
  2. Have another person react to it while you have the conversation open.
  3. The body disappears.
- **Not verified:** there are no out-of-line chat rows locally (the TOAST table is empty), so the Realtime payload itself is the assumption. Confirm with one update on a long row.
- **Fix:**
  - In `realtime.ts`, for an UPDATE that lacks the `body` key, merge the missing fields from the held row, or treat the event as "re-read this id".
  - Alternatively, set `REPLICA IDENTITY FULL` on `chat_messages`; this costs more write-ahead log.

**2. MAJOR: the New pill sits above a message you already read, on the first open of a conversation on a device and after every sign-out (confidence 8).**
- **Where:**
  - `store/store.ts:1267-1276` (`markKey`): when the read-mark row isn't held, it returns `{ at: lastReadAt, id: "" }`.
  - `store.ts:1301` sets `newAfter` from that before any rows exist.
  - `store.ts:1368` re-resolves it only `if (!conv.newAfter)`, so the stand-in is kept.
  - `timeline.ts:186`: `compareKeys({at:M.at, id:""}, keyOf(M)) < 0` is true for the read message M itself.
- **Repro:**
  1. Read a conversation to the end on device A, where the last message is from someone else.
  2. Sign out and in on B (the sign-out wipes rows), or open it for the first time in a new browser.
  3. Open the conversation: "New" sits above that last, already-read message, with nothing unread.
- No test covers a first open with an existing mark (`store.test.ts:506` covers only returns).
- **Fix:** in `markKey`, use `id: member.lastReadId ?? "ffffffff-ffff-ffff-ffff-ffffffffffff"` (the read message's own key, or the server's time-only rule). Or re-resolve `newAfter` in `readNewest` while it is still the stand-in.

**3. MAJOR (rare trigger): sends queued offline hit the sending limit and turn into "Not sent · Retry" (confidence 8).**
- **Where:** `store/outbox.ts:17-20`.
  - `PT429` isn't in `REFUSAL_CODES` and doesn't match the network words, so it counts as a refusal.
  - `chat_send_limit` allows 10 sends per 10 s and 30 per 60 s.
  - The drain sends back to back.
- **Repro:** write 12 or more messages while offline, then reconnect. The 11th and later become "Not sent", each needing a manual Retry, and they then go out after anything sent in between.
- **Fix:** treat `PT429` as a back-off. Pause the drain for about 10 s and continue, without marking entries failed.

**4. MINOR: with two tabs open, one tab's stale drafts overwrite or bring back the other's (confidence 7).**
- **Where:** `store.ts` `metaRecord`, `Object.assign(drafts, this.drafts)` (about line 2352).
- **Cause:** each tab writes back every draft it hydrated, not only the ones it changed.
- **Repro:**
  1. Open tabs A and B.
  2. In B, extend X's draft, or send it.
  3. Anything that persists A's metadata (a live message) writes A's old draft back.
  4. X's composer then shows the old text, or a draft of a message already sent.
- **Fix:** track the draft keys this tab changed (as `clearedDrafts` does for removals) and write only those over the stored ones.

**5. MINOR: drafts and read marks are lost when the tab or app closes within about a second (confidence 7).**
- **Cause:**
  - A draft waits 400 ms in the composer (`chat-composer.tsx:376`) plus 800 ms in the store (`persistMs`, `store.ts:2297`).
  - A read mark waits 600 ms (`store.ts:1696`).
  - There is no `pagehide` flush in chat; only `tasks/folds.ts` has one.
- **Symptom:** the last words typed are missing after Cmd-W or a reload, and a conversation you just read is unread again on the next launch or on other devices.
- **Fix:** on `pagehide`, or `visibilitychange` to hidden:
  - call `flushDraft`;
  - call `store.persistNow()`;
  - flush the marks with `fetch` set to `keepalive`.

**6. MINOR: memory grows while Chat is closed (confidence 7).**
- **Where:** `app-chrome.tsx` holds the store for the whole app. `landRow` (`store.ts:1090-1096`) calls `ensureConv` for any conversation in `held`, which includes ones registered only in the device metadata. `trimOthers` runs only from `open()`, and from `runDelta` only when `openId` is set; `close()` clears `openId`.
- **Symptom:** on a desktop left in the menu bar on Tasks for days, every live message in every held conversation stays in `rows`, `where` and `landedAt`. Each arrival also re-sorts that conversation's whole window (`windowView`), and clears every chain view.
- **Fix:** trim in `runDelta`, `landRow` or `close()` even when `openId` is null, keeping the newest `MEMORY_KEEP` rows.

**7. MINOR: the echo of your own read mark moves the local mark backwards, so the badge flickers (confidence 6).**
- **Where:** `store.ts:1597-1605`. `liveMember` replaces `mine` wholesale.
- **Repro:**
  1. `markSeen(m5)` is flushed.
  2. You scroll on to m8, whose flush is still pending.
  3. The Realtime echo of m5 arrives: `mine` goes back to m5, and `countsSoon` reads 3 unread for the conversation that is open.
  4. It recovers after the m8 flush and its echo.
- **Fix:** while a local mark is pending, keep the later of the local and server marks.

**8. MINOR: a conversation whose first open failed offline never loads after reconnecting (confidence 6).**
- **Where:** `store.ts:1324-1333` and `onOnline` (`799-810`).
- **Cause:** when `readNewest` fails, the conversation stays `loaded=false`. Neither `sync("online")` nor `boot()` re-opens `openId`, and `loadOlder` needs `conv.lo`, which is null without a device page.
- **Symptom:** an empty or partial stream (only the rows the delta brought) until you switch away and back.
- **Fix:** in `runSync` and `boot`, if `openId`'s conversation is neither loaded nor loading, call `open(openId)`.

---

### Server logic (subagent; #9 checked against the SQL)

**9. MAJOR: Catch up "Done" does nothing when the item's newest message was deleted and anything else lies in between (confidence 8).**
- **Where:**
  - `20261201103000_catchup_done_seen_bound.sql:70-76`.
  - `chat__read_covers` (`20261017106000_chat_v2_catchup.sql:163-177`) requires that no live message anywhere in the channel lies between the message shown and the deleted one.
  - `catchup-store.ts:201` sends the stand-in message `chat_catchup_open` showed.
- **Repro:**
  1. Carol posts R.
  2. Alice replies r1.
  3. Bob posts S at the top level.
  4. Alice replies r2, then deletes it.
  5. Carol presses Done: the op returns 0, the item comes back and the badge stays.
- **Fix:** when the item's message is deleted, check only the item's own scope: the chain's replies, or others' messages for Every-message items.

**10. MINOR (borderline MAJOR): the Catch up count leaves out items Catch up lists (confidence 7).**
- **Where:** `chat_unread_counts.open_items` (`20261017123000_chat_v2_agents.sql:856`) joins active memberships only, and the client's `catchupCount` (`shell/chat-tab.ts:24-28`) skips non-members too.
- **Repro:** an @mention in a public channel you aren't in, or one you left. You get a push and an item, but the switcher, dock and tab counts stay at 0.
- **Fix:** count open items per readable conversation, not per membership.

**11. MINOR: a message put off with Later is still emailed as "waiting" (confidence 7).**
- **Where:** `chat__queue_waiting_emails` (`20261017107000:783,815`) ignores `later_until`.
- **Fix:** add `AND (k.later_until IS NULL OR k.later_until <= p_now)`.

**12. MINOR: undoing a delete within the 8 s push wait loses the push for good (confidence 7).**
- **Where:** `chat__notices_follow_message` (`20261017107000:582`) deletes the unpushed deliveries, and `chat_op_restore` doesn't put them back.
- **Fix:** hold the deliveries on delete and release them on restore.

**13. MINOR: the D.I. room's counts ignore the room's quiet rule (confidence 6; read from files, the anw migrations aren't applied locally).**
- **Where:** `chat_unread_counts` is still defined last in `20261017123000`; no later migration re-cuts it.
- **Symptom:**
  - Sidebar numbers appear for @everyone and chain replies that fan-out deliberately keeps quiet.
  - With ANW switched off, its open items still count in the switcher and dock, while Catch up hides them and Done can't reach them.
- **Fix:** apply the `anw_room` and feature gate in `mine` and `items`, and mirror it in the client's `countArrival`.

**14. MINOR: posts from the D.I. runner are "own" on the server but "new" on the client (confidence 6).**
- **Where:** `anw__runner_post` (`20261201200000_anw_runner.sql:127-158`) inserts `author_kind='api_key'` with `api_key_id NULL`.
- **Symptom:** the client's `ownWriting` and `timeline.ts:80` show the New pill and add to the badge, then the next server recount resets it, so the badge flickers.
- It also skips bumping `last_message_at`, `reply_user_ids` and `chat__reopen_chain`.
- **Fix:** decide whether such a post is new to its person, apply that on both sides, and do the bookkeeping `chat_op_agent_post` does.

---

### Performance (subagent, EXPLAINed)

**15. HIGH: `chat_unread_counts` reads every message ever posted in each of your conversations, on every call (confidence 9).**
- **Where:** `20261017123000_chat_v2_agents.sql:832`.
- **Cause:** the read-mark test (`CASE WHEN mark_id IS NULL THEN … ELSE (created_at,id) > … END`) is applied only as a filter; the index scan is bounded by `channel_id` alone.
- **When it runs:** at boot, every 90 s, 400 ms after each mark or Catch up burst, and once per other workspace.
- **Fix:** compute `(b_at, b_id)` once in `mine`, using `'ffffffff-…'` when there's no mark id, and filter on `(m.created_at, m.id) > (b_at, b_id)`. This was checked to become an index range.

**16. MEDIUM: one full `chat_unread_counts` per other workspace, of which only the `catchup` column is used (confidence 8).**
- **Where:** `lib/notices/chat-counts.ts:57`, triggered from `notice-deliveries.tsx:338`.
- **When:** up to 25 workspaces, on mount and after each Catch up change.
- **Fix:** one RPC that groups open items by workspace.

**17. MEDIUM: `chat_people` reads every message in every readable conversation just to collect author ids (confidence 7).**
- **Where:** `20261017104000_chat_v2_conversation_ops.sql:1084`.
- **When:** every sidebar read.
- **Fix:** take distinct authors per workspace via a `(workspace_id, author_id) WHERE kind='message'` index, then check each against the readable set.

**18. LOW: `chat_catchup_open` checks access once per item, which the repo's own chat SQL rule forbids (confidence 8).**
- **Where:** `20261017123000:945`.
- **Fix:** compute `chat__readable_channel_ids` once.

**19. LOW: `chat_sync_ids` with `p_since` NULL scans the whole workspace on a device's first access check (confidence 6).**
- **Where:** `20261017118000:792`.
- **Fix:** add a partial index `(workspace_id, updated_at) WHERE kind='event'`.

---

### Security

One private hygiene item, kept out of the repo.

---

### Checked and clean (one line each)
- **Sends:** `chat_op_send` is idempotent on the client id, under concurrency too, and the echo-versus-answer races in `landRow` and `drainOutbox` are handled (edits and deletes made while a send is on its way are replayed once).
- **Delta sync:** pages by `(updated_at, id)` keyset with a 5-minute lookback, and every write bumps `updated_at`.
- **Read marks:** `chat_op_mark_read` only moves forward.
- **Unread counts:** exclude your own and deleted messages, left channels and muted chains.
- **Notifications:** fan-out skips the actor, so there is one ring per person per send.
- **Push:** `push-send` re-checks that the message is live and readable at send time.
- **Typing:** entries expire after 6 s with a 3 s throttle, so they can't stick.
- **Presence:** re-tracks after a rejoin.
- **Hot-path indexes:** present; `index_hygiene` dropped nothing on a hot path.

### Not covered
- `features/chat/find/` (whether an older search response can land after a newer one).
- `lib/notices/browser-push.ts`.
- `store/presence-self.ts`.
- `chat_op_move_messages` internals.
- The anw proposal and question triggers beyond scanning them for raises.
- Beyond the per-conversation key range and eviction, `device-copy.ts` was only skimmed.
