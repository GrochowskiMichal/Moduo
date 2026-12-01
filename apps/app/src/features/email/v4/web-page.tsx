// Mail v4 on the web (specs/mail-v4.md §15, §11, AC66; #web): mail lives on your
// computer, so the web lists only the conversations linked to your work. The left
// panel has one place, "Linked conversations"; the list says why ("Your mail lives on
// your computer. Here: the conversations linked to your tasks, notes and contacts.")
// and each row carries its link flags in the v4 row look; the right card is Task; the
// bar keeps Search and Quick capture (no New email: mail is written on the computer).
// Everything here is what the links already carry (the ref's subject, sender, time and
// line, and the linked items' names): the page never asks for a mail body.

import { AlertCircle, CalendarDays, CheckSquare, FileText, Globe, Link2, User } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { useHideBottomBarTools } from "@/components/app/bottom-bar-mode";
import { FeaturePanelsShell } from "@/components/app/feature-panels-shell";
import { RightPanel } from "@/components/app/right-panel";
import { avatarHue } from "@/components/ui/avatar";
import { NavRow } from "@/components/ui/nav-row";
import { initialsOf } from "@/lib/initials";
import type { PanelViewDef } from "@/lib/panel-registry";
import type { EmailThreadRef } from "@/lib/runtime.types";
import { cn } from "@/lib/utils";

import type { MailTaskDetail } from "../panels/task-view";
import { formatRowTime, stripSubject } from "../ui/mail-row-model";
import type { WebLinkedEntity } from "../ui/use-web-thread-links";
import { V4HeaderRow } from "./mail-list-header";
import { V4SkeletonRows, V4SystemLine } from "./mail-list-states";
import { MAIL_RIGHT_OVERLAY_BELOW } from "./mail-v4-frame";
import type { V4PanelTask } from "./panel-model";
import { type V4TaskState, V4TaskView } from "./panel-work";

/** What the web page reads: refs and their links, and the linked tasks from Tasks. */
export type WebMailSource = {
  refs: readonly EmailThreadRef[];
  /** Each ref's linked items; undefined while unknown (then every ref shows). After a
   *  failed links read, a ref missing from it wasn't read: it shows too. */
  links: Readonly<Record<string, readonly WebLinkedEntity[]>> | undefined;
  loading: boolean;
  /** A read failed: the refs ("refs") or some of their links ("links"). */
  failed?: "refs" | "links" | null;
  taskFor: (taskId: string) => MailTaskDetail | null;
  /** Marks a Tasks task done or not; false when Tasks doesn't have it. */
  completeTask?: (taskId: string, done: boolean) => boolean;
};

/** Search and Quick capture stay; New email is the computer's (§11, 59 b). */
const WEB_HIDDEN_TOOLS = ["create"] as const;

const TASK_VIEW: readonly PanelViewDef[] = [
  { id: "task", label: "Task", group: "about", icon: CheckSquare },
];

const FLAG: Record<WebLinkedEntity["kind"], { word: string; icon: typeof Link2 }> = {
  task: { word: "Task", icon: CheckSquare },
  note: { word: "Note", icon: FileText },
  calendar_event: { word: "Event", icon: CalendarDays },
  contact: { word: "Contact", icon: User },
};

const msOf = (iso: string | null | undefined) => (iso ? Date.parse(iso) : Number.NaN);

/** A row shows its first three links, then "+N" for the rest (the row's name reads all). */
export const WEB_FLAGS_SHOWN = 3;

/** The linked ones, newest first (every ref whose links weren't read, too). */
export function linkedRefs(source: WebMailSource): EmailThreadRef[] {
  const links = source.links;
  const unread = (id: string) => source.failed === "links" && !(links && id in links);
  return [...source.refs]
    .filter((r) => !links || unread(r.id) || (links[r.id]?.length ?? 0) > 0)
    .sort((a, b) => (msOf(b.sentAt) || 0) - (msOf(a.sentAt) || 0));
}

const senderOf = (r: EmailThreadRef) => r.fromName?.trim() || r.fromAddr || "Unknown sender";

function Avatar({ r }: { r: EmailThreadRef }) {
  const name = senderOf(r);
  return (
    <span className="flex shrink-0 p-1">
      <span
        aria-hidden
        data-avatar
        data-label={avatarHue((r.fromAddr ?? name).toLowerCase())}
        className="flex size-5.5 items-center justify-center rounded-full bg-label-fill text-3xs leading-none font-semibold text-foreground"
      >
        {initialsOf(name)}
      </span>
    </span>
  );
}

function LinkFlag({ link, onOpen }: { link: WebLinkedEntity; onOpen?: () => void }) {
  const { word, icon: Icon } = FLAG[link.kind];
  return (
    <button
      type="button"
      data-flag={link.kind}
      onClick={(e) => {
        e.stopPropagation();
        onOpen?.();
      }}
      className="inline-flex h-(--ctrl-h-xs) max-w-64 min-w-0 items-center gap-1 rounded-sm bg-state-hover px-2 text-2xs font-medium whitespace-nowrap text-muted-foreground outline-none hover:bg-state-active hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon aria-hidden className="size-3 shrink-0" />
      <span className="truncate">
        {word}: {link.title}
      </span>
    </button>
  );
}

function WebRow({
  r,
  links,
  selected,
  nowMs,
  onSelect,
  onOpenEntity,
}: {
  r: EmailThreadRef;
  links: readonly WebLinkedEntity[];
  selected: boolean;
  nowMs: number;
  onSelect: () => void;
  onOpenEntity?: (link: WebLinkedEntity) => void;
}) {
  const at = msOf(r.sentAt);
  const when = Number.isNaN(at) ? "" : formatRowTime(at, nowMs);
  const subject = stripSubject(r.subject) || "(no subject)";
  const flags = links.map((l) => `${FLAG[l.kind].word}: ${l.title}`);
  const [allFlags, setAllFlags] = useState(false);
  return (
    <div
      role="option"
      aria-selected={selected}
      aria-label={[senderOf(r), when, subject, ...flags].filter(Boolean).join(", ")}
      tabIndex={-1}
      data-mail-row
      data-web-row
      data-thread-ref-id={r.id}
      data-thread-key={r.threadKey}
      data-sel={selected ? "" : undefined}
      onClick={onSelect}
      className={cn(
        "group relative flex w-full cursor-default items-start gap-3 rounded-md px-(--panel-pad) py-2.5 text-left outline-none",
        selected
          ? "bg-state-selected ring-1 ring-state-selected-edge ring-inset"
          : "hover:bg-state-hover",
      )}
    >
      <Avatar r={r} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span aria-hidden className="flex min-w-0 items-center gap-3">
          <span className="min-w-0 truncate text-sm font-medium">{senderOf(r)}</span>
          <span className="flex-1" />
          <span className="shrink-0 text-xs text-subtle-foreground tabular-nums">{when}</span>
        </span>
        <span aria-hidden className="min-w-0 truncate text-sm text-muted-foreground">
          {subject}
        </span>
        {r.snippet ? (
          <span
            aria-hidden
            className="min-w-0 truncate text-sm text-subtle-foreground group-data-[sel]:text-muted-foreground"
          >
            {r.snippet}
          </span>
        ) : null}
        {links.length > 0 ? (
          <span data-row-flags className="mt-1 flex min-w-0 flex-wrap gap-1.5">
            {(allFlags ? links : links.slice(0, WEB_FLAGS_SHOWN)).map((l) => (
              <LinkFlag key={`${l.kind}:${l.id}`} link={l} onOpen={() => onOpenEntity?.(l)} />
            ))}
            {!allFlags && links.length > WEB_FLAGS_SHOWN ? (
              <button
                type="button"
                data-flag-more
                aria-label={`Show ${links.length - WEB_FLAGS_SHOWN} more links`}
                title={flags.slice(WEB_FLAGS_SHOWN).join("\n")}
                onClick={(e) => {
                  e.stopPropagation();
                  setAllFlags(true);
                }}
                className="inline-flex h-(--ctrl-h-xs) items-center rounded-sm bg-state-hover px-2 text-2xs font-medium whitespace-nowrap text-muted-foreground outline-none hover:bg-state-active hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                +{links.length - WEB_FLAGS_SHOWN}
              </button>
            ) : null}
          </span>
        ) : null}
      </span>
    </div>
  );
}

function asPanelTask(t: MailTaskDetail): V4PanelTask {
  return {
    id: t.id,
    title: t.title,
    done: t.done ?? false,
    status: t.status || null,
    due: t.due,
    dueShort: t.due,
    assignee: null,
    project: t.project,
    newReplyAtMs: null,
    offline: false,
  };
}

/** "Ana: “Could we see two more crops of the harbour shot before Friday?”" from the ref. */
function excerptOf(r: EmailThreadRef): string | null {
  const text = r.snippet.trim();
  if (!text) return null;
  const first = text.match(/^.*?[.?!](\s|$)/)?.[0]?.trim() ?? text;
  return `${senderOf(r).split(/\s+/)[0]}: “${first}”`;
}

/** The selected conversation's task, as the Task view shows it. */
export function webTaskState(source: WebMailSource, r: EmailThreadRef | null): V4TaskState {
  if (!r) return { kind: "none" };
  const link = source.links?.[r.id]?.find((l) => l.kind === "task");
  if (!link) return { kind: "no-task" };
  // Tasks may not have it (yet): the link's own name stands in.
  const detail = source.taskFor(link.id) ?? {
    id: link.id,
    title: link.title,
    status: "",
    due: null,
    project: null,
    notes: "",
  };
  return {
    kind: "task",
    task: asPanelTask(detail),
    source: {
      subject: stripSubject(r.subject) || "(no subject)",
      excerpt: excerptOf(r),
      newReplyAt: null,
    },
  };
}

function useCursor(ids: readonly string[], highlighted: string | null) {
  const [cursor, setCursor] = useState<string | null>(null);
  // A `?thread=` deep link selects its conversation.
  useEffect(() => {
    if (highlighted) setCursor(highlighted);
  }, [highlighted]);
  const current = cursor && ids.includes(cursor) ? cursor : (ids[0] ?? null);
  const move = (by: number) => {
    const at = current ? ids.indexOf(current) : -1;
    const next = ids[Math.min(ids.length - 1, Math.max(0, at + by))];
    if (next) setCursor(next);
  };
  return { current, setCursor, move };
}

export function MailV4Web({
  source,
  nowMs,
  highlightedRefId = null,
  onOpenEntity,
}: {
  source: WebMailSource;
  nowMs: number;
  highlightedRefId?: string | null;
  onOpenEntity?: (link: WebLinkedEntity) => void;
}) {
  useHideBottomBarTools(WEB_HIDDEN_TOOLS);
  const linked = linkedRefs(source);
  const ids = linked.map((r) => r.id);
  const { current, setCursor, move } = useCursor(ids, highlightedRefId);
  const selected = linked.find((r) => r.id === current) ?? null;
  const [alsoDone, setAlsoDone] = useState(true);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!current) return;
    list.current
      ?.querySelector(`[data-thread-ref-id="${CSS.escape(current)}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [current]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "j") move(1);
    else if (e.key === "ArrowUp" || e.key === "k") move(-1);
    else return;
    e.preventDefault();
  };
  const state = webTaskState(source, selected);
  const taskId = state.kind === "task" ? state.task.id : null;
  const taskDone = state.kind === "task" ? state.task.done : false;
  const complete = source.completeTask;
  return (
    <FeaturePanelsShell
      feature="email"
      flushCenter
      rightOverlayBelow={MAIL_RIGHT_OVERLAY_BELOW}
      left={
        <nav aria-label="Mail places" data-mail-pane="rail" className="flex flex-col gap-px">
          <NavRow
            label="Linked conversations"
            icon={<Link2 aria-hidden />}
            count={source.loading || source.failed ? undefined : linked.length}
            current
            onSelect={() => list.current?.focus()}
          />
        </nav>
      }
      center={
        <section
          aria-label="Mail list"
          data-mail-pane="list"
          data-mail-web
          className="flex h-full min-h-0 w-full min-w-0 flex-col"
        >
          <V4HeaderRow>
            <h2 className="mr-2 shrink-0 truncate font-display text-lg font-semibold text-foreground">
              Mail
            </h2>
          </V4HeaderRow>
          <V4SystemLine icon={<Globe aria-hidden className="size-icon-sm shrink-0" />}>
            Your mail lives on your computer. Here: the conversations linked to your tasks, notes
            and contacts.
          </V4SystemLine>
          {source.failed === "links" && !source.loading ? (
            <V4SystemLine icon={<AlertCircle aria-hidden className="size-icon-sm shrink-0" />}>
              Couldn't load what these conversations are linked to.
            </V4SystemLine>
          ) : null}
          <WebBody
            loading={source.loading}
            failed={source.failed === "refs"}
            empty={linked.length === 0}
          >
            <div
              ref={list}
              role="listbox"
              aria-label="Linked conversations"
              tabIndex={0}
              onKeyDown={onKeyDown}
              className="pane-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-(--panel-pad) py-1 outline-none"
            >
              {linked.map((r) => (
                <WebRow
                  key={r.id}
                  r={r}
                  links={source.links?.[r.id] ?? []}
                  selected={r.id === current}
                  nowMs={nowMs}
                  onSelect={() => setCursor(r.id)}
                  onOpenEntity={onOpenEntity}
                />
              ))}
            </div>
          </WebBody>
        </section>
      }
      right={
        <div data-mail-panel="task" className="flex h-full min-h-0 flex-col">
          <RightPanel
            module="email"
            viewDefs={TASK_VIEW}
            activeId="task"
            onChange={() => {}}
            views={{
              task: () => (
                <V4TaskView
                  state={state}
                  selfName="You"
                  alsoDone={alsoDone}
                  onAlsoDone={setAlsoDone}
                  alsoDoneFixed
                  makeKey="t"
                  onComplete={
                    taskId && complete ? () => void complete(taskId, !taskDone) : undefined
                  }
                  onOpenTask={
                    taskId
                      ? () => onOpenEntity?.({ kind: "task", id: taskId, title: "" })
                      : undefined
                  }
                />
              ),
            }}
          />
        </div>
      }
    />
  );
}

function WebBody({
  loading,
  failed,
  empty,
  children,
}: {
  loading: boolean;
  /** The refs couldn't be read: unknown, so never "No linked conversations yet". */
  failed: boolean;
  empty: boolean;
  children: ReactNode;
}) {
  if (loading && empty)
    return (
      <div role="status" aria-label="Loading linked conversations">
        <V4SkeletonRows n={3} density="comfortable" />
      </div>
    );
  if (failed && empty)
    return (
      <div
        role="alert"
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-8 text-center"
      >
        <p className="max-w-md text-sm text-muted-foreground">
          Couldn't load your linked conversations. Try again in a moment.
        </p>
      </div>
    );
  if (empty)
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
        <h3 className="font-display text-base font-semibold text-foreground">
          No linked conversations yet
        </h3>
        <p className="max-w-md text-sm text-muted-foreground">
          Link an email to a task, a note or a contact in Moduo on your computer and it shows here.
        </p>
      </div>
    );
  return <>{children}</>;
}
