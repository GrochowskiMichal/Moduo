/**
 * A D.I.'s approval message in the D.I. channel (ANW-9; specs/anw-v1.md AC12,
 * AC13, AC14). It shows the item, the reason and before → after per field,
 * with no buttons: the person decides by Reply (approve / reject), so "Reply
 * approve or reject" is its only hint. Once decided, the same one line says
 * the outcome, so the chat's virtualised row keeps its height.
 *
 * It draws from the message's own body, as anw_op_propose writes it
 * (20261201050000), and its `anwState`, which the server keeps in step: no
 * read of its own, so the row is measured once and someone who can't see the
 * item reads the same "open it to read the details" the body says.
 */

import type { AnwProposalState } from "@contracts/vocabularies";
import { ArrowRight } from "lucide-react";

import { formatDate, formatDayTime } from "../../lib/time-format";
import { cn } from "../../lib/utils";

export type ProposalChange = { field: string; before: string | null; after: string };

export type ParsedProposal = {
  headline: string;
  reason: string | null;
  changes: ProposalChange[];
  /** Some values were cut for the message: the proposal holds the exact change. */
  shortened: boolean;
};

const MENTION = /^\s*<@[^>]+>\s*/;
const CHANGE = /^•\s+([^:]+):\s?(.*)$/;
const ARROW = " → ";

/** The server's body, line by line (never throws: an unknown line is left out). */
export function parseProposalBody(body: string): ParsedProposal {
  const lines = body.split("\n");
  const headline = (lines[0] ?? "").replace(MENTION, "").replace(/\*\*/g, "").trim();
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
  return { headline, reason, changes, shortened };
}

const FIELD_LABELS: Record<string, string> = {
  assignee_id: "Assignee",
  owner_id: "Owner",
  scheduled_at: "Scheduled",
  due_at: "Due",
  due_date: "Due",
  bucket_id: "Project",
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

/** A date the server wrote as ISO reads as a day (and time); anything else as written. */
function valueText(value: string): string {
  if (ISO_DAY.test(value)) return formatDate(`${value}T00:00:00`);
  if (ISO_TIME.test(value) && !Number.isNaN(Date.parse(value))) return formatDayTime(value);
  return value;
}

const OUTCOME: Record<AnwProposalState, string> = {
  pending: "Reply approve or reject",
  approved: "Approved",
  rejected: "Rejected",
  stale: "Stale · the item changed after this was proposed",
  cancelled: "Cancelled",
  failed: "Couldn't apply this change",
};

export function ApprovalMessage({
  body,
  state,
  className,
}: {
  body: string;
  state: AnwProposalState | null | undefined;
  className?: string;
}) {
  const p = parseProposalBody(body);
  const s: AnwProposalState = state ?? "pending";
  const decided = s !== "pending";
  return (
    <div
      data-slot="approval-message"
      data-state={s}
      className={cn(
        "mt-0.5 flex min-w-0 flex-col gap-1.5 rounded-lg border border-dashed border-pencil px-(--pad-x-sm) py-(--pad-y-sm) text-md leading-normal",
        className,
      )}
    >
      <p className="font-medium break-words text-foreground">{p.headline}</p>
      {p.reason ? (
        <p className="break-words text-muted-foreground">
          <span className="text-subtle-foreground">Why: </span>
          <span>{p.reason}</span>
        </p>
      ) : null}
      {p.changes.length > 0 ? (
        <dl className="flex min-w-0 flex-col gap-0.5 text-sm">
          {p.changes.map((c) => (
            <div
              key={c.field}
              data-slot="approval-change"
              className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-(--pad-x-sm)"
            >
              <dt className="truncate text-muted-foreground">{fieldLabel(c.field)}</dt>
              <dd className="flex min-w-0 flex-wrap items-center gap-x-1.5 break-words">
                {c.before !== null ? (
                  <>
                    <span className="text-muted-foreground line-through decoration-subtle-foreground">
                      {valueText(c.before)}
                    </span>
                    <ArrowRight
                      className="size-icon-xs shrink-0 text-subtle-foreground"
                      aria-label="to"
                    />
                  </>
                ) : null}
                <span className="text-foreground">{valueText(c.after)}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {p.shortened ? (
        <p className="text-xs text-subtle-foreground">Some values are shortened here.</p>
      ) : null}
      <p
        data-slot="approval-outcome"
        data-state={s}
        className={cn(
          "text-xs",
          decided ? "font-medium text-foreground" : "text-subtle-foreground",
        )}
      >
        {OUTCOME[s]}
      </p>
    </div>
  );
}
