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
function wordsLabel(values: PillValues): { kind: BarPillKind; label: string } {
  if (values.scheduledAt) return { kind: "schedule", label: formatDayTime(values.scheduledAt) };
  if (values.dueDay) return { kind: "due", label: dayLabel(values.dueDay) };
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
};

/** The pills, in the order they were typed, then the hand picks. */
export function barPills(input: BarPillsInput): BarPill[] {
  const { segments, highlights, fields, values } = input;
  const out: BarPill[] = [];
  const tokenKinds = new Set<CaptureTokenKind>();
  segments.forEach((segment, index) => {
    if (!("token" in segment) || segment.token.kind === "thing") return;
    tokenKinds.add(segment.token.kind);
    out.push(tokenPill(segment.token, index));
  });
  if (highlights.length > 0) {
    const firstIndex = Math.min(...highlights.map((h) => h.index));
    const at = out.findIndex((p) => p.undo.kind === "token" && p.undo.index > firstIndex);
    const pill: BarPill = {
      key: "words",
      ...wordsLabel(values),
      undo: { kind: "words", spans: highlights.map((h) => ({ ...h })) },
    };
    if (at === -1) out.push(pill);
    else out.splice(at, 0, pill);
  }
  // Hand picks the title doesn't already say.
  const pick = (key: string, kind: BarPillKind, label: string, change: PillChange) =>
    out.push({ key: `pick:${key}`, kind, label, undo: { kind: "pick", change } });
  if (fields.dueDay && !tokenKinds.has("due")) {
    pick("due", "due", dayLabel(fields.dueDay), { field: "due", value: null });
  }
  if (fields.scheduledAt && !tokenKinds.has("schedule")) {
    pick("schedule", "schedule", formatDayTime(fields.scheduledAt), {
      field: "schedule",
      value: null,
    });
  }
  if (fields.recurrence && !tokenKinds.has("repeat")) {
    pick("repeat", "repeat", cap(recurrenceLabel(fields.recurrence)), {
      field: "repeat",
      value: null,
    });
  }
  if (fields.assigneeId !== undefined && !tokenKinds.has("person")) {
    pick(
      "assignee",
      "person",
      fields.assigneeId === null ? "Unassigned" : input.personName(fields.assigneeId),
      { field: "assignee", value: undefined },
    );
  }
  if (fields.teamId && !tokenKinds.has("team")) {
    pick("team", "team", input.teamName(fields.teamId), { field: "team", value: null });
  }
  if (fields.priority && !tokenKinds.has("priority")) {
    out.push({
      key: "pick:priority",
      kind: "priority",
      label: PRIORITY_LABEL[fields.priority],
      level: fields.priority,
      undo: { kind: "pick", change: { field: "priority", value: null } },
    });
  }
  if (fields.estimateMinutes && !tokenKinds.has("estimate")) {
    pick("estimate", "estimate", estimateLabel(fields.estimateMinutes), {
      field: "estimate",
      value: null,
    });
  }
  if (fields.remindAt && !tokenKinds.has("remind")) {
    pick("remind", "remind", `Remind ${formatDayTime(fields.remindAt)}`, {
      field: "remind",
      value: null,
    });
  }
  if (fields.status && values.status) {
    pick("status", "status", values.statusName ?? CATEGORY_LABELS[fields.status], {
      field: "status",
      value: null,
    });
  }
  for (const tag of fields.tags) {
    const known = values.tags.find((t) => t.id === tag.id);
    const name = known?.name || tag.name;
    if (!name) continue;
    pick(`tag:${tag.id}`, "tag", name, {
      field: "tag",
      tag: { id: tag.id, name, color: known?.color ?? tag.color ?? null },
      on: false,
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
