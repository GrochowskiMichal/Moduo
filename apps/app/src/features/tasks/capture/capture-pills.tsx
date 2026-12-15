// The capture's pills (tasks-v3 call 91): Assign (people and teams) · Due ·
// Tags · Priority · ⋯ More (scheduled, reminder, estimate, repeat, waiting on,
// template). Each shows what the title's tokens or a hand pick set; a pick by
// hand wins over a token, which then falls back to words (research §2). What
// More holds joins the row once set, as a chip with ×.

import type { TaskStatusCategory } from "@contracts/vocabularies";
import {
  Bell,
  CalendarClock,
  CalendarDays,
  Check,
  CircleDot,
  Hash,
  Hourglass,
  MoreHorizontal,
  Plus,
  Repeat,
  Timer,
  User,
} from "lucide-react";
import type { ReactNode } from "react";

import { PersonAvatar, TeamMark } from "../../../components/ui/avatar";
import { Button } from "../../../components/ui/button";
import { Chip, ChipButton, ChipHint, PickerPill } from "../../../components/ui/chip";
import { DateField, DatePickerPanel, useDateDraft } from "../../../components/ui/date-field";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "../../../components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "../../../components/ui/popover";
import { formatDay, formatDayTime } from "../../../lib/time-format";
import { isoDay } from "../../spine/grammar";
import { assigneeInSentence, assigneeListName } from "../assignee-options";
import type { PriorityLevel, RecurrenceRule, Tag, Team } from "../model";
import { RECURRENCE_PRESETS, recurrenceFromPreset, recurrenceLabel } from "../parse/recurrence";
import { CATEGORY_LABELS } from "../statuses";
import { PriorityIcon } from "../ui/level-icons";
import type { TaskAdds } from "./bar-pills";
import { estimateLabel } from "./capture-menus";

export type PillPerson = {
  userId: string;
  name: string;
  /** Their own name, for the avatar's initials; empty when unset ("?", never
   *  the "ME" of a "Member" placeholder, call 43). */
  fullName: string;
  /** Their profile photo; the avatar shows initials without it (MOD-96). */
  avatarUrl: string | null;
  isMe: boolean;
  canTakeTasks: boolean;
};

/** What the pills show (tokens and hand picks merged by the body). */
export type PillValues = {
  /** Undefined: you (unset). Null: Unassigned. */
  assigneeId: string | null | undefined;
  teamId: string | null;
  dueDay: string | null;
  scheduledAt: string | null;
  recurrence: RecurrenceRule | null;
  priority: PriorityLevel | null;
  estimateMinutes: number | null;
  remindAt: string | null;
  tags: Array<{ id: string | null; name: string; color?: string | null }>;
  waitingOn: string[];
  /** The status a List group's "+" opened it with (TV-U10); null: To do. */
  status?: TaskStatusCategory | null;
  /** A Board column's own status name (TV-U11), for the chip. */
  statusName?: string | null;
};

/** A hand pick, by field. */
export type PillChange =
  | { field: "assignee"; value: string | null | undefined }
  | { field: "team"; value: string | null }
  | { field: "due"; value: string | null }
  | { field: "schedule"; value: string | null }
  | { field: "repeat"; value: RecurrenceRule | null }
  | { field: "priority"; value: PriorityLevel | null }
  | { field: "estimate"; value: number | null }
  | { field: "remind"; value: string | null }
  | { field: "status"; value: TaskStatusCategory | null }
  | { field: "tag"; tag: { id: string; name: string; color?: string | null }; on: boolean }
  | { field: "waiting"; userId: string; on: boolean };

export type OpenPill = "assign" | "due" | "tags" | "priority" | "more" | null;

type Props = {
  values: PillValues;
  people: readonly PillPerson[];
  teams: readonly Team[];
  tags: readonly Tag[];
  me: string | null;
  onChange: (change: PillChange) => void;
  open: OpenPill;
  onOpenChange: (open: OpenPill) => void;
  /** "Template…" in More, when templates exist (TV-D15). */
  onTemplate?: () => void;
  /**
   * A template was picked (TV-D15): only Assign (the task's own person) and
   * Due (the date its dates count from) apply; its tags, priority and the
   * rest come from the template.
   */
  templateMode?: boolean;
  /** With a template: Due shows only when the template counts from its due date. */
  templateDue?: boolean;
  /** In the bar's New: its copy has no middle dot. */
  bar?: boolean;
};

const PRIORITIES: Array<{ level: PriorityLevel; label: string }> = [
  { level: "high", label: "High" },
  { level: "medium", label: "Medium" },
  { level: "low", label: "Low" },
];

const ESTIMATES = [15, 30, 60, 120, 240];

const dayDate = (day: string) => new Date(`${day}T00:00:00`);

function personOf(people: readonly PillPerson[], id: string | null | undefined) {
  const p = people.find((x) => x.userId === id);
  return {
    name: p?.name ?? "Someone",
    avatar: p ? avatarName(p) : "?",
    avatarUrl: p?.avatarUrl ?? null,
  };
}

/** The name an avatar's initials come from (call 43). */
const avatarName = (p: PillPerson) => p.fullName || "?";

export function CapturePills({
  values,
  people,
  teams,
  tags,
  me,
  onChange,
  open,
  onOpenChange,
  onTemplate,
  templateMode = false,
  templateDue = false,
  bar = false,
}: Props) {
  const sep = bar ? ", " : " · ";
  const team = teams.find((t) => t.id === values.teamId) ?? null;
  const assigneeId = values.assigneeId === undefined ? me : values.assigneeId;
  const someoneElse = assigneeId && assigneeId !== me ? assigneeId : null;
  const other = personOf(people, someoneElse);
  // You: picked or named, or by default unless a team takes it (a team task
  // with nobody picked is the team's to claim, 54). Said like anyone else,
  // with your photo, as "You" (MOD-135).
  const mine =
    me !== null && (values.assigneeId === me || (values.assigneeId === undefined && !team));
  const shown = someoneElse
    ? { id: someoneElse, ...other }
    : mine && me
      ? { id: me, ...personOf(people, me), name: "You" }
      : null;
  const toggle = (pill: Exclude<OpenPill, null>) => (next: boolean) =>
    onOpenChange(next ? pill : null);

  // Assign: a person (round), a team (square), or both.
  const assignValue =
    shown || team ? (
      <span className="flex min-w-0 items-center gap-1.5">
        {shown ? <PersonAvatar name={shown.avatar} id={shown.id} src={shown.avatarUrl} /> : null}
        {team ? (
          <TeamMark name={team.name} id={team.id} letters={team.mark || null} color={team.color} />
        ) : null}
        <span className="truncate">
          {shown
            ? team
              ? `${shown.name}${sep}${team.name}`
              : shown.name
            : `${team?.name}${sep}unclaimed`}
        </span>
      </span>
    ) : values.assigneeId === null ? (
      "Unassigned"
    ) : null;

  const tagNames = values.tags.map((t) => t.name);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <PickerPill
        label="Assign"
        icon={shown || team ? undefined : User}
        value={assignValue}
        open={open === "assign"}
        onOpenChange={toggle("assign")}
        contentClassName="min-w-56"
        content={
          <AssignItems
            people={people}
            teams={teams}
            values={values}
            assigneeId={assigneeId}
            onChange={onChange}
          />
        }
      />
      {templateMode && !templateDue ? null : (
        <DuePill
          dueDay={values.dueDay}
          open={open === "due"}
          setOpen={(next) => onOpenChange(next ? "due" : null)}
          onChange={onChange}
        >
          {values.dueDay ? (
            <>
              <span className="sr-only">Due: </span>
              {formatDay(dayDate(values.dueDay))}
            </>
          ) : (
            "Due"
          )}
        </DuePill>
      )}
      {templateMode ? null : (
        <>
          <PickerPill
            label="Tags"
            icon={Hash}
            value={
              tagNames.length
                ? tagNames.slice(0, 2).join(", ") +
                  (tagNames.length > 2 ? ` +${tagNames.length - 2}` : "")
                : null
            }
            open={open === "tags"}
            onOpenChange={toggle("tags")}
            contentClassName="min-w-48"
            content={<TagItems tags={tags} values={values} onChange={onChange} />}
          />
          <PickerPill
            label="Priority"
            // The app's three bars, as rows and the details show priority:
            // the level's bars once set, all faint while unset (MOD-134).
            icon={<PriorityIcon level={values.priority} />}
            value={
              values.priority ? PRIORITIES.find((p) => p.level === values.priority)?.label : null
            }
            open={open === "priority"}
            onOpenChange={toggle("priority")}
            content={<PriorityItems priority={values.priority} onChange={onChange} />}
          />
          <MorePill
            values={values}
            people={people}
            me={me}
            onChange={onChange}
            open={open === "more"}
            onOpenChange={toggle("more")}
            onTemplate={onTemplate}
          />
          <MoreChips values={values} people={people} onChange={onChange} />
        </>
      )}
    </div>
  );
}

/** What More holds, once set, as chips in the row (each with ×). */
function MoreChips({
  values,
  people,
  onChange,
}: {
  values: PillValues;
  people: readonly PillPerson[];
  onChange: (change: PillChange) => void;
}) {
  const chips: Array<{ key: string; icon: typeof Bell; label: string; clear: () => void }> = [];
  // A status set by a List group's "+" is said out loud, and × drops it.
  if (values.status && (values.status !== "todo" || values.statusName))
    chips.push({
      key: "status",
      icon: CircleDot,
      label: values.statusName ?? CATEGORY_LABELS[values.status],
      clear: () => onChange({ field: "status", value: null }),
    });
  if (values.scheduledAt)
    chips.push({
      key: "schedule",
      icon: CalendarClock,
      label: formatDayTime(values.scheduledAt),
      clear: () => onChange({ field: "schedule", value: null }),
    });
  if (values.remindAt)
    chips.push({
      key: "remind",
      icon: Bell,
      label: `Reminder ${formatDayTime(values.remindAt)}`,
      clear: () => onChange({ field: "remind", value: null }),
    });
  if (values.estimateMinutes)
    chips.push({
      key: "estimate",
      icon: Timer,
      label: estimateLabel(values.estimateMinutes),
      clear: () => onChange({ field: "estimate", value: null }),
    });
  if (values.recurrence)
    chips.push({
      key: "repeat",
      icon: Repeat,
      label: capitalise(recurrenceLabel(values.recurrence)),
      clear: () => onChange({ field: "repeat", value: null }),
    });
  for (const id of values.waitingOn) {
    // Said as a sentence: "Waiting on you" for you, never your full name (MOD-137).
    const person = people.find((p) => p.userId === id);
    chips.push({
      key: `waiting:${id}`,
      icon: Hourglass,
      label: `Waiting on ${person ? assigneeInSentence(person) : "someone"}`,
      clear: () => onChange({ field: "waiting", userId: id, on: false }),
    });
  }
  return (
    <>
      {chips.map((c) => (
        <Chip key={c.key} active icon={c.icon} onRemove={c.clear} removeLabel={`Clear ${c.label}`}>
          {c.label}
        </Chip>
      ))}
    </>
  );
}

/** Assign's list: people, Unassigned, then teams. */
function AssignItems({
  people,
  teams,
  values,
  assigneeId,
  onChange,
}: {
  people: readonly PillPerson[];
  teams: readonly Team[];
  values: PillValues;
  assigneeId: string | null | undefined;
  onChange: (change: PillChange) => void;
}) {
  return (
    <>
      {people.map((p) => (
        <DropdownMenuItem
          key={p.userId}
          disabled={!p.canTakeTasks}
          onSelect={() => onChange({ field: "assignee", value: p.isMe ? undefined : p.userId })}
        >
          <PersonAvatar name={avatarName(p)} id={p.userId} src={p.avatarUrl} />
          <span className="truncate">{assigneeListName(p)}</span>
          {assigneeId === p.userId ? <Check className="ms-auto" aria-hidden /> : null}
        </DropdownMenuItem>
      ))}
      <DropdownMenuItem onSelect={() => onChange({ field: "assignee", value: null })}>
        <User className="text-muted-foreground" aria-hidden />
        Unassigned
        {values.assigneeId === null ? <Check className="ms-auto" aria-hidden /> : null}
      </DropdownMenuItem>
      {teams.length > 0 ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Teams</DropdownMenuLabel>
          {teams.map((t) => (
            <DropdownMenuItem
              key={t.id}
              onSelect={() =>
                onChange({ field: "team", value: values.teamId === t.id ? null : t.id })
              }
            >
              <TeamMark name={t.name} id={t.id} letters={t.mark || null} color={t.color} />
              <span className="truncate">{t.name}</span>
              {values.teamId === t.id ? <Check className="ms-auto" aria-hidden /> : null}
            </DropdownMenuItem>
          ))}
        </>
      ) : null}
    </>
  );
}

/** Tags' list, or how to make the first one. */
function TagItems({
  tags,
  values,
  onChange,
}: {
  tags: readonly Tag[];
  values: PillValues;
  onChange: (change: PillChange) => void;
}) {
  if (tags.length === 0) {
    return (
      <p className="px-2 py-1.5 text-sm text-muted-foreground">
        Type # in the title to make a tag.
      </p>
    );
  }
  return tags.map((t) => {
    const on = values.tags.some((x) => x.id === t.id);
    return (
      <DropdownMenuCheckboxItem
        key={t.id}
        checked={on}
        onSelect={(e) => e.preventDefault()}
        onCheckedChange={(checked) =>
          onChange({
            field: "tag",
            tag: { id: t.id, name: t.name, color: t.color },
            on: checked === true,
          })
        }
      >
        <span
          data-label={t.color ?? "gray"}
          className="tag-dot size-2 shrink-0 rounded-full"
          aria-hidden
        />
        <span className="truncate">{t.name}</span>
      </DropdownMenuCheckboxItem>
    );
  });
}

/** Priority's levels, then No priority. */
function PriorityItems({
  priority,
  onChange,
}: {
  priority: PriorityLevel | null | undefined;
  onChange: (change: PillChange) => void;
}) {
  return (
    <>
      {PRIORITIES.map((p) => (
        <DropdownMenuItem
          key={p.level}
          onSelect={() => onChange({ field: "priority", value: p.level })}
        >
          <span className="flex size-icon-sm items-center text-muted-foreground">
            <PriorityIcon level={p.level} />
          </span>
          {p.label}
          {priority === p.level ? <Check className="ms-auto" aria-hidden /> : null}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => onChange({ field: "priority", value: null })}>
        <span className="flex size-icon-sm items-center text-muted-foreground">
          <PriorityIcon level={null} />
        </span>
        No priority
      </DropdownMenuItem>
    </>
  );
}

/** Due, as a pill that opens the day picker. */
export function DuePill({
  dueDay,
  open,
  setOpen,
  onChange,
  offer = false,
  children,
}: {
  dueDay: string | null | undefined;
  open: boolean;
  setOpen: (open: boolean) => void;
  onChange: (change: PillChange) => void;
  offer?: boolean;
  children: ReactNode;
}) {
  const dueDraft = useDateDraft({
    value: dueDay ? dayDate(dueDay) : null,
    onChange: (d) => onChange({ field: "due", value: d ? isoDay(d) : null }),
    withTime: false,
    open,
    done: () => setOpen(false),
  });
  return (
    <Popover open={open} onOpenChange={(next) => (next ? setOpen(true) : dueDraft.close())}>
      <PopoverTrigger asChild>
        <ChipButton
          icon={offer ? Plus : CalendarDays}
          offer={offer}
          active={Boolean(dueDay)}
          className={dueDay ? undefined : "text-muted-foreground"}
        >
          {children}
        </ChipButton>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start" onEscapeKeyDown={dueDraft.cancel}>
        <DatePickerPanel draft={dueDraft} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The bar's "what else you can add" (SN-8, AC24): only the parts still unset, each a
 * dashed offer with the typing that sets it ("Due fri", "Assignee @"). Once set, a part
 * leaves this row for the pills row above it.
 */
export function TaskAddPills({
  values,
  people,
  teams,
  tags,
  me,
  onChange,
  open,
  onOpenChange,
  onTemplate,
  onSubtasks,
  adds,
}: Omit<Props, "templateMode" | "templateDue"> & {
  adds: TaskAdds;
  /** The bar keeps subtasks under More (§4.3): start the first one. */
  onSubtasks?: () => void;
}) {
  const assigneeId = values.assigneeId === undefined ? me : values.assigneeId;
  const toggle = (pill: Exclude<OpenPill, null>) => (next: boolean) =>
    onOpenChange(next ? pill : null);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {adds.due ? (
        <DuePill
          dueDay={values.dueDay}
          open={open === "due"}
          setOpen={(next) => onOpenChange(next ? "due" : null)}
          onChange={onChange}
          offer
        >
          Due
          <ChipHint>fri</ChipHint>
        </DuePill>
      ) : null}
      {adds.priority ? (
        <PickerPill
          label="Priority"
          offer
          icon={Plus}
          value={null}
          open={open === "priority"}
          onOpenChange={toggle("priority")}
          content={<PriorityItems priority={values.priority} onChange={onChange} />}
        />
      ) : null}
      {adds.assignee ? (
        <PickerPill
          label="Assignee"
          hint="@"
          offer
          icon={Plus}
          value={null}
          open={open === "assign"}
          onOpenChange={toggle("assign")}
          contentClassName="min-w-56"
          content={
            <AssignItems
              people={people}
              teams={teams}
              values={values}
              assigneeId={assigneeId}
              onChange={onChange}
            />
          }
        />
      ) : null}
      {adds.tags ? (
        <PickerPill
          label="Tags"
          hint="#"
          offer
          icon={Plus}
          value={null}
          open={open === "tags"}
          onOpenChange={toggle("tags")}
          contentClassName="min-w-48"
          content={<TagItems tags={tags} values={values} onChange={onChange} />}
        />
      ) : null}
      <MorePill
        values={values}
        people={people}
        me={me}
        onChange={onChange}
        open={open === "more"}
        onOpenChange={toggle("more")}
        onTemplate={onTemplate}
        onSubtasks={onSubtasks}
      />
    </div>
  );
}

function MorePill({
  values,
  people,
  me,
  onChange,
  open,
  onOpenChange,
  onTemplate,
  onSubtasks,
}: {
  values: PillValues;
  people: readonly PillPerson[];
  me: string | null;
  onChange: (change: PillChange) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onTemplate?: () => void;
  onSubtasks?: () => void;
}) {
  const row = "flex items-center gap-2 px-2 py-1.5";
  const label = "w-20 shrink-0 font-sans text-sm text-muted-foreground";
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <ChipButton icon={MoreHorizontal} className="text-muted-foreground" aria-label="More">
          More
        </ChipButton>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-1">
        <div className={row}>
          <span className={label}>Scheduled</span>
          <DateField
            withTime
            value={values.scheduledAt ? new Date(values.scheduledAt) : null}
            onChange={(d) => onChange({ field: "schedule", value: d ? d.toISOString() : null })}
            placeholder="Pick a time"
            aria-label="Scheduled"
          />
        </div>
        <div className={row}>
          <span className={label}>Reminder</span>
          <DateField
            withTime
            icon={<Bell aria-hidden />}
            value={values.remindAt ? new Date(values.remindAt) : null}
            onChange={(d) => onChange({ field: "remind", value: d ? d.toISOString() : null })}
            placeholder="Reminder at…"
            aria-label="Reminder"
          />
        </div>
        <div className={row}>
          <span className={label}>Estimate</span>
          <div className="flex flex-wrap gap-1">
            {ESTIMATES.map((m) => (
              <ChipButton
                key={m}
                size="xs"
                active={values.estimateMinutes === m}
                onClick={() =>
                  onChange({ field: "estimate", value: values.estimateMinutes === m ? null : m })
                }
              >
                {estimateLabel(m).slice(1)}
              </ChipButton>
            ))}
          </div>
        </div>
        <div className={row}>
          <span className={label}>Repeat</span>
          <div className="flex flex-wrap gap-1">
            {RECURRENCE_PRESETS.map((p) => {
              const on = values.recurrence
                ? recurrenceLabel(values.recurrence) ===
                  recurrenceLabel(recurrenceFromPreset(p.value))
                : false;
              return (
                <ChipButton
                  key={p.value}
                  size="xs"
                  active={on}
                  onClick={() =>
                    onChange({
                      field: "repeat",
                      value: on ? null : recurrenceFromPreset(p.value, values.scheduledAt),
                    })
                  }
                >
                  {p.label}
                </ChipButton>
              );
            })}
          </div>
        </div>
        <div className={row}>
          <span className={label}>Waiting on</span>
          <div className="flex flex-wrap gap-1">
            {people
              .filter((p) => p.userId !== me)
              .slice(0, 8)
              .map((p) => {
                const on = values.waitingOn.includes(p.userId);
                return (
                  <ChipButton
                    key={p.userId}
                    size="xs"
                    active={on}
                    icon={<PersonAvatar name={avatarName(p)} id={p.userId} src={p.avatarUrl} />}
                    onClick={() => onChange({ field: "waiting", userId: p.userId, on: !on })}
                  >
                    {p.name}
                  </ChipButton>
                );
              })}
          </div>
        </div>
        {onTemplate || onSubtasks ? (
          <div className="border-t border-hairline p-1">
            {onSubtasks ? (
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => {
                  onOpenChange(false);
                  onSubtasks();
                }}
              >
                Subtasks
              </Button>
            ) : null}
            {onTemplate ? (
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={onTemplate}
              >
                Template…
              </Button>
            ) : null}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

const capitalise = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
