// An Outbox email opened (specs/mail-v4.md §6; #outbox, 2a:outbox-failed): its
// toolbar has Back ("Outbox", Esc; in Split too, as #outbox draws it: call 143), Send now
// ⌘↵ and Change time ⌘⇧L, ⋯ with Edit and Delete (call 92), and "1 of 2" with previous
// and next. Under the subject one banner:
// when it sends ("Sends Mon 1 Dec, 9:00 while Moduo is open on this computer."), that
// it waits for a connection, or the failed-send banner every surface shares (AC33:
// "Couldn't send at 9:00. Google asked you to sign in again." Retry now). Then the
// email as you wrote it. It isn't a conversation, so nothing marks it read.

import type { MailProvider } from "@contracts/mail";
import {
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock3,
  MoreHorizontal,
  Pencil,
  Send,
  Trash2,
  WifiOff,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { Kbd } from "@/components/ui/kbd";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import { initialsOf } from "@/lib/initials";
import { formatTime } from "@/lib/time-format";

import { overlayOpen } from "../shell/overlay";
import { keyText } from "./keys-platform";
import {
  authReason,
  outboxRecipients,
  SENDS_WHILE_OPEN,
  sendsWhen,
  type V4OutboxEntry,
} from "./outbox-model";
import {
  failProvider,
  V4ComposerBanner,
  V4SendFailedBanner,
  type V4SendFailure,
  v4SendFailure,
} from "./send-failed-banner";
import { V4SendLaterMenu } from "./send-later-menu";
import type { V4ReaderSlot } from "./use-v4-reader";

export type V4OutboxReaderProps = {
  entry: V4OutboxEntry | null;
  slot: V4ReaderSlot;
  nowMs: number;
  provider: MailProvider | null;
  /** The provider's send size limit, for a size failure's words. */
  limitBytes?: number | null;
  offline: boolean;
  /** The port can schedule (Change time); absent on an engine without Send later. */
  canChangeTime: boolean;
  onSendNow: (entry: V4OutboxEntry) => void;
  onChangeTime: (entry: V4OutboxEntry, atMs: number) => void;
  onEdit: (entry: V4OutboxEntry) => void;
  /** Delete (call 92): it leaves the Outbox, with Undo. */
  onDelete: (entry: V4OutboxEntry) => void;
  onRemoveAttachment: (entry: V4OutboxEntry, fileId: string) => void;
  onShareLink?: (entry: V4OutboxEntry, file: { id: string; filename: string }) => void;
};

/** What the failed banner says: a scheduled one names its time (2a:outbox-failed). */
export function outboxFailure(
  e: V4OutboxEntry,
  provider: MailProvider | null,
  limitBytes?: number | null,
): V4SendFailure {
  const f = v4SendFailure(e.error ?? "", e.attachments, provider, limitBytes);
  if (e.atMs === null) return f;
  const why =
    authReason(e.error ?? "", failProvider(provider)) ?? f.text.replace(/^Couldn't send\.\s*/, "");
  return { ...f, text: `Couldn't send at ${formatTime(e.atMs)}. ${why}` };
}

/** An unconfirmed send: the provider may already have it, so nothing resends it alone. */
function UnconfirmedBanner() {
  return (
    <V4ComposerBanner
      tone="quiet"
      icon={<Send aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />}
    >
      This may have gone out already: the connection dropped while it was sending. Check Sent before
      you send it again.
    </V4ComposerBanner>
  );
}

function Banner(p: V4OutboxReaderProps & { entry: V4OutboxEntry }) {
  const e = p.entry;
  if (e.kind === "failed") {
    const failure = outboxFailure(e, p.provider, p.limitBytes);
    const file = failure.file;
    const share = p.onShareLink;
    return (
      <V4SendFailedBanner
        failure={failure}
        retryLabel={e.atMs !== null ? "Retry now" : undefined}
        onRetry={() => p.onSendNow(e)}
        onRemoveAttachment={file ? () => p.onRemoveAttachment(e, file.id) : undefined}
        onShareLink={file && share ? () => share(e, file) : undefined}
      />
    );
  }
  if (e.kind === "scheduled" && e.atMs !== null)
    return (
      <V4ComposerBanner
        tone="quiet"
        icon={<Clock3 aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />}
      >
        Sends <b className="font-semibold">{sendsWhen(e.atMs, p.nowMs)}</b>{" "}
        {SENDS_WHILE_OPEN.replace(/^Sends /, "")}.
      </V4ComposerBanner>
    );
  const offline = e.kind === "waiting" && p.offline;
  return (
    <V4ComposerBanner
      tone="quiet"
      icon={
        offline ? (
          <WifiOff aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
        ) : (
          <Send aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
        )
      }
    >
      {offline
        ? "Offline. It sends when you're back online."
        : e.kind === "waiting"
          ? "Waiting to send."
          : "Sending."}
    </V4ComposerBanner>
  );
}

/** ⌘↵ Send now and ⌘⇧L Change time while this email is open (not while typing, nor
 *  while a menu or dialog is open over it: L1). */
function useOutboxKeys(onSendNow: () => void, onChangeTime: (() => void) | null) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.altKey || overlayOpen()) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, [contenteditable='true'], [role='dialog']")) return;
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        onSendNow();
      } else if (e.shiftKey && e.key.toLowerCase() === "l" && onChangeTime) {
        e.preventDefault();
        onChangeTime();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onSendNow, onChangeTime]);
}

/** An unconfirmed send offers Send again and Delete only: no new time, no Edit. */
function toolbarFor(e: V4OutboxEntry, canSchedule: boolean) {
  const unconfirmed = e.kind === "unconfirmed";
  return {
    sendLabel: unconfirmed ? "Send again" : "Send now",
    canChangeTime: canSchedule && !unconfirmed,
    canEdit: !unconfirmed,
  };
}

function Toolbar(p: V4OutboxReaderProps & { entry: V4OutboxEntry }) {
  const e = p.entry;
  const [timeOpen, setTimeOpen] = useState(false);
  const mac = isMacPlatform();
  const sendKey = keyText("⌘↵", mac);
  const timeKey = keyText("⌘⇧L", mac);
  const { slot } = p;
  const at = slot.ids.indexOf(e.id);
  const prev = at > 0 ? slot.ids[at - 1] : undefined;
  const next = at >= 0 && at < slot.ids.length - 1 ? slot.ids[at + 1] : undefined;
  const { sendLabel, canChangeTime, canEdit } = toolbarFor(e, p.canChangeTime);
  useOutboxKeys(() => p.onSendNow(e), canChangeTime ? () => setTimeOpen(true) : null);
  return (
    <div
      role="toolbar"
      aria-label="Outbox email actions"
      data-reader-toolbar
      className="flex min-w-0 shrink-0 items-center px-(--panel-pad) py-(--panel-pad)"
    >
      <div className="flex min-h-(--row-h) min-w-0 flex-1 items-center gap-0.5">
        {/* Back in Split too: #outbox draws it there (call 143). */}
        <Button
          variant="ghost"
          size="sm"
          title="Back (Esc)"
          className="gap-1.5 px-2 text-muted-foreground"
          onClick={slot.onBack}
        >
          <ChevronLeft aria-hidden />
          <span className="@max-xl:hidden">{slot.backLabel}</span>
          <Kbd tone="inherit" className="@max-3xl:hidden">
            Esc
          </Kbd>
        </Button>
        <span aria-hidden className="mx-1.5 h-4 w-px shrink-0 bg-hairline" />
        <Button
          variant="secondary"
          size="sm"
          aria-label={sendLabel}
          title={`${sendLabel} (${sendKey})`}
          className="gap-1.5 px-2"
          onClick={() => p.onSendNow(e)}
        >
          <Send aria-hidden />
          <span className="@max-xl:hidden">{sendLabel}</span>
          <Kbd tone="inherit" className="@max-3xl:hidden">
            {sendKey}
          </Kbd>
        </Button>
        {canChangeTime ? (
          <V4SendLaterMenu
            open={timeOpen}
            onOpenChange={setTimeOpen}
            nowMs={p.nowMs}
            label="Change time"
            labelClass="@max-xl:hidden"
            keyHint={
              <Kbd tone="inherit" className="@max-3xl:hidden">
                {timeKey}
              </Kbd>
            }
            onPick={(atMs) => {
              setTimeOpen(false);
              p.onChangeTime(e, atMs);
            }}
          />
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              icon={MoreHorizontal}
              label="More actions"
              tooltip={null}
              className="data-[state=open]:bg-state-active"
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56" aria-label="More actions">
            {canEdit ? (
              <DropdownMenuItem onSelect={() => p.onEdit(e)}>
                <Pencil aria-hidden />
                <span className="min-w-0 flex-1 truncate">Edit</span>
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => p.onDelete(e)}>
              <Trash2 aria-hidden />
              <span className="min-w-0 flex-1 truncate">Delete</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="flex-1" />
        {/* "1 of 2" with previous and next in Split too, as #outbox draws it. */}
        {at >= 0 ? (
          <>
            <span className="px-1.5 text-xs whitespace-nowrap text-subtle-foreground tabular-nums">
              {`${at + 1} of ${slot.ids.length}`}
            </span>
            <IconButton
              icon={ChevronUp}
              label="Previous email (k)"
              disabled={!prev}
              onClick={prev ? () => slot.go(prev) : undefined}
            />
            <IconButton
              icon={ChevronDown}
              label="Next email (j)"
              disabled={!next}
              onClick={next ? () => slot.go(next) : undefined}
            />
          </>
        ) : null}
      </div>
    </div>
  );
}

function Paragraphs({ text }: { text: string }) {
  const paras = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <>
      {paras.map((para, i) => (
        <p key={`${i}-${para.slice(0, 12)}`} className="break-words whitespace-pre-line">
          {para}
        </p>
      ))}
    </>
  );
}

function Message({ e }: { e: V4OutboxEntry }) {
  return (
    <article
      aria-label="Your email"
      className="flex flex-col rounded-lg border border-border bg-card"
      data-outbox-message
    >
      <header className="flex items-center gap-3 px-3.5 pt-3">
        <Avatar>
          <AvatarFallback>{initialsOf(e.fromName || e.fromAddr || "You")}</AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="min-w-0 truncate text-sm font-semibold text-foreground">
            You
            {e.fromAddr ? (
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">{e.fromAddr}</span>
            ) : null}
          </span>
          <span className="truncate text-xs text-muted-foreground">{outboxRecipients(e)}</span>
        </div>
      </header>
      <div className="flex max-w-(--measure-reading) min-w-0 flex-col gap-3 pt-2.5 pr-3.5 pb-3.5 pl-14 text-base leading-relaxed">
        <Paragraphs text={e.text} />
        {e.attachments.length > 0 ? (
          <p className="text-sm text-muted-foreground">
            {e.attachments.map((a) => a.filename).join(", ")}
          </p>
        ) : null}
      </div>
    </article>
  );
}

export function V4OutboxReader(p: V4OutboxReaderProps) {
  const e = p.entry;
  if (!e)
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <h3 className="text-base font-medium text-muted-foreground">Nothing open</h3>
      </div>
    );
  return (
    <div className="@container flex min-h-0 flex-1 flex-col" data-outbox-reader={e.id}>
      <Toolbar {...p} entry={e} />
      <div className="pane-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-(--measure-thread) flex-col gap-3 px-7 pt-5 pb-10">
          <h1
            data-reader-title
            className="text-xl font-semibold tracking-tight text-balance break-words text-foreground"
          >
            {e.subject || "(no subject)"}
          </h1>
          {e.kind === "unconfirmed" ? <UnconfirmedBanner /> : <Banner {...p} entry={e} />}
          <Message e={e} />
        </div>
      </div>
    </div>
  );
}
