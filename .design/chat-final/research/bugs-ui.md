## Status
I did a read-only audit of the Chat UI and changed or committed nothing. The worktree is clean apart from two untracked items that I didn't create: `.design/chat-final/` and `e2e/tests/support/audit-seed.local.ts`. I briefly copied a Playwright measuring script into the worktree and deleted it.

I found no BLOCKERs, 9 MAJOR bugs and 11 MINOR ones. One finding (#2) is **measured** in Chromium/WebKit with the app's Geist font. Every other finding is **read from code**, and its confidence reflects that.

What I covered: `stream/*`, `composer/*`, the composer side of `files/*`, `markup-v2/tokens.ts` and the message body, `shell/chat-sidebar.tsx` plus the stream and composer wiring in `chat-screen.tsx`, `panel/chain-item.tsx`, `find/find-bar.tsx`, the store's send, window and open paths, and the shared mention menu.

What I didn't cover in depth: `catchup-view`, `details-view`, `files-view`, `chat-search-view`, `dialogs/*`, `conversation-states`, `conversation-toolbar`, `markup-v2/parse.ts`.

---

## Bugs

### MAJOR

**1. Jumping to a message that's already loaded does nothing (no scroll, no highlight).** `shell/chat-screen.tsx:390-399`, `stream/message-stream.tsx:394-416`. Confidence 8.
- **What the user sees:** In the conversation's Search (find bar), Enter or ↑↓ onto a recent match updates the URL (`m=`) but the stream doesn't move or light up. The same happens for any open-at-message path that lands on a message already inside the loaded ~50: Catch up's "open in conversation", notices, Mentioned in, pins.
- **Cause:** The landing effect returns early when `streamWin.rows` contains the id, and only `openAt` sets `conv.target`, which is the only thing the stream reacts to. Picking the same hit twice also does nothing, because both `landed.current` and the stream's `landedOn` are never reset.
- **Repro:** Open a busy channel, open Search in this conversation, type a word from a message about 20 rows up.
- **Fix:** When the id is in the window, call `streamRef.current?.jumpTo(messageId)` (after layout), and key `landed`/`landedOn` on a nonce, not the id. The e2e (`e2e/tests/chat-search.spec.ts:219-224`) checks only the URL. Add a `[data-target]` / in-viewport assertion.

**2. The hover time on grouped rows overflows into the message text (12-hour clocks).** `stream/rows.tsx:509-516`. Confidence 8, measured.
- **What the user sees:** Hovering a continuation row shows the time overlapping the first letters of the message, and the time is left-aligned rather than right-aligned.
- **Cause:** The time sits in the avatar column: 32 / 28 / 24 px wide by density, with a 12 / 10 / 8 px gap. Measured in Geist 11 px tabular: "10:30 AM" is 49.3 px, "9:05 AM" 42.7 px, "10:30" 29.6 px. Overflowing text with `text-right` + `nowrap` is start-aligned and spills right. That overlaps the text by about 5 / 11 / 17 px. In 24-hour time it still spills (misaligned) at compact and dense, but doesn't reach the text.
- **Fix:** Use a shorter format for the gutter (Slack shows "10:30" without AM/PM), or let the time hang to the left: `justify-self-end` with `direction: rtl`, or an absolute `right-0` box wider than the column.

**3. Messages with files jump in height when opened, and every sent file flickers.** `files/message-files.tsx:213-220`, `stream/message-stream.tsx:101`. Confidence 8.
- **What the user sees:**
  - While a message's file list loads, it always draws one 360×240 grey box. A zip or doc then collapses to a 48 px chip; several images stack and grow; a small screenshot shrinks.
  - Sending a picture goes from a 48 px upload chip (`UnsentFiles`), to the 240 px grey box (new id, not cached), to the fitted image.
- **Fix:** Carry the first file's shape and size on the row (from the outbox for your own sends; from the message row or the files batch for others). Alternatively, seed the files cache from the outbox when the send lands, and size the placeholder per shape. Base `estimate()` on the shape too.

**4. The reply chain panel drops files, reactions and Retry/Delete.** `panel/chain-item.tsx:105`. Confidence 9.
- **What the user sees:** In the right panel's chain:
  - A reply's pictures and files are not drawn at all. A files-only reply shows just a name and time.
  - Reaction chips look clickable (hover fill) but do nothing.
  - A failed reply's Retry and Delete buttons do nothing.
- **Cause:** `handlers = { onPersonClick, onJumpTo, onUnmarkDecision }` is missing `renderFiles`, `onReact`, `onRetry` and `onDiscard`. `rows.tsx:561-571` calls them optionally.
- **Fix:** Pass the same handlers the stream gets. Pass `disabled` to `Reactions` whenever `onReact` is absent.

**5. The chain panel never scrolls to the newest reply.** `panel/chain-item.tsx:159`. Confidence 8.
- **What the user sees:** A long chain opens at the root. After you reply, your reply lands below the fold. New replies arriving also stay out of view.
- **Fix:** Open scrolled to the end (or to the first unread). Stick to the bottom when already there and a reply arrives, or when you send.

**6. A "New" pill appears above messages that arrive while you're watching.** `timeline.ts:179-191`, `store/store.ts:1292-1301`. Confidence 7.
- **What the user sees:** Open a fully-read DM and chat back and forth. The other person's first new message gets a "New" divider above it, which also breaks the author grouping, and it stays for the rest of the session.
- **Cause:** `newAfter` is fixed at open ("never moves while open"). This follows the spec literally, but Slack and Discord show no divider for messages that land while you're at the bottom.
- **Fix:** When the reader is at the end and `newAfter` is at or after the newest message at that moment, advance `newAfter` with arrivals. Or, in `buildStream`, skip the pill when no message after the mark existed at open.

**7. The `@`, `/` and `#` menus float far above the caret.** `spine/editor/mention-menu-plugin.tsx:173-178`. Confidence 8.
- **What the user sees:** The chat composer sits at the window's bottom, so the menu always flips up. It is placed at `caret.top − 8 − 320` (MENU_MAX_HEIGHT), but it is content-sized (`max-h-80`). A two-result menu hangs about 220 px above the caret, and as you type and results shrink, its bottom edge climbs away.
- **Fix:** When flipped, position by `bottom: innerHeight − caret.top + 8` (or measure the box with `menuBoxRef` and re-place it).

**8. Keyboard reacting is impossible.** `stream/message-actions.tsx:98-115`. Confidence 8.
- **What the user sees:** Select a message and press `+`. The menu opens with the quick-reaction row on top, but ↑↓ only walk the menu items and Radix Menu blocks Tab (`react-menu` `index.mjs:340`), so the emoji buttons can't be reached.
- **Fix:** Make them `DropdownMenuItem`s in a horizontal group, or use a roving group with ←→.

**9. The hover toolbar is hidden for the top message in view.** `global.css:919-942`, `stream/message-actions.tsx:227`. Confidence 7.
- **What the user sees:** The toolbar sits 16 px above its row (`-top-4`). For a row near the top, it is under the stuck day header (z-index 1 beats it, because each item's `contain: layout` traps the toolbar's z-10). It is also faded out by the stream's 28 px top mask.
- **Repro:** Scroll so a message sits just under the top edge, then hover it.
- **Fix:** When the row's top is within about 48 px of the scroller's top, place the toolbar inside the row (Slack does this).

### MINOR

**10. Picking ⋯ → Reply leaves focus on the ⋯ button instead of the composer.** `stream/message-actions.tsx:91-97`. Confidence 6.
- The menu has no `onCloseAutoFocus`, so Radix refocuses the trigger, which is still mounted because the row stays hovered. Typing then goes nowhere.
- **Fix:** `onCloseAutoFocus={e => e.preventDefault()}` when the verb moved focus elsewhere.

**11. An open ⋯ menu re-opens after scrolling away and back.** `stream/message-stream.tsx:506, 241-263`. Confidence 6.
- If you scroll more than 6 rows past a row whose ⋯ menu is open (the menu is `modal={false}`, so wheel scrolling works), the row unmounts without `onOpenChange(false)`. `menu` stays set: scrolling back pops the menu open again, the toolbar sticks, and the feed's blur never clears the selection.
- **Fix:** Keep `menu.key`'s index in `rangeExtractor` (as with editing), or clear `menu` when the row leaves the range.

**12. Right-click kills the native menu everywhere on a row.** `stream/message-stream.tsx:962-966`. Confidence 8.
- `preventDefault` is called even inside the in-place edit box (no spellcheck suggestions or paste), on links (no "Copy link address"), and on rows where no menu can show (editing; archived conversations where `canUseTools` is false). In those cases right-click does nothing at all.
- **Fix:** Bail out for `[contenteditable]`, for `a[href]` (or add link items), and when no toolbar can render.

**13. The toolbar stays on the wrong row, or two show at once.** `stream/message-stream.tsx:929-933, 961`. Confidence 8.
- `hovered` is set only by message rows. Over a day separator, event line, deleted row or the person gap, the row's hover fill is gone but its toolbar stays.
- With a keyboard-selected row, hovering another row shows two toolbars.
- **Fix:** Set `hovered` from every stream item (null for non-messages). Let hover win over selection while the pointer moves.

**14. The composer placeholder sits 4 px right of the caret.** `composer/chat-composer.tsx:752 vs 756`. Confidence 8. The editor's text starts at `px-1` (4 px), but the placeholder is `left-1` plus `px-1` (8 px). Fix: `left-0`.

**15. The Send button stays grey for a files-only message.** `composer/chat-composer.tsx:814`. Confidence 9. It is lit by `!empty` only. Fix: `!empty || hasFiles`.

**16. The stuck day header looks half-faded with text showing above it.** `stream/rows.tsx:67`. Confidence 7. The `pt-3.5` band above its `bg-card` is transparent, so message text scrolls visibly above the label. The label itself sits inside the 28 px top fade. Fix: put the background on the outer element, and offset the sticky top or the mask so the label is fully opaque.

**17. Reply quotes pop in late.** `stream/rows.tsx:552`. Confidence 7. The quote line renders only if the quoted message is already loaded. A reply to something older shows no context, then grows by 20 px when an older page loads. Fix: fetch missing quoted rows in a batch, or render a "Replying to an earlier message" stub.

**18. Pasting a copied web image loses the image.** `files/paste-plugin.tsx` plus `attachments/files.ts:53`. Confidence 6. Browser "Copy image" puts the image plus `text/html` (`<img>`) on the clipboard. `pastedFiles` refuses any paste that has text, so CleanPaste inserts nothing. Fix: when the HTML is only an `<img>`, take the file.

**19. A just-sent message snaps from grey to full opacity.** `stream/rows.tsx:636`. Confidence 7. Body `opacity-60` jumps to 100 on confirm with no transition, and the time switches from client to server time. Add an opacity transition.

**20. Ordering on confirm.** Unsent rows are always appended last (`store.ts:487-493`), then re-sorted by server time on confirm. With clock skew or a concurrent arrival, your message can jump above one you saw land after it. Confidence 5.

---

## Doesn't look or feel right vs Slack/Discord (craft gaps, not bugs)

- **Weak unread divider:** the "New" pill sits on the same grey hairline as the day separators (`rows.tsx:87`). Slack and Discord use a coloured full-width line with "New" at the right.
- **Reactions are thin:**
  - `onAnyEmoji` is never wired (`message-stream.tsx:689-717`), so you can react with only your six quick emoji.
  - There is no "add reaction" chip at the end of a reactions row (`Reactions`' `trailing` is unused).
  - The toolbar and menu emoji don't show which ones you already used.
- **Grouped rows' time has no full-date tooltip:** first rows have `title={formatStamp}`, continuation rows don't.
- **The right-click menu opens at the ⋯ button, not the cursor.** There is no "Copy text" item, and no link-specific items.
- **No new-message entrance motion.** Pending-to-sent is an opacity snap.
- **Chain panel replies are never grouped:** each has its own avatar and name, even consecutive ones by the same person (`chain-item.tsx:189`).
- **Editing in place isn't distinct:** the edit box's fill (`bg-state-hover`) is the same as the row's hover fill, so they blend. Slack tints the editing row.
- **Middle dot "·" in UI copy**, against your standing no-middle-dot rule:
  - the event line time (`rows.tsx:157`)
  - the chain lines (`rows.tsx:297, 338`)
  - the "Not sent ·" line (`rows.tsx:185`)
  - "Alex · via key" (`rows.tsx:58`)
  - the edit hint "Esc to cancel · ⏎ to save" (`chat-composer.tsx:833`)
  - "N selected · Esc" (`message-stream.tsx:674`)
  - "Replying to … · excerpt" (`chat-screen.tsx:1456`)
  - the chain panel's "· You're following ·" (`chain-item.tsx:139`)
  - the PDF card's "PDF ·" (`message-files.tsx:325`)
- **Sidebar:**
  - Channels use a speech-bubble glyph, not `#`.
  - "Browse channels" hides behind a hover-only ⋯ on a 3 px hairline.
  - Collapsing a section hides its unread and active rows (Slack keeps them visible).
  - Rows have no hover actions (mute, leave, close DM).
- **No drop overlay** when dragging files over a conversation, even though the drop works.
- **The emoji picker has no Frequently used section.**
- **Message text:**
  - Bare `www.` links aren't linked.
  - Repeated spaces and indents collapse (no `whitespace-pre-wrap` on paragraphs, `message-body.tsx:215`).
  - The quote bar uses `border-hairline` and is barely visible.
- **The sticky day header swaps abruptly:** there's no push-up as the next day header arrives.
- Line height (15/22.5) and the 24 / 6 px person and line rhythm are in line with Slack, so I would not change them.

## Key files
- `/Users/maciej/Documents/Coding/moduohyb/.claude/worktrees/chat-audit/apps/app/src/features/chat/stream/message-stream.tsx`
- `/Users/maciej/Documents/Coding/moduohyb/.claude/worktrees/chat-audit/apps/app/src/features/chat/stream/rows.tsx`
- `/Users/maciej/Documents/Coding/moduohyb/.claude/worktrees/chat-audit/apps/app/src/features/chat/stream/message-actions.tsx`
- `/Users/maciej/Documents/Coding/moduohyb/.claude/worktrees/chat-audit/apps/app/src/features/chat/shell/chat-screen.tsx`
- `/Users/maciej/Documents/Coding/moduohyb/.claude/worktrees/chat-audit/apps/app/src/features/chat/panel/chain-item.tsx`
- `/Users/maciej/Documents/Coding/moduohyb/.claude/worktrees/chat-audit/apps/app/src/features/chat/files/message-files.tsx`
- `/Users/maciej/Documents/Coding/moduohyb/.claude/worktrees/chat-audit/apps/app/src/features/chat/composer/chat-composer.tsx`
- `/Users/maciej/Documents/Coding/moduohyb/.claude/worktrees/chat-audit/apps/app/src/features/spine/editor/mention-menu-plugin.tsx`
- `/Users/maciej/Documents/Coding/moduohyb/.claude/worktrees/chat-audit/apps/app/src/features/chat/timeline.ts`
- `/Users/maciej/Documents/Coding/moduohyb/.claude/worktrees/chat-audit/apps/app/src/global.css` (lines 914-942)
