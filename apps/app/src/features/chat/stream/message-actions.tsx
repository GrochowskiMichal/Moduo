// The hover toolbar and the ⋯ menu (spec §3, CH29b; round 5 frame 5). The
// toolbar floats over the row's top edge: your first three quick reactions ·
// Reply · Task · ⋯ (Reply before Task). ⋯ holds the verbs whose blocks exist
// today: Edit (own) · Delete (own) · Pin to conversation · Make a task ·
// Mark as decision (CV-14, ⇧D) · Remind me… (CV-11, H) · Copy link · Mark
// unread. Reply to… and Wrap up (a root with replies) came with CV-12; Move
// to… came with CV-16 (Make a note waits on Notes' op).
// Right-click opens the same menu with your whole quick row on top and
// "Customize…" (CV-7c, CH16a); "any emoji" shows once the picker passes
// `onAnyEmoji` (CV-7b).

import {
  AlarmClock,
  Check,
  CheckSquare,
  CornerUpLeft,
  Flag,
  Link2,
  MessageSquareLock,
  MoreHorizontal,
  Pencil,
  Pin,
  Reply,
  SmilePlus,
  Trash2,
} from "lucide-react";
import { useRef } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FLOATING_SURFACE } from "@/components/ui/surface";
import { cn } from "@/lib/utils";

import { LazyChatEmojiPicker } from "../composer/emoji-picker-lazy";
import { ReactionKeyGlyph } from "../emoji/context";
import type { ChatMessage } from "../model";

/**
 * The one row whose toolbar shows: an open ⋯ menu's or picker's first, then
 * the row under a moving pointer, then the keyboard's selection. Hover wins
 * over selection while the pointer moves (a key clears `hovered`), so two
 * toolbars never show.
 */
export function toolbarRow(state: {
  menu: string | null;
  picker: string | null;
  hovered: string | null;
  selected: string | null;
}): string | null {
  return state.menu ?? state.picker ?? state.hovered ?? state.selected;
}

/**
 * What a pointer move over a stream item hovers: the message row when it is
 * over the message itself, else nothing (a day line, an event, a deleted row,
 * the gap before a person). Moves inside something portaled out of the item
 * (a menu, the picker) say nothing (`undefined`).
 */
export function hoverFromMove(
  item: Element,
  target: EventTarget | null,
  key: string,
): string | null | undefined {
  if (!(target instanceof Node) || !item.contains(target)) return undefined;
  const el = target instanceof Element ? target : target.parentElement;
  return el?.closest("[data-message-id]") ? key : null;
}

export type MessageVerbs = {
  onReact: (key: string) => void;
  /** Settings → Chat, where your quick row is set. */
  onCustomize?: () => void;
  /** The full picker (CV-7b's seam). Absent: no ☺ button. */
  onAnyEmoji?: () => void;
  onReply: () => void;
  /** An announcement channel you can't post in: a direct message to the author (CH50). */
  onReplyPrivately?: () => void;
  /** "Reply to…": attach this message to an earlier one's chain (absent: no item). */
  onReplyTo?: () => void;
  /** Wrap up this root's chain (absent: no item). */
  onWrapUp?: () => void;
  /** "Move to…" another conversation (CV-16; absent: no item). */
  onMoveTo?: () => void;
  onTask: () => void;
  /** "Remind me…" (CV-11): the message comes back in Catch up at a time you pick (absent: no item). */
  onRemind?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  /** Pinning writes (a reader on a paused plan or a viewer can't): absent = no item. */
  onPin?: () => void;
  /** Mark as decision / Unmark decision (CV-14, ⇧D): posters only; absent = no item. */
  onDecision?: () => void;
  onCopyLink: () => void;
  onMarkUnread: () => void;
};

/**
 * Right-click where the browser's own menu is the useful one: in the in-place
 * edit box (spelling, paste), on a link (Copy link address) and in a field.
 */
export function keepsNativeMenu(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return !!target.closest(
    'a[href], input, textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]',
  );
}

const toolButton =
  "inline-flex h-(--ctrl-h-sm) min-w-(--ctrl-h-sm) items-center justify-center gap-1.5 rounded-sm px-1.5 text-muted-foreground outline-none transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-active hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

function ActionsMenu({
  message,
  verbs,
  open,
  onOpenChange,
  withReactions,
  quickRow,
}: {
  message: ChatMessage;
  verbs: MessageVerbs;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  withReactions: boolean;
  quickRow: readonly string[];
}) {
  const pinned = !!message.pinnedAt;
  const decided = !!message.decisionAt;
  // A verb that takes you somewhere (the composer, the edit box, a dialog)
  // keeps focus there: the menu doesn't hand it back to ⋯ as it closes.
  const movesFocus = useRef(false);
  const away = (run: (() => void) | undefined) =>
    run
      ? () => {
          movesFocus.current = true;
          run();
        }
      : undefined;
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="More actions" className={toolButton}>
          <MoreHorizontal aria-hidden className="size-icon" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-60"
        onCloseAutoFocus={(e) => {
          if (movesFocus.current) e.preventDefault();
          movesFocus.current = false;
        }}
      >
        {withReactions ? (
          <>
            <div className="flex items-center justify-between px-1 py-1">
              {quickRow.map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-label={`React ${key}`}
                  onClick={() => {
                    verbs.onReact(key);
                    onOpenChange(false);
                  }}
                  className={cn(toolButton, "text-base")}
                >
                  <ReactionKeyGlyph reactionKey={key} />
                </button>
              ))}
              {verbs.onAnyEmoji ? (
                <button
                  type="button"
                  aria-label="Any emoji"
                  onClick={() => {
                    // The picker opens from the toolbar's ☺ once the menu is gone.
                    movesFocus.current = true;
                    onOpenChange(false);
                    verbs.onAnyEmoji?.();
                  }}
                  className={toolButton}
                >
                  <SmilePlus aria-hidden className="size-icon" />
                </button>
              ) : null}
            </div>
            {verbs.onCustomize ? (
              <DropdownMenuItem onSelect={away(verbs.onCustomize)}>Customize…</DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem onSelect={away(verbs.onReply)}>
          <Reply aria-hidden />
          Reply
          <DropdownMenuShortcut>R</DropdownMenuShortcut>
        </DropdownMenuItem>
        {verbs.onReplyPrivately ? (
          <DropdownMenuItem onSelect={away(verbs.onReplyPrivately)}>
            <MessageSquareLock aria-hidden />
            Reply privately
          </DropdownMenuItem>
        ) : null}
        {verbs.onReplyTo ? (
          <DropdownMenuItem onSelect={away(verbs.onReplyTo)}>
            <CornerUpLeft aria-hidden />
            Reply to…
          </DropdownMenuItem>
        ) : null}
        {verbs.onWrapUp ? (
          <DropdownMenuItem onSelect={away(verbs.onWrapUp)}>
            <Check aria-hidden />
            Wrap up
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={away(verbs.onTask)}>
          <CheckSquare aria-hidden />
          Make a task
          <DropdownMenuShortcut>T</DropdownMenuShortcut>
        </DropdownMenuItem>
        {verbs.onDecision ? (
          <DropdownMenuItem onSelect={verbs.onDecision}>
            <Flag aria-hidden />
            {decided ? "Unmark decision" : "Mark as decision"}
            <DropdownMenuShortcut>⇧D</DropdownMenuShortcut>
          </DropdownMenuItem>
        ) : null}
        {verbs.onRemind ? (
          <DropdownMenuItem onSelect={away(verbs.onRemind)}>
            <AlarmClock aria-hidden />
            Remind me…
            <DropdownMenuShortcut>H</DropdownMenuShortcut>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        {verbs.onPin ? (
          <DropdownMenuItem onSelect={verbs.onPin}>
            <Pin aria-hidden />
            {pinned ? "Unpin" : "Pin to conversation"}
            <DropdownMenuShortcut>P</DropdownMenuShortcut>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={verbs.onCopyLink}>
          <Link2 aria-hidden />
          Copy link
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={verbs.onMarkUnread}>Mark unread</DropdownMenuItem>
        {/* Frame 5: Move to… closes the second group, after Mark unread. */}
        {verbs.onMoveTo ? (
          <DropdownMenuItem onSelect={away(verbs.onMoveTo)}>
            Move to…
            <DropdownMenuShortcut>M</DropdownMenuShortcut>
          </DropdownMenuItem>
        ) : null}
        {verbs.onEdit || verbs.onDelete ? <DropdownMenuSeparator /> : null}
        {verbs.onEdit ? (
          <DropdownMenuItem onSelect={away(verbs.onEdit)}>
            <Pencil aria-hidden />
            Edit
            <DropdownMenuShortcut>E</DropdownMenuShortcut>
          </DropdownMenuItem>
        ) : null}
        {verbs.onDelete ? (
          <DropdownMenuItem onSelect={verbs.onDelete}>
            <Trash2 aria-hidden />
            Delete
            <DropdownMenuShortcut>⌘⌫</DropdownMenuShortcut>
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The floating toolbar over a row's top edge. */
export function HoverToolbar({
  message,
  verbs,
  menuOpen,
  onMenuOpenChange,
  menuWithReactions,
  quickRow,
  emojiOpen = false,
  onEmojiOpenChange,
}: {
  message: ChatMessage;
  verbs: MessageVerbs;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  menuWithReactions: boolean;
  /** Your quick row, resolved (CV-7c): the first three show here. */
  quickRow: readonly string[];
  /** The full picker, open from ☺ (CH29b): its state lives with the stream,
   *  so the toolbar stays while the pointer is over the picker. */
  emojiOpen?: boolean;
  onEmojiOpenChange?: (open: boolean) => void;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Message actions"
      className={cn(
        FLOATING_SURFACE,
        "absolute -top-4 right-(--pad-x-sm) z-10 flex items-center gap-px p-0.5 shadow-md",
      )}
    >
      {quickRow.slice(0, 3).map((key) => (
        <button
          key={key}
          type="button"
          aria-label={`React ${key}`}
          onClick={() => verbs.onReact(key)}
          className={cn(toolButton, "text-base")}
        >
          <ReactionKeyGlyph reactionKey={key} />
        </button>
      ))}
      {verbs.onAnyEmoji ? (
        <Popover open={emojiOpen} onOpenChange={(open) => onEmojiOpenChange?.(open)}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Any emoji"
              data-slot="toolbar-any-emoji"
              className={cn(toolButton, "data-[state=open]:bg-state-active")}
            >
              <SmilePlus aria-hidden className="size-icon" />
            </button>
          </PopoverTrigger>
          <PopoverContent side="top" align="end" className="w-auto p-0">
            <LazyChatEmojiPicker
              onPick={(emoji) => {
                onEmojiOpenChange?.(false);
                verbs.onReact(emoji);
              }}
            />
          </PopoverContent>
        </Popover>
      ) : null}
      <span aria-hidden className="mx-1 h-4 w-px bg-hairline" />
      <button type="button" onClick={verbs.onReply} className={cn(toolButton, "text-sm")}>
        <Reply aria-hidden className="size-icon" />
        Reply
      </button>
      <button type="button" onClick={verbs.onTask} className={cn(toolButton, "text-sm")}>
        <CheckSquare aria-hidden className="size-icon" />
        Task
      </button>
      <ActionsMenu
        message={message}
        verbs={verbs}
        open={menuOpen}
        onOpenChange={onMenuOpenChange}
        withReactions={menuWithReactions}
        quickRow={quickRow}
      />
    </div>
  );
}
