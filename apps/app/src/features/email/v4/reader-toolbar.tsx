// The v4 reader's toolbar on the email (specs/mail-v4.md §3, 2 b; #reader, #reader-more):
// Back ("Inbox", Esc; Full only), Done e, Snooze s, Set aside ⇧S, Reply r, Reply all a
// (with more than one other person on it), Task t and ⋯;
// at the right "1 of 7" with previous and next (Full only). The ⋯ menu holds Pin p,
// Remind if no reply w, Link to… l, Note n, Schedule ⇧M; Discuss in chat ⇧C, Assign to a
// teammate @; Reply all a, Forward f, Move to… m, Group emails from {sender}, Print or Save
// as PDF ⌘P; then today's Mark unread, Mute, Report spam and Delete at its end. Words
// and keys fold away as the card narrows (the reader is a size container).

import {
  AtSign,
  BellRing,
  Bookmark,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock3,
  FolderInput,
  Forward,
  Layers,
  Link2,
  ListPlus,
  MessageSquare,
  MoreHorizontal,
  NotebookPen,
  Palette,
  Pin,
  Printer,
  Reply,
  ReplyAll,
  Send,
} from "lucide-react";
import { type ComponentType, Fragment } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { Kbd } from "@/components/ui/kbd";

import { keyAria, keyText } from "./keys-platform";

export type V4ReaderAction =
  | "done"
  | "snooze"
  | "set-aside"
  | "reply"
  | "task"
  | "pin"
  | "remind"
  | "link"
  | "note"
  | "schedule"
  | "discuss"
  | "assign"
  | "reply-all"
  | "forward"
  | "move"
  | "group"
  | "print"
  | "unread"
  | "mute"
  | "spam"
  | "delete"
  | "send-again"
  | "colours";

type Icon = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

const TOOLS: { action: V4ReaderAction; label: string; key: string; icon: Icon }[] = [
  { action: "done", label: "Done", key: "e", icon: Check },
  { action: "snooze", label: "Snooze", key: "h", icon: Clock3 },
  { action: "set-aside", label: "Set aside", key: "⇧S", icon: Bookmark },
  { action: "reply", label: "Reply", key: "r", icon: Reply },
  { action: "reply-all", label: "Reply all", key: "a", icon: ReplyAll },
  { action: "task", label: "Task", key: "t", icon: ListPlus },
];

/** A conversation in Sent (#sent-late): Send again and Forward in their place. */
const SENT_TOOLS: { action: V4ReaderAction; label: string; key: string; icon: Icon }[] = [
  { action: "send-again", label: "Send again", key: "", icon: Send },
  { action: "forward", label: "Forward", key: "f", icon: Forward },
];

type MenuEntry = { action: V4ReaderAction; label: string; key?: string; icon?: Icon };

function menuGroups(
  o: {
    sender: string | null;
    pinned: boolean;
    unread: boolean;
    muted: boolean;
    /** The newest message is yours: "Send again" opens a copy as a new draft (#sent). */
    sentByYou?: boolean;
    /** Reply all is in the toolbar (more than one other person): not again here. */
    replyAll?: boolean;
    /** Dark mode with HTML mail: whether it shows in its own colours; absent, not offered. */
    colours?: boolean | null;
  },
  /** The Sent toolbar already shows Send again and Forward. */
  sent = false,
) {
  const groups: MenuEntry[][] = [
    [
      { action: "pin", label: o.pinned ? "Unpin" : "Pin", key: "p", icon: Pin },
      { action: "remind", label: "Remind if no reply", key: "w", icon: BellRing },
      { action: "link", label: "Link to…", key: "l", icon: Link2 },
      { action: "note", label: "Note", key: "n", icon: NotebookPen },
      { action: "schedule", label: "Schedule", key: "⇧M", icon: CalendarPlus },
    ],
    [
      { action: "discuss", label: "Discuss in chat", key: "⇧C", icon: MessageSquare },
      { action: "assign", label: "Assign to a teammate", key: "@", icon: AtSign },
    ],
    [
      // In view in the toolbar, so not again here; Sent's toolbar has no Reply all.
      ...(o.replyAll && !sent
        ? []
        : [{ action: "reply-all" as const, label: "Reply all", key: "a", icon: ReplyAll }]),
      ...(sent ? [] : [{ action: "forward" as const, label: "Forward", key: "f", icon: Forward }]),
      ...(o.sentByYou && !sent
        ? [{ action: "send-again" as const, label: "Send again", icon: Send }]
        : []),
      { action: "move", label: "Move to…", key: "m", icon: FolderInput },
      ...(o.sender
        ? [{ action: "group" as const, label: `Group emails from ${o.sender}`, icon: Layers }]
        : []),
      { action: "print", label: "Print or Save as PDF", key: "⌘P", icon: Printer },
      // Apart from the trackers line, which is about privacy (Mike's list 3).
      ...(o.colours == null
        ? []
        : [
            {
              action: "colours" as const,
              label: o.colours ? "Show in dark colours" : "Show original colours",
              icon: Palette,
            },
          ]),
    ],
    [
      { action: "unread", label: o.unread ? "Mark read" : "Mark unread", key: "u" },
      { action: "mute", label: o.muted ? "Unmute" : "Mute" },
      { action: "spam", label: "Report spam" },
      { action: "delete", label: "Delete", key: "#" },
    ],
  ];
  return groups;
}

export type V4ReaderToolbarProps = {
  /** Full only: "‹ Inbox Esc" (the place or tab it came from). */
  back: { label: string; onBack: () => void } | null;
  /** Full only: "1 of 7" with previous and next. */
  position: { text: string; onPrev?: () => void; onNext?: () => void } | null;
  onAction: (action: V4ReaderAction) => void;
  menu: {
    sender: string | null;
    pinned: boolean;
    unread: boolean;
    muted: boolean;
    sentByYou?: boolean;
    /** More than one other person on it: Reply all a sits beside Reply (Mike's list 8). */
    replyAll?: boolean;
    colours?: boolean | null;
  };
  /** A reply is open below: Done steps back from the primary look. */
  composing?: boolean;
  /** The engine has Set aside (MV4-6); without it the button isn't there. */
  canSetAside?: boolean;
  /** Opened from Sent with Send again at hand: the toolbar #sent-late draws. */
  sent?: boolean;
};

export function V4ReaderToolbar({
  back,
  position,
  onAction,
  menu,
  composing,
  canSetAside = true,
  sent = false,
}: V4ReaderToolbarProps) {
  const tools = sent
    ? SENT_TOOLS
    : TOOLS.filter(
        (t) =>
          (canSetAside || t.action !== "set-aside") && (menu.replyAll || t.action !== "reply-all"),
      );
  return (
    <div
      role="toolbar"
      aria-label="Conversation actions"
      data-reader-toolbar
      className="flex min-w-0 shrink-0 items-center px-(--panel-pad) py-(--panel-pad)"
    >
      <div className="flex min-h-(--row-h) min-w-0 flex-1 items-center gap-0.5">
        {back ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              title="Back (Esc)"
              className="gap-1.5 px-2 text-muted-foreground"
              onClick={back.onBack}
            >
              <ChevronLeft aria-hidden />
              <span className="@max-xl:hidden">{back.label}</span>
              <Kbd tone="inherit" className="@max-3xl:hidden">
                Esc
              </Kbd>
            </Button>
            <span aria-hidden className="mx-1.5 h-4 w-px shrink-0 bg-hairline" />
          </>
        ) : null}
        {tools.map((t) => (
          <Button
            key={t.action}
            variant={t.action === "done" && !composing ? "secondary" : "ghost"}
            size="sm"
            title={t.key ? `${t.label} (${keyText(t.key)})` : t.label}
            aria-label={t.label}
            aria-keyshortcuts={t.key ? keyAria(t.key) : undefined}
            className="gap-1.5 px-2"
            onClick={() => onAction(t.action)}
          >
            <t.icon aria-hidden />
            <span className="@max-xl:hidden">{t.label}</span>
            {t.key ? (
              <Kbd tone="inherit" className="@max-3xl:hidden">
                {keyText(t.key)}
              </Kbd>
            ) : null}
          </Button>
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              icon={MoreHorizontal}
              label="More actions"
              tooltip={null}
              className="data-[state=open]:bg-state-active"
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-68" aria-label="More actions">
            {menuGroups(menu, sent).map((group, gi) => (
              <Fragment key={group[0]?.action ?? gi}>
                {gi > 0 ? <DropdownMenuSeparator /> : null}
                {group.map((m) => (
                  <DropdownMenuItem
                    key={m.action}
                    variant={m.action === "delete" ? "destructive" : undefined}
                    onSelect={() => onAction(m.action)}
                  >
                    {m.icon ? <m.icon aria-hidden /> : null}
                    <span className="min-w-0 flex-1 truncate">{m.label}</span>
                    {m.key ? (
                      <DropdownMenuShortcut aria-hidden>{keyText(m.key)}</DropdownMenuShortcut>
                    ) : null}
                  </DropdownMenuItem>
                ))}
              </Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="flex-1" />
        {position ? (
          <>
            <span className="px-1.5 text-xs whitespace-nowrap text-subtle-foreground tabular-nums">
              {position.text}
            </span>
            <IconButton
              icon={ChevronUp}
              label="Previous email (k)"
              disabled={!position.onPrev}
              onClick={position.onPrev}
            />
            <IconButton
              icon={ChevronDown}
              label="Next email (j)"
              disabled={!position.onNext}
              onClick={position.onNext}
            />
          </>
        ) : null}
      </div>
    </div>
  );
}
