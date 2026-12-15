// The hover toolbar and the ⋯ menu (spec §3, CH29b; round 5 frame 5). The
// toolbar floats over the row's top edge: your first three quick reactions ·
// Reply · Task · ⋯ (Reply before Task). ⋯ holds the verbs whose blocks exist
// today: Edit (own) · Delete (own) · Pin to conversation · Make a task ·
// Mark as decision (CV-14, ⇧D) · Remind me… (CV-11, H) · Copy link · Mark
// unread. Reply to… and Wrap up (a root with replies) came with CV-12; Move
// to… came with CV-16; Make a note (after Make a task) with CF-11.
// Right-click opens the same menu with your whole quick row on top and
// "Customize…" (CV-7c, CH16a); "any emoji" shows once the picker passes
// `onAnyEmoji` (CV-7b).

import {
  AlarmClock,
  Check,
  CheckSquare,
  Copy,
  CornerUpLeft,
  FileText,
  Flag,
  Forward,
  Link2,
  MessageSquareLock,
  MoreHorizontal,
  Pencil,
  Pin,
  Reply,
  SmilePlus,
  Trash2,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FLOATING_SURFACE } from "@/components/ui/surface";
import {
  itemAction,
  type ItemActionId,
  itemActionKeyLabel,
  itemActionName,
} from "@/lib/actions/item-actions";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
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
  /** "Make a note" (CF-11, call 22): a note in your Notes Inbox (absent: no item). */
  onNote?: () => void;
  /** "Remind me…" (CV-11): the message comes back in Catch up at a time you pick (absent: no item). */
  onRemind?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  /** Pinning writes (a reader on a paused plan or a viewer can't): absent = no item. */
  onPin?: () => void;
  /** Mark as decision / Unmark decision (CV-14, ⇧D): posters only; absent = no item. */
  onDecision?: () => void;
  onCopyLink: () => void;
  /** Copy text (call 10): the words as drawn (absent: no item). */
  onCopyText?: () => void;
  /** "Forward to…" (call 10): a quoted card in another conversation (absent: no item). */
  onForward?: () => void;
  onMarkUnread: () => void;
  /** CF-7: the sender's own message with a link preview showing (absent: no item). */
  onRemovePreview?: () => void;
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

/** A quick reaction in the menu: a tool button's look, the menu's focus fill. */
const reactionItem = "px-1.5 py-0 focus:bg-state-active focus:text-foreground";

/**
 * The menu's quick-reaction row as one stop (U8): ←→ walk it, ↑↓ leave it for
 * the menu's items above or below (Radix would otherwise step through every
 * emoji), Enter reacts (the item's own select).
 */
export function walkReactionRow(e: React.KeyboardEvent<HTMLElement>): void {
  // On each item, so it runs before (and stops) Radix's own arrow handling.
  const row = e.currentTarget.closest<HTMLElement>('[data-slot="menu-reactions"]');
  if (!row) return;
  const items = Array.from(row.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  const at = items.indexOf(e.target as HTMLElement);
  if (at < 0) return;
  let next: HTMLElement | null | undefined = null;
  if (e.key === "ArrowRight") next = items[(at + 1) % items.length];
  else if (e.key === "ArrowLeft") next = items[(at - 1 + items.length) % items.length];
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    const menu = row.closest('[role="menu"]');
    const all = Array.from(
      menu?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-disabled])') ?? [],
    ).filter((el) => !row.contains(el));
    const after = all.filter(
      (el) => row.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    const before = all.filter((el) => !after.includes(el));
    next = e.key === "ArrowDown" ? (after[0] ?? before[0]) : (before.at(-1) ?? after.at(-1));
  } else return;
  e.preventDefault();
  e.stopPropagation();
  next?.focus();
}

/** The ids the ⋯ menu draws, from the one action list (SN-11; item-actions.test.ts). */
export const MESSAGE_MENU_ACTIONS: readonly ItemActionId[] = [
  "customize-reactions",
  "reply",
  "reply-privately",
  "reply-to",
  "wrap-up",
  "make-task",
  "make-note",
  "decision",
  "remind",
  "pin",
  "copy-link",
  "copy-text",
  "unread",
  "move-to",
  "forward",
  "remove-preview",
  "edit",
  "delete",
];

/** A message action's name from the list, in the message's state. */
const name = (id: ItemActionId, state?: string | null) =>
  itemActionName(itemAction("message", id), { state });

/** A message action's key from the list, as this computer writes it. */
function Key({ id }: { id: ItemActionId }) {
  const key = itemActionKeyLabel(itemAction("message", id), isMacPlatform());
  return key ? <DropdownMenuShortcut>{key}</DropdownMenuShortcut> : null;
}

/** A menu item that shows only when its verb is there. */
function OptionalItem({
  run,
  icon,
  label,
}: {
  run: (() => void) | undefined;
  icon?: React.ReactNode;
  label: string;
}) {
  if (!run) return null;
  return (
    <DropdownMenuItem onSelect={run}>
      {icon}
      {label}
    </DropdownMenuItem>
  );
}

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
            {/* The quick reactions: one ↑↓ stop, walked with ←→ (U8). */}
            <DropdownMenuGroup
              aria-label="Quick reactions"
              data-slot="menu-reactions"
              className="flex items-center justify-between px-1 py-1"
            >
              {quickRow.map((key) => (
                <DropdownMenuItem
                  key={key}
                  aria-label={`React ${key}`}
                  onSelect={() => verbs.onReact(key)}
                  onKeyDown={walkReactionRow}
                  className={cn(toolButton, reactionItem, "text-base")}
                >
                  <ReactionKeyGlyph reactionKey={key} />
                </DropdownMenuItem>
              ))}
              {verbs.onAnyEmoji ? (
                <DropdownMenuItem
                  aria-label="Any emoji"
                  onKeyDown={walkReactionRow}
                  onSelect={() => {
                    // The picker opens from the toolbar's ☺ once the menu is gone.
                    movesFocus.current = true;
                    verbs.onAnyEmoji?.();
                  }}
                  className={cn(toolButton, reactionItem)}
                >
                  <SmilePlus aria-hidden className="size-icon" />
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuGroup>
            {verbs.onCustomize ? (
              <DropdownMenuItem onSelect={away(verbs.onCustomize)}>
                {name("customize-reactions")}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem onSelect={away(verbs.onReply)}>
          <Reply aria-hidden />
          {name("reply")}
          <Key id="reply" />
        </DropdownMenuItem>
        <OptionalItem
          run={away(verbs.onReplyPrivately)}
          icon={<MessageSquareLock aria-hidden />}
          label={name("reply-privately")}
        />
        <OptionalItem
          run={away(verbs.onReplyTo)}
          icon={<CornerUpLeft aria-hidden />}
          label={name("reply-to")}
        />
        <OptionalItem
          run={away(verbs.onWrapUp)}
          icon={<Check aria-hidden />}
          label={name("wrap-up")}
        />
        <DropdownMenuItem onSelect={away(verbs.onTask)}>
          <CheckSquare aria-hidden />
          {name("make-task")}
          <Key id="make-task" />
        </DropdownMenuItem>
        {verbs.onNote ? (
          <DropdownMenuItem onSelect={verbs.onNote}>
            <FileText aria-hidden />
            {name("make-note")}
          </DropdownMenuItem>
        ) : null}
        {verbs.onDecision ? (
          <DropdownMenuItem onSelect={verbs.onDecision}>
            <Flag aria-hidden />
            {name("decision", decided ? "on" : null)}
            <Key id="decision" />
          </DropdownMenuItem>
        ) : null}
        {verbs.onRemind ? (
          <DropdownMenuItem onSelect={away(verbs.onRemind)}>
            <AlarmClock aria-hidden />
            {name("remind")}
            <Key id="remind" />
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        {verbs.onPin ? (
          <DropdownMenuItem onSelect={verbs.onPin}>
            <Pin aria-hidden />
            {name("pin", pinned ? "on" : null)}
            <Key id="pin" />
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={verbs.onCopyLink}>
          <Link2 aria-hidden />
          {name("copy-link")}
        </DropdownMenuItem>
        <OptionalItem
          run={verbs.onCopyText}
          icon={<Copy aria-hidden />}
          label={name("copy-text")}
        />
        <DropdownMenuItem onSelect={verbs.onMarkUnread}>{name("unread")}</DropdownMenuItem>
        {/* Frame 5: Move to… closes the second group, after Mark unread. */}
        {verbs.onMoveTo ? (
          <DropdownMenuItem onSelect={away(verbs.onMoveTo)}>
            {name("move-to")}
            <Key id="move-to" />
          </DropdownMenuItem>
        ) : null}
        <OptionalItem
          run={away(verbs.onForward)}
          icon={<Forward aria-hidden />}
          label={name("forward")}
        />
        {verbs.onEdit || verbs.onDelete || verbs.onRemovePreview ? <DropdownMenuSeparator /> : null}
        <OptionalItem run={verbs.onRemovePreview} label={name("remove-preview")} />
        {verbs.onEdit ? (
          <DropdownMenuItem onSelect={away(verbs.onEdit)}>
            <Pencil aria-hidden />
            {name("edit")}
            <Key id="edit" />
          </DropdownMenuItem>
        ) : null}
        {verbs.onDelete ? (
          <DropdownMenuItem onSelect={verbs.onDelete}>
            <Trash2 aria-hidden />
            {name("delete")}
            <Key id="delete" />
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * How far below the stream's top a toolbar must start to be clear of the
 * stuck day pill and the top fade (U9): about 48 px.
 */
export const TOOLBAR_CLEAR_PX = 48;
/** The toolbar's usual lift above its row (`-top-4`). */
const TOOLBAR_LIFT_PX = 16;

/**
 * Where a row's toolbar sits (U9), from the row's top in the stream (px below
 * the scroller's top) and its height: null = over the row's top edge, as
 * usual; a number = inside the row, that far down (Slack does this for the
 * top message), clear of the stuck pill and the fade. Its top stays within
 * the row; on a short row it reaches over the next one, and the row holding
 * it is drawn above its neighbours (global.css), so nothing covers it.
 */
export function toolbarInset(rowTop: number, rowHeight: number): number | null {
  if (rowTop - TOOLBAR_LIFT_PX >= TOOLBAR_CLEAR_PX) return null;
  return Math.round(Math.max(4, Math.min(TOOLBAR_CLEAR_PX - rowTop, rowHeight)));
}

/**
 * The toolbar's place in its row (U9), measured: the row's top against the
 * feed's, again as the feed scrolls (a wheel under a still pointer too).
 */
function useRowInset(ref: React.RefObject<HTMLDivElement | null>): number | null {
  const [inset, setInset] = useState<number | null>(null);
  useLayoutEffect(() => {
    const row = ref.current?.parentElement;
    const feed = row?.closest<HTMLElement>('[role="feed"]');
    if (!row || !feed) return;
    const place = () => {
      const top = row.getBoundingClientRect().top - feed.getBoundingClientRect().top;
      setInset(toolbarInset(top, row.offsetHeight));
    };
    place();
    feed.addEventListener("scroll", place, { passive: true });
    return () => feed.removeEventListener("scroll", place);
  }, [ref]);
  return inset;
}

/** The floating toolbar over a row's top edge (inside it at the stream's top). */
export function HoverToolbar({
  message,
  verbs,
  menuOpen,
  onMenuOpenChange,
  menuWithReactions,
  quickRow,
  emojiOpen = false,
  onEmojiOpenChange,
  inset: insetOverride,
}: {
  /**
   * Inside the row, this far down (`toolbarInset`); null: over its top edge.
   * Absent (the stream): the toolbar measures its row against the feed's top.
   */
  inset?: number | null;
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
  const ref = useRef<HTMLDivElement | null>(null);
  const measured = useRowInset(ref);
  const inset = insetOverride === undefined ? measured : insetOverride;
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label="Message actions"
      data-placement={inset === null ? "above" : "inside"}
      // Geometry from the stream's scroll position (runtime), not a design value.
      style={inset === null ? undefined : { top: inset }}
      className={cn(
        FLOATING_SURFACE,
        "absolute right-(--pad-x-sm) z-10 flex items-center gap-px p-0.5 shadow-md",
        inset === null && "-top-4",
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
