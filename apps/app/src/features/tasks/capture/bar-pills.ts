// The bar's pills row for a task (search-and-new §4.3 item 5, call 38 a; SN-8): every
// recognised part and every hand pick is a pill, and clicking one undoes it. A token
// goes back into the line as its words (`undoToken`), date words stay words
// (`undoWordSpans`), a hand pick clears. Pure: the body draws what this returns.

import { formatDay, formatDayTime } from "../../../lib/time-format";
import type { PriorityLevel } from "../model";
import type { CaptureToken, CaptureTokenKind, TitleSegment } from "../parse/capture-tokens";
import { recurrenceLabel } from "../parse/recurrence";
import { CATEGORY_LABELS } from "../statuses";
import type { DraftFields } from "./capture-draft";
import { estimateLabel } from "./capture-menus";
import type { PillChange, PillValues } from "./capture-pills";

/** What a pill stands for, for its icon. */
export type BarPillKind = Exclude<CaptureTokenKind, "thing"> | "status";

/** How a pill's click undoes it. */
export type BarPillUndo =
  | { kind: "token"; index: number }
  | { kind: "words"; spans: Array<{ index: number; start: number; end: number }> }
  | { kind: "pick"; change: PillChange };

export type BarPill = {
  key: string;
  kind: BarPillKind;
  label: string;
  /** For a priority pill's bars. */
  level?: PriorityLevel | null;
  undo: BarPillUndo;
};

const PRIORITY_LABEL: Record<PriorityLevel, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const dayLabel = (day: string) => formatDay(new Date(`${day}T00:00:00`));

function tokenPill(token: Exclude<CaptureToken, { kind: "thing" }>, index: number): BarPill {
  const undo: BarPillUndo = { kind: "token", index };
  const key = `token:${index}`;
  if (token.kind === "priority") {
    return { key, kind: "priority", label: PRIORITY_LABEL[token.level], level: token.level, undo };
  }
  return { key, kind: token.kind, label: token.label, undo };
}

/** When the date words land (the time if there is one, else the day, else the repeat). */
function wordsLabel(
  values: PillValues,
  dueTime: string | null | undefined,
): { kind: BarPillKind; label: string } {
  if (values.scheduledAt) return { kind: "schedule", label: formatDayTime(values.scheduledAt) };
  // "do piątku o 15": due Friday, by 15:00 (frame #new-polish).
  if (values.dueDay) {
    return { kind: "due", label: [dayLabel(values.dueDay), dueTime].filter(Boolean).join(" ") };
  }
  if (values.recurrence) return { kind: "repeat", label: cap(recurrenceLabel(values.recurrence)) };
  return { kind: "due", label: "Date" };
}

export type BarPillsInput = {
  /** The line as the body reads it. */
  segments: readonly TitleSegment[];
  /** The date words that apply, by segment (empty when a pick or token sets the date). */
  highlights: ReadonlyArray<{ index: number; start: number; end: number }>;
  /** What the pickers set by hand. */
  fields: DraftFields;
  /** Tokens and picks merged (the dates as they'll save). */
  values: PillValues;
  /** A person's or team's name. */
  personName: (userId: string) => string;
  teamName: (teamId: string) => string;
  /** The due date's time ("15:00"), when the words gave one. */
  dueTime?: string | null;
};

/** The pills, in the order they were typed, then the hand picks. */
export function barPills(input: BarPillsInput): BarPill[] {
  const typed = typedPills(input.segments, input.highlights, input.values, input.dueTime);
  const said = new Set(typed.map((p) => p.kind));
  return [...typed, ...pickedPills(input, said), ...tagPills(input)];
}

/** The line's tokens, with the date words as one pill where they were typed. */
function typedPills(
  segments: BarPillsInput["segments"],
  highlights: BarPillsInput["highlights"],
  values: PillValues,
  dueTime?: string | null,
): BarPill[] {
  const out: BarPill[] = [];
  segments.forEach((segment, index) => {
    if ("token" in segment && segment.token.kind !== "thing") {
      out.push(tokenPill(segment.token, index));
    }
  });
  if (highlights.length === 0) return out;
  const firstIndex = Math.min(...highlights.map((h) => h.index));
  const at = out.findIndex((p) => p.undo.kind === "token" && p.undo.index > firstIndex);
  const pill: BarPill = {
    key: "words",
    ...wordsLabel(values, dueTime),
    undo: { kind: "words", spans: highlights.map((h) => ({ ...h })) },
  };
  out.splice(at === -1 ? out.length : at, 0, pill);
  return out;
}

type PickSpec = {
  kind: BarPillKind;
  /** Its label when the field is set by hand; null when it isn't. */
  label: (input: BarPillsInput) => string | null;
  clear: PillChange;
};

const PICKS: PickSpec[] = [
  {
    kind: "due",
    label: ({ fields }) => (fields.dueDay ? dayLabel(fields.dueDay) : null),
    clear: { field: "due", value: null },
  },
  {
    kind: "schedule",
    label: ({ fields }) => (fields.scheduledAt ? formatDayTime(fields.scheduledAt) : null),
    clear: { field: "schedule", value: null },
  },
  {
    kind: "repeat",
    label: ({ fields }) => (fields.recurrence ? cap(recurrenceLabel(fields.recurrence)) : null),
    clear: { field: "repeat", value: null },
  },
  {
    kind: "person",
    label: ({ fields, personName }) => {
      if (fields.assigneeId === undefined) return null;
      return fields.assigneeId === null ? "Unassigned" : personName(fields.assigneeId);
    },
    clear: { field: "assignee", value: undefined },
  },
  {
    kind: "team",
    label: ({ fields, teamName }) => (fields.teamId ? teamName(fields.teamId) : null),
    clear: { field: "team", value: null },
  },
  {
    kind: "priority",
    label: ({ fields }) => (fields.priority ? PRIORITY_LABEL[fields.priority] : null),
    clear: { field: "priority", value: null },
  },
  {
    kind: "estimate",
    label: ({ fields }) => (fields.estimateMinutes ? estimateLabel(fields.estimateMinutes) : null),
    clear: { field: "estimate", value: null },
  },
  {
    kind: "remind",
    label: ({ fields }) => (fields.remindAt ? `Remind ${formatDayTime(fields.remindAt)}` : null),
    clear: { field: "remind", value: null },
  },
  {
    kind: "status",
    label: ({ fields, values }) =>
      fields.status && values.status ? (values.statusName ?? CATEGORY_LABELS[fields.status]) : null,
    clear: { field: "status", value: null },
  },
];

/** Hand picks the title doesn't already say. */
function pickedPills(input: BarPillsInput, said: ReadonlySet<BarPillKind>): BarPill[] {
  const out: BarPill[] = [];
  for (const spec of PICKS) {
    const label = said.has(spec.kind) ? null : spec.label(input);
    if (label === null) continue;
    out.push({
      key: `pick:${spec.kind}`,
      kind: spec.kind,
      label,
      ...(spec.kind === "priority" ? { level: input.fields.priority ?? null } : {}),
      undo: { kind: "pick", change: spec.clear },
    });
  }
  return out;
}

/** Tags picked by hand, each its own pill. */
function tagPills({ fields, values }: BarPillsInput): BarPill[] {
  const out: BarPill[] = [];
  for (const tag of fields.tags) {
    const known = values.tags.find((t) => t.id === tag.id);
    const name = known?.name || tag.name;
    if (!name) continue;
    out.push({
      key: `pick:tag:${tag.id}`,
      kind: "tag",
      label: name,
      undo: {
        kind: "pick",
        change: {
          field: "tag",
          tag: { id: tag.id, name, color: known?.color ?? tag.color ?? null },
          on: false,
        },
      },
    });
  }
  return out;
}

/** Which "what else you can add" buttons still show: each hides once its part is set (AC24). */
export type TaskAdds = { due: boolean; priority: boolean; assignee: boolean; tags: boolean };

export function taskAdds(values: PillValues): TaskAdds {
  return {
    due: !values.dueDay && !values.scheduledAt && !values.recurrence,
    priority: !values.priority,
    assignee: values.assigneeId === undefined && !values.teamId,
    tags: values.tags.length === 0,
  };
}
