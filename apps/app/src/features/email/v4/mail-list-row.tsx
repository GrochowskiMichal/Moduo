// One row of Mail v4's list (specs/mail-v4.md §2; #default, #hover, #dense): the
// avatar's initials (an account ring only with two or more accounts; a check once
// picked), one unread marker, the name and message count, the date slot, the
// subject, the snippet and the flags. Hover swaps the date for Done, Snooze, Set
// aside and Task, never over the text, at every density. Hover, the keyboard cursor
// and a picked row each look different (§0.6, AC14): hover is the neutral step, the
// cursor the selected tint with its edge hairline, picked the tint with the neutral
// hairline and a check. The row is a listbox option, so its controls are
// pointer-only (the keys and the bar carry the same actions) and its name is read
// with commas (AC70).

import {
  AlertTriangle,
  Archive,
  Bookmark,
  CalendarDays,
  Check,
  Clock3,
  Folder,
  Inbox,
  Layers,
  ListPlus,
  ListTodo,
  Paperclip,
  Reply,
  Send,
  User,
  Zap,
} from "lucide-react";
import type { DragEvent, MouseEvent } from "react";

import type { LabelColor } from "@/components/tag-colors";
import { avatarHue } from "@/components/ui/avatar";
import { Kbd } from "@/components/ui/kbd";
import { initialsOf } from "@/lib/initials";
import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { cn } from "@/lib/utils";

import type { MailDensity } from "../engine/behavior";
import { MAIL_THREAD_MIME } from "../ui/mail-page-wiring";
import type { GroupedRow } from "../views/newsletter-groups";
import { keyText } from "./keys-platform";
import {
  type MailRowExtras,
  type V4Flag,
  v4Flags,
  v4Person,
  v4SpokenName,
  v4Subject,
  v4When,
  v4Who,
} from "./list-model";

export type V4RowActions = {
  /** A plain click: the cursor moves here (Full opens it). */
  open(threadId: string): void;
  /** ⌘-click or the avatar: pick or unpick. */
  togglePick(threadId: string): void;
  /** ⇧-click: pick the range from the anchor. */
  pickRange(threadId: string): void;
  done(threadIds: string[]): void;
  snooze(threadIds: string[]): void;
  /** Absent where the engine hasn't Set aside (MV4-6). */
  setAside?: (threadIds: string[]) => void;
  task(threadIds: string[]): void;
  /** Sent (MV4-9): the "Send again" chip opens a copy as a new draft. */
  sendAgain?: (threadId: string) => void;
  /** New senders (MV4-9): Allow y and Block b on the row, only there. */
  allow?: (threadId: string) => void;
  block?: (threadId: string) => void;
  /** MV4-10: a drag takes the picked rows when this one is picked (#drag). */
  dragStart?: (threadId: string, e: DragEvent) => void;
  dragEnd?: () => void;
};

/** Row heights for the virtual list: Comfortable grows with its flags line. */
export function v4RowHeight(density: MailDensity, hasFlags: boolean): number {
  if (density === "dense") return 28;
  if (density === "compact") return 32;
  return hasFlags ? 108 : 84;
}

const stop = (fn: () => void) => (e: MouseEvent) => {
  e.stopPropagation();
  fn();
};

/** A pointer-only hover action (the row is an option; keys carry the same action). */
function HoverAction({
  label,
  hint,
  icon: Icon,
  onClick,
}: {
  label: string;
  hint: string;
  icon: typeof Check;
  onClick: () => void;
}) {
  return (
    <span
      aria-hidden
      data-row-action={label}
      title={`${label} (${keyText(hint)})`}
      onClick={stop(onClick)}
      className="flex h-(--ctrl-h-xs) w-6 items-center justify-center rounded-sm text-muted-foreground hover:bg-state-active hover:text-foreground"
    >
      <Icon aria-hidden className="size-icon-sm" />
    </span>
  );
}

/** The date slot: the date at rest, the four actions on hover, in the same place. An
 *  Outbox email (`still`) keeps its time: it isn't a conversation to triage. */
function DateSlot({
  when,
  ids,
  actions,
  still,
}: {
  when: string;
  ids: string[];
  actions: V4RowActions;
  still?: boolean;
}) {
  const setAside = actions.setAside;
  const rest = still ? "" : "group-hover:hidden";
  return (
    <span data-row-slot className="flex h-5.5 w-26 shrink-0 items-center justify-end">
      <time
        className={cn(
          "text-xs whitespace-nowrap text-subtle-foreground tabular-nums group-data-[sel]:text-muted-foreground",
          rest,
        )}
      >
        {when}
      </time>
      {still ? null : <SlotActions ids={ids} actions={actions} setAside={setAside} />}
    </span>
  );
}

function SlotActions({
  ids,
  actions,
  setAside,
}: {
  ids: string[];
  actions: V4RowActions;
  setAside: V4RowActions["setAside"];
}) {
  return (
    <>
      <span data-row-actions className="hidden items-center gap-0.5 group-hover:flex">
        <HoverAction label="Done" hint="e" icon={Check} onClick={() => actions.done(ids)} />
        <HoverAction label="Snooze" hint="h" icon={Clock3} onClick={() => actions.snooze(ids)} />
        {setAside ? (
          <HoverAction label="Set aside" hint="⇧S" icon={Bookmark} onClick={() => setAside(ids)} />
        ) : null}
        <HoverAction label="Task" hint="t" icon={ListPlus} onClick={() => actions.task(ids)} />
      </span>
    </>
  );
}

/** Initials on the person's hue (automated senders neutral), the account ring around
 *  them with two or more accounts, a check once picked. */
function Lead({
  person,
  automated,
  picked,
  ring,
  size,
  onPick,
}: {
  person: { name: string; email: string };
  automated: boolean;
  picked: boolean;
  ring: LabelColor | null;
  size: "md" | "sm" | "xs";
  onPick: () => void;
}) {
  const circle = (
    <span
      aria-hidden
      data-avatar
      data-picked={picked ? "true" : undefined}
      data-label={
        picked
          ? undefined
          : automated
            ? "gray"
            : avatarHue(person.email.toLowerCase() || person.name || "?")
      }
      title={picked ? "Deselect (x)" : "Select (x)"}
      onClick={stop(onPick)}
      className={cn(
        "flex items-center justify-center rounded-full leading-none font-semibold",
        size === "md"
          ? "size-5.5 text-3xs"
          : size === "sm"
            ? "size-4.5 text-3xs"
            : "size-4 text-3xs",
        picked ? "bg-primary text-primary-foreground" : "bg-label-fill text-foreground",
      )}
    >
      {picked ? (
        <Check aria-hidden className="size-3" strokeWidth={3} />
      ) : (
        initialsOf(person.name || person.email)
      )}
    </span>
  );
  if (!ring) return <span className="flex shrink-0 p-1">{circle}</span>;
  return (
    <span
      aria-hidden
      data-account-ring
      data-label={ring}
      className="tag-dot flex shrink-0 rounded-full p-0.5"
    >
      <span className="flex rounded-full bg-card p-0.5">{circle}</span>
    </span>
  );
}

const FLAG_ICONS: Record<V4Flag["id"], typeof Check> = {
  task: ListTodo,
  reply: Reply,
  assigned: User,
  attachment: Paperclip,
  invite: CalendarDays,
  agent: Zap,
  grouped: Layers,
  sends: Clock3,
  failed: AlertTriangle,
  late: Clock3,
  "send-again": Send,
  back: Clock3,
  followup: Reply,
  done: Archive,
  in: Inbox,
  moved: Folder,
};

function Flags({
  flags,
  compact,
  onSendAgain,
}: {
  flags: readonly V4Flag[];
  compact: boolean;
  /** Pointer-only, as the hover actions (the reader's ⋯ has Send again for the keys). */
  onSendAgain?: () => void;
}) {
  if (flags.length === 0) return null;
  return (
    <span
      data-row-flags
      className={cn(
        "flex min-w-0 gap-1.5",
        compact ? "max-w-36 shrink-0 flex-nowrap overflow-hidden" : "mt-1 flex-wrap",
      )}
    >
      {flags.map((f) => (
        <span
          key={f.id}
          data-flag={f.id}
          title={f.id === "send-again" ? "Send again opens a copy as a new draft" : undefined}
          onClick={f.id === "send-again" && onSendAgain ? stop(onSendAgain) : undefined}
          className={cn(
            f.id === "send-again" && onSendAgain && "cursor-pointer hover:bg-state-active",
            "inline-flex h-(--ctrl-h-xs) items-center gap-1 rounded-sm bg-state-hover px-2 text-2xs font-medium whitespace-nowrap",
            f.hot
              ? "text-foreground ring-1 ring-hairline ring-inset"
              : f.warn
                ? "text-warning"
                : "text-muted-foreground",
            // Send again shows on the row's hover or cursor (Mike's list 15), keeping its room so
            // nothing shifts; on every Sent row at once it read as clutter.
            f.id === "send-again" && "invisible group-hover:visible group-data-[sel]:visible",
          )}
        >
          {(() => {
            const Icon = FLAG_ICONS[f.id];
            return <Icon aria-hidden className="size-3 shrink-0" />;
          })()}
          {f.text}
        </span>
      ))}
    </span>
  );
}

export type V4RowProps = {
  row: MailThreadRow;
  /** A grouped sender's row stands for all of its conversations. */
  group?: GroupedRow | null;
  cursor: boolean;
  picked: boolean;
  density: MailDensity;
  nowMs: number;
  self: ReadonlySet<string>;
  /** The account's hue for the ring; null with one account. */
  ring: LabelColor | null;
  accountName?: string;
  extras?: MailRowExtras;
  actions: V4RowActions;
  /** A Cards row (#cards): the name alone (bolder when unread), the subject quiet. */
  card?: boolean;
};

function rowFacts(p: V4RowProps) {
  const { row, group } = p;
  const summary = group ? p.extras?.groupSummary : undefined;
  const unread = group ? group.rows.some((r) => r.unread) : row.unread;
  const x = p.extras;
  return {
    who: group ? group.name : (x?.who ?? v4Who(row, p.self)),
    subject: summary ?? v4Subject(row),
    snippet:
      summary && group
        ? `${v4Subject(row)}, and ${group.rows.length - 1} more`
        : (x?.snippet ?? row.snippet),
    flags: v4Flags(row, x, p.nowMs, group?.rows.length ?? 0),
    when: x?.when ?? v4When(row, p.nowMs),
    unread,
    strong: unread ? "font-semibold text-foreground" : "",
    // A read row's name steps back (Mike's list 12), so unread ones stand out.
    quiet: unread ? "" : "font-normal text-muted-foreground",
  };
}

type Facts = ReturnType<typeof rowFacts>;

/** Hover, the cursor and a pick each look different (§0.6, AC14). */
function rowLook(cursor: boolean, picked: boolean): string {
  if (cursor && picked) return "bg-state-selected-hover ring-1 ring-state-selected-edge ring-inset";
  if (cursor) return "bg-state-selected ring-1 ring-state-selected-edge ring-inset";
  if (picked) return "bg-state-selected ring-1 ring-hairline ring-inset";
  return "hover:bg-state-hover";
}

function RowName({ p, f, oneLine }: { p: V4RowProps; f: Facts; oneLine: boolean }) {
  const count = p.group || p.card ? 0 : p.row.messageCount;
  return (
    <span
      data-row-who
      className={cn(
        "relative flex min-w-0 items-center gap-1.5 text-sm font-medium",
        oneLine && (p.card ? "max-w-44 shrink-0" : "w-44 shrink-0"),
        f.strong,
        f.quiet,
      )}
    >
      {/* The unread dot hangs in the gap left of the name (call 160), so names line up
          with the subjects under them; a read row draws none. */}
      {p.card || !f.unread ? null : (
        <span
          aria-hidden
          data-unread-dot="true"
          className="absolute inset-y-0 right-full flex w-3 items-center justify-center"
        >
          <span className="size-1.5 rounded-full bg-foreground" />
        </span>
      )}
      <span className="truncate">{f.who}</span>
      {p.extras?.screen ? (
        <span className="truncate text-xs font-normal text-subtle-foreground">
          {p.extras.screen.address}
        </span>
      ) : null}
      {count > 1 ? (
        <span className="shrink-0 font-normal text-subtle-foreground">{count}</span>
      ) : null}
    </span>
  );
}

function RowSubject({ p, f, oneLine }: { p: V4RowProps; f: Facts; oneLine: boolean }) {
  return (
    <span
      data-row-subject
      title={p.row.subject || undefined}
      className={cn(
        "min-w-0 truncate text-sm text-muted-foreground",
        oneLine && "flex-1",
        !p.card && f.strong,
      )}
    >
      {f.subject}
    </span>
  );
}

const LEAD_SIZE: Record<MailDensity, "md" | "sm" | "xs"> = {
  comfortable: "md",
  compact: "sm",
  dense: "xs",
};

function RowLead({ p }: { p: V4RowProps }) {
  const { row } = p;
  return (
    <Lead
      person={v4Person(row, p.self)}
      automated={row.tab === "notifications" || row.tab === "newsletters"}
      picked={p.picked}
      ring={p.ring}
      size={LEAD_SIZE[p.density]}
      onPick={() =>
        p.extras?.still ? p.actions.open(row.threadId) : p.actions.togglePick(row.threadId)
      }
    />
  );
}

/** Compact and Dense: one line, no snippet, the date slot fixed at the right. */
function OneLine({ p, f, ids }: { p: V4RowProps; f: Facts; ids: string[] }) {
  return (
    <>
      <RowLead p={p} />
      <span aria-hidden className="contents">
        <RowName p={p} f={f} oneLine />
        <RowSubject p={p} f={f} oneLine />
        <Flags flags={f.flags} compact onSendAgain={sendAgainOf(p)} />
        <RowSlot p={p} f={f} ids={ids} />
      </span>
    </>
  );
}

/** Comfortable: the name line, the subject, the snippet, then the flags. */
function TwoLine({ p, f, ids }: { p: V4RowProps; f: Facts; ids: string[] }) {
  return (
    <>
      <RowLead p={p} />
      <span aria-hidden className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-3">
          <RowName p={p} f={f} oneLine={false} />
          <span className="flex-1" />
          <RowSlot p={p} f={f} ids={ids} />
        </span>
        <RowSubject p={p} f={f} oneLine={false} />
        {p.extras?.screen ? null : (
          <span
            data-row-snippet
            className="min-w-0 truncate text-sm text-subtle-foreground group-data-[sel]:text-muted-foreground"
          >
            {f.snippet}
          </span>
        )}
        <Flags flags={f.flags} compact={false} onSendAgain={sendAgainOf(p)} />
      </span>
    </>
  );
}

/** Sent's Send again, when the page has it and the row offers it. */
function sendAgainOf(p: V4RowProps): (() => void) | undefined {
  const send = p.actions.sendAgain;
  return send && p.extras?.sendAgain ? () => send(p.row.threadId) : undefined;
}

/** A pointer-only button in the slot (New senders' Allow and Block). */
function SlotButton({
  label,
  hint,
  primary,
  onClick,
}: {
  label: string;
  hint: string;
  primary?: boolean;
  onClick: () => void;
}) {
  return (
    <span
      aria-hidden
      data-row-action={label}
      title={`${label} (${keyText(hint)})`}
      onClick={stop(onClick)}
      className={cn(
        "inline-flex h-(--ctrl-h-xs) cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs font-medium",
        primary
          ? "bg-state-active text-foreground hover:bg-state-active-hover"
          : "text-muted-foreground hover:bg-state-hover hover:text-foreground",
      )}
    >
      {label}
      <Kbd>{hint}</Kbd>
    </span>
  );
}

/** The date slot, or New senders' Allow y and Block b in its place (only there). */
function RowSlot({ p, f, ids }: { p: V4RowProps; f: Facts; ids: string[] }) {
  const { allow, block } = p.actions;
  const id = p.row.threadId;
  if (p.extras?.screen && allow && block)
    return (
      <span data-row-slot className="flex shrink-0 items-center justify-end gap-1.5">
        <SlotButton label="Allow" hint="y" primary onClick={() => allow(id)} />
        <SlotButton label="Block" hint="b" onClick={() => block(id)} />
      </span>
    );
  return <DateSlot when={f.when} ids={ids} actions={p.actions} still={p.extras?.still} />;
}

const ROW_HEIGHT_CLASS: Record<MailDensity, string> = {
  comfortable: "items-start py-2.5",
  compact: "h-8 items-center",
  dense: "h-7 items-center",
};

export function V4MailRow(p: V4RowProps) {
  const { row, group, cursor, picked, density, actions } = p;
  const still = !!p.extras?.still;
  const f = rowFacts(p);
  const ids = group ? group.rows.map((r) => r.threadId) : [row.threadId];
  const spoken = v4SpokenName({
    who: f.who,
    row: { ...row, unread: f.unread },
    when: f.when,
    subject: f.subject,
    flags: f.flags,
    account: p.ring ? p.accountName : null,
    picked,
  });
  return (
    <div
      role="option"
      aria-selected={cursor || picked}
      data-mail-row
      data-thread-id={row.threadId}
      data-mail-group={group?.key}
      data-picked={picked ? "true" : undefined}
      data-cursor={cursor ? "true" : undefined}
      data-sel={cursor || picked ? "" : undefined}
      data-row-density={density}
      tabIndex={-1}
      draggable={!still}
      onDragStart={(e) => {
        if (still) return;
        if (actions.dragStart) return actions.dragStart(row.threadId, e);
        e.dataTransfer.setData(MAIL_THREAD_MIME, row.threadId);
        e.dataTransfer.effectAllowed = "link";
      }}
      onDragEnd={actions.dragEnd}
      onClick={(e) => {
        if (still) actions.open(row.threadId);
        else if (e.shiftKey) actions.pickRange(row.threadId);
        else if (e.metaKey || e.ctrlKey) actions.togglePick(row.threadId);
        else actions.open(row.threadId);
      }}
      className={cn(
        "group relative flex w-full cursor-default gap-3 rounded-md px-(--panel-pad) text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        ROW_HEIGHT_CLASS[density],
        rowLook(cursor, picked),
      )}
    >
      {/* The row's name, read with commas (AC70); the visual parts are hidden from
          assistive tech, so the initials are never compared to it. */}
      <span data-row-name className="sr-only">
        {spoken}
      </span>
      {density === "comfortable" ? (
        <TwoLine p={p} f={f} ids={ids} />
      ) : (
        <OneLine p={p} f={f} ids={ids} />
      )}
    </div>
  );
}
