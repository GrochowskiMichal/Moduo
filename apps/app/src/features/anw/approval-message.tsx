/**
 * A D.I.'s approval message in the D.I. channel (ANW-9; specs/anw-v1.md AC12,
 * AC13, AC14). It shows the item, the reason and before → after per field,
 * with no buttons: the person decides by Reply (approve / reject), so "Reply
 * approve or reject" is its only hint. Once decided, the same one line says
 * the outcome, so the chat's virtualised row keeps its height.
 *
 * It draws from the message's own body, as anw_op_propose writes it
 * (20261201050000), and its `anwState`, which the server keeps in step. The
 * item itself comes from the app's reference store (access-filtered, live):
 * a reader who can see it gets "Open the task" in the outcome line, which
 * opens it (a link, not a button: the decision stays a Reply); a reader who
 * can't gets no link and nothing that names it. The link and the deleted
 * wording sit in that one line, so the row's height doesn't move when they
 * land. When the item is hidden from some members the body carries no
 * values: whoever can see it reads before → after on the item's own line.
 */

import type { AnwProposalState } from "@contracts/vocabularies";
import { ArrowRight } from "lucide-react";
import type { MouseEvent } from "react";

import { entityOpenTarget } from "../../lib/entity-open";
import { formatDate, formatDayTime } from "../../lib/time-format";
import { cn } from "../../lib/utils";
import type { ChatPerson } from "../chat/model";
import { Mention } from "../chat/stream/message-body";
import { useReference, useReferenceHost } from "../spine/references/context";
import { openReference } from "../spine/references/open";
import type { ReferenceRef, ReferenceState } from "../spine/references/types";

export type ProposalChange = { field: string; before: string | null; after: string };

export type ParsedProposal = {
  /** The person the message @mentions (the D.I.'s person), or null. */
  mention: string | null;
  headline: string;
  reason: string | null;
  changes: ProposalChange[];
  /** Some values were cut for the message: the proposal holds the exact change. */
  shortened: boolean;
};

const MENTION = /^\s*<@([^>]+)>\s*/;
const CHANGE = /^•\s+([^:]+):\s?(.*)$/;
const ARROW = " → ";

/** The server's body, line by line (never throws: an unknown line is left out). */
export function parseProposalBody(body: string): ParsedProposal {
  const lines = body.split("\n");
  const first = lines[0] ?? "";
  const mention = MENTION.exec(first)?.[1]?.trim() || null;
  const headline = first.replace(MENTION, "").replace(/\*\*/g, "").trim();
  let reason: string | null = null;
  let shortened = false;
  const changes: ProposalChange[] = [];
  for (const line of lines.slice(1)) {
    if (line.startsWith("Why: ")) {
      reason = line.slice("Why: ".length).trim() || null;
      continue;
    }
    if (line.startsWith("Some values are shortened here")) {
      shortened = true;
      continue;
    }
    const m = CHANGE.exec(line);
    if (!m) continue;
    const field = m[1]!.trim();
    const rest = m[2] ?? "";
    // Values are one plain line with markup removed (anw__plain), and a
    // create has no before: the first " → " splits them.
    const at = rest.indexOf(ARROW);
    changes.push(
      at < 0
        ? { field, before: null, after: rest }
        : { field, before: rest.slice(0, at), after: rest.slice(at + ARROW.length) },
    );
  }
  return { mention, headline, reason, changes, shortened };
}

const FIELD_LABELS: Record<string, string> = {
  assignee_id: "Assignee",
  owner_id: "Owner",
  scheduled_at: "Scheduled",
  due_at: "Due",
  due_date: "Due",
  bucket_id: "Project",
  // ANW-10: an event's fields, by the calendar patch's names.
  title: "Title",
  description: "Notes",
  startsAt: "Starts",
  endsAt: "Ends",
  allDay: "All day",
  rrule: "Repeats",
  location: "Place",
  attendees: "People",
  conferenceUrl: "Link",
  isPrivate: "Private",
  calendarId: "Calendar",
};

/** "scheduled_at" → "Scheduled", "priority" → "Priority". */
export function fieldLabel(field: string): string {
  const known = FIELD_LABELS[field];
  if (known) return known;
  const words = field.replace(/_id$/, "").replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : field;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERSON_FIELDS = new Set(["assignee_id", "owner_id"]);

/** A date the server wrote as ISO reads as a day (and time); anything else as written. */
function valueText(value: string): string {
  if (ISO_DAY.test(value)) return formatDate(`${value}T00:00:00`);
  if (ISO_TIME.test(value) && !Number.isNaN(Date.parse(value))) return formatDayTime(value);
  return value;
}

/** What an item reads as to this reader: its title, or null when they can't open it. */
function shownTitle(state: ReferenceState | null): string | null {
  if (state?.status === "ready") return state.facts.title;
  if (state?.status === "archived") return state.title;
  return null;
}

/** A project by name, through the reference store: "a project" for one this reader can't see. */
function ProjectName({ id }: { id: string }) {
  const state = useReference({ type: "bucket", id });
  return <>{shownTitle(state) ?? "a project"}</>;
}

/** One value of a change: "—" for none, a project or person by name, a date as a day. */
function ChangeValue({
  field,
  value,
  nameOf,
}: {
  field: string;
  value: unknown;
  nameOf?: (id: string) => string | null;
}) {
  if (value === null || value === undefined || value === "") return <>—</>;
  if (typeof value === "string") {
    if (field === "bucket_id" && UUID.test(value)) return <ProjectName id={value} />;
    if (PERSON_FIELDS.has(field) && UUID.test(value)) return <>{nameOf?.(value) ?? "someone"}</>;
    return <>{valueText(value)}</>;
  }
  if (typeof value === "boolean") return <>{value ? "Yes" : "No"}</>;
  return <>{typeof value === "object" ? JSON.stringify(value) : String(value)}</>;
}

/** A change as shown: `hasBefore` is false for a new item's fields. */
export type ShownChange = { field: string; before?: unknown; after: unknown; hasBefore: boolean };

/** Before → after, one row per field (the card's, and the item's waiting line). */
export function ProposalChanges({
  changes,
  nameOf,
  className,
}: {
  changes: readonly ShownChange[];
  nameOf?: (id: string) => string | null;
  className?: string;
}) {
  if (changes.length === 0) return null;
  return (
    <dl className={cn("flex min-w-0 flex-col gap-0.5 text-sm", className)}>
      {changes.map((c) => (
        <div
          key={c.field}
          data-slot="approval-change"
          className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-(--pad-x-sm)"
        >
          <dt className="truncate text-muted-foreground">{fieldLabel(c.field)}</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-x-1.5 break-words">
            {c.hasBefore ? (
              <>
                <span className="text-muted-foreground line-through decoration-subtle-foreground">
                  <ChangeValue field={c.field} value={c.before} nameOf={nameOf} />
                </span>
                <ArrowRight
                  className="size-icon-xs shrink-0 text-subtle-foreground"
                  aria-label="to"
                />
              </>
            ) : null}
            <span className="text-foreground">
              <ChangeValue field={c.field} value={c.after} nameOf={nameOf} />
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

const OUTCOME: Record<AnwProposalState, string> = {
  pending: "Reply approve or reject",
  approved: "Approved",
  rejected: "Rejected",
  stale: "Stale · the item changed after this was proposed",
  cancelled: "Cancelled",
  failed: "Couldn't apply this change",
};

/** The item's noun in the card's words. */
function itemNoun(type: string): string {
  if (type === "bucket" || type === "project") return "project";
  if (type === "event") return "event";
  return "task";
}

/** The outcome line's words: a stale proposal on a deleted item says so, not "changed". */
export function proposalOutcome(
  state: AnwProposalState,
  item: ReferenceState | null,
  noun: string,
): string {
  if (state === "stale" && item?.status === "deleted") return `Stale · the ${noun} was deleted`;
  return OUTCOME[state];
}

/** The href the item's link carries (the entity-open route), for a new tab or a copy. */
function itemHref(ref: ReferenceRef): string | undefined {
  const target = entityOpenTarget(ref.type, ref.id);
  if (!target) return undefined;
  const qs = target.search ? `?${new URLSearchParams(target.search).toString()}` : "";
  return `${target.to}${qs}`;
}

export function ApprovalMessage({
  body,
  state,
  item,
  selfId,
  personOf,
  className,
}: {
  body: string;
  state: AnwProposalState | null | undefined;
  /** The item the proposal is about (the message's topic), or null. */
  item?: ReferenceRef | null;
  selfId?: string | null;
  personOf?: (id: string) => ChatPerson | undefined;
  className?: string;
}) {
  const p = parseProposalBody(body);
  const s: AnwProposalState = state ?? "pending";
  const decided = s !== "pending";
  const ref = item?.type && item.id ? item : null;
  const itemState = useReference(ref);
  const host = useReferenceHost();
  const noun = itemNoun(ref?.type ?? "task");
  // Only a reader who can open the item gets its link (the store reads through access).
  const canOpen = !!ref && shownTitle(itemState) !== null;
  const onOpen = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!ref) return;
    e.preventDefault();
    openReference(ref, e, host?.openInPanel);
  };
  return (
    <div
      data-slot="approval-message"
      data-state={s}
      className={cn(
        "mt-0.5 flex min-w-0 flex-col gap-1.5 rounded-lg border border-dashed border-pencil px-(--pad-x-sm) py-(--pad-y-sm) text-md leading-normal",
        className,
      )}
    >
      <p className="font-medium break-words text-foreground">
        {p.mention ? (
          <>
            <Mention
              label={`@${personOf?.(p.mention)?.name ?? "former member"}`}
              me={p.mention === selfId}
            />{" "}
          </>
        ) : null}
        {p.headline}
      </p>
      {p.reason ? (
        <p className="break-words text-muted-foreground">
          <span className="text-subtle-foreground">Why: </span>
          <span>{p.reason}</span>
        </p>
      ) : null}
      <ProposalChanges
        changes={p.changes.map((c) => ({
          field: c.field,
          before: c.before,
          after: c.after,
          hasBefore: c.before !== null,
        }))}
      />
      {p.shortened ? (
        <p className="text-xs text-subtle-foreground">Some values are shortened here.</p>
      ) : null}
      <p
        data-slot="approval-outcome"
        data-state={s}
        className={cn(
          "flex min-w-0 items-center gap-1.5 text-xs",
          decided ? "font-medium text-foreground" : "text-subtle-foreground",
        )}
      >
        <span className="min-w-0 truncate">{proposalOutcome(s, itemState, noun)}</span>
        {canOpen && ref ? (
          <>
            <span aria-hidden className="shrink-0 text-subtle-foreground">
              ·
            </span>
            <a
              href={itemHref(ref)}
              onClick={onOpen}
              className="shrink-0 rounded-sm font-normal text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Open the {noun}
            </a>
          </>
        ) : null}
      </p>
    </div>
  );
}
