// Pieces of the Task body that both of its layouts draw (the capture dialog's and the bar's
// New, SN-8): where it lands, the template note, the file chips, and the bar's own rows.
// Split out of task-capture.tsx, which is over the size ratchet.

import {
  Bell,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  CircleDot,
  CornerDownRight,
  Hash,
  Inbox,
  Paperclip,
  Plus,
  Repeat,
  Timer,
  User,
  Users,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";

import { Button } from "../../../components/ui/button";
import { Chip, ChipButton, ChipHint } from "../../../components/ui/chip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";
import { Kbd } from "../../../components/ui/kbd";
import { cn } from "../../../lib/utils";
import { resolveEntityIcon } from "../../spine/icon-map";
import type { Bucket } from "../model";
import { PriorityIcon } from "../ui/level-icons";
import type { BarPill, BarPillKind } from "./bar-pills";

const ProjectIcon = resolveEntityIcon("bucket", "project");

function ProjectItems({
  project,
  sections,
  onPick,
}: {
  project: Bucket;
  sections: ReadonlyArray<{ id: string; name: string }>;
  onPick: (sectionId: string | null) => void;
}) {
  return (
    <>
      <DropdownMenuItem onSelect={() => onPick(null)}>
        <ProjectIcon className="text-muted-foreground" aria-hidden />
        <span className="truncate">{project.name}</span>
      </DropdownMenuItem>
      {sections.map((s) => (
        <DropdownMenuItem key={s.id} className="ps-8" onSelect={() => onPick(s.id)}>
          <span className="truncate">{s.name}</span>
        </DropdownMenuItem>
      ))}
    </>
  );
}

export type Destination = { projectId: string | null; sectionId: string | null };

/**
 * Where it lands (91): Inbox, or a project and its section. In the bar it sits at the
 * line's right, quiet ("↳ Acme website › To do"); in the dialog, after the type chip.
 */
export function DestinationMenu({
  open,
  onOpenChange,
  label,
  attention,
  muted,
  inInbox,
  teamDefault,
  inboxLabel,
  inboxDisabled,
  projects,
  sections,
  onPick,
  bar = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  /** It needs a pick (a team task with no project) or says who finds it. */
  attention: boolean;
  muted: boolean;
  /** No project: the Inbox icon shows. */
  inInbox: boolean;
  teamDefault: boolean;
  inboxLabel: string;
  inboxDisabled: boolean;
  projects: readonly Bucket[];
  sections: ReadonlyArray<{ id: string; name: string; projectId: string }>;
  onPick: (destination: Destination) => void;
  bar?: boolean;
}) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          variant={attention || bar ? "outline" : "ghost"}
          size="sm"
          aria-label={`Destination: ${label}`}
          data-slot="capture-destination"
          className={cn(
            "min-w-0 gap-1.5",
            bar && "max-w-56 shrink-0",
            muted && "text-muted-foreground",
          )}
        >
          {bar ? (
            <CornerDownRight className="text-muted-foreground" aria-hidden />
          ) : inInbox ? (
            <Inbox aria-hidden />
          ) : null}
          <span className="truncate">{label}</span>
          {teamDefault ? <span className="text-muted-foreground">(team default)</span> : null}
          {bar ? null : <ChevronDown className="text-muted-foreground" aria-hidden />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={bar ? "end" : "start"} className="max-h-80 min-w-56">
        <DropdownMenuItem
          disabled={inboxDisabled}
          onSelect={() => onPick({ projectId: null, sectionId: null })}
        >
          <Inbox className="text-muted-foreground" aria-hidden />
          {inboxLabel}
        </DropdownMenuItem>
        {projects.length > 0 ? <DropdownMenuSeparator /> : null}
        {projects.map((p) => (
          <ProjectItems
            key={p.id}
            project={p}
            sections={sections.filter((s) => s.projectId === p.id)}
            onPick={(section) => onPick({ projectId: p.id, sectionId: section })}
          />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The file chips (AT3-2): each attaches once the task exists. */
export function CaptureFiles({
  files,
  onRemove,
}: {
  files: readonly File[];
  onRemove: (index: number) => void;
}) {
  if (files.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5 py-1" data-slot="capture-files">
      {files.map((f, i) => (
        <Chip
          // eslint-disable-next-line react/no-array-index-key -- two files can share a name
          key={`${f.name}-${i}`}
          icon={Paperclip}
          onRemove={() => onRemove(i)}
          removeLabel={`Remove ${f.name}`}
        >
          {f.name}
        </Chip>
      ))}
    </div>
  );
}

const PILL_ICON: Record<Exclude<BarPillKind, "priority">, ComponentType<{ className?: string }>> = {
  person: User,
  team: Users,
  tag: Hash,
  due: CalendarDays,
  schedule: CalendarClock,
  repeat: Repeat,
  estimate: Timer,
  remind: Bell,
  status: CircleDot,
};

/**
 * The bar's pills row (AC20, 38 a): what the line and the picks set, each a pill that
 * undoes itself on a click, then what's offered (the "Link to:" offer, a chat
 * message's dates). Nothing to show: no row.
 */
export function BarPillsRow({
  pills,
  onUndo,
  children,
}: {
  pills: readonly BarPill[];
  onUndo: (pill: BarPill) => void;
  /** Offers and chips after the pills (the source, a template). */
  children?: ReactNode;
}) {
  const extra = Array.isArray(children) ? children.some(Boolean) : Boolean(children);
  if (pills.length === 0 && !extra) return null;
  return (
    <div data-slot="bar-pills" className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5">
      {pills.map((pill) => (
        <ChipButton
          key={pill.key}
          shape="full"
          active
          icon={
            pill.kind === "priority" ? (
              <PriorityIcon level={pill.level ?? null} />
            ) : (
              PILL_ICON[pill.kind]
            )
          }
          title={
            pill.undo.kind === "pick" ? "Click to clear it" : "Click to keep these words as text"
          }
          aria-label={`${pill.label}. Click to undo.`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onUndo(pill)}
        >
          {pill.label}
        </ChipButton>
      ))}
      {children}
    </div>
  );
}

/** A chat message's dates, offered and not applied (47 a): one click reads them. */
export function DateSuggestion({ words, onTake }: { words: string; onTake: () => void }) {
  return (
    <ChipButton
      offer
      shape="full"
      icon={CalendarDays}
      data-slot="capture-date-offer"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onTake}
    >
      Use “{words}” as the date
    </ChipButton>
  );
}

/** "+ Description ⇧↵": the description line, offered until it shows (AC24). */
export function DescriptionAdd({ onAdd }: { onAdd: () => void }) {
  return (
    <ChipButton offer icon={Plus} onMouseDown={(e) => e.preventDefault()} onClick={onAdd}>
      Description
      <ChipHint>⇧↵</ChipHint>
    </ChipButton>
  );
}

/**
 * The Inbox task's "Make it an event ⌘4" (AC25): a row under the adds, offered when the
 * words hold a time and a person. It only switches when taken; ↓ from the line reaches it.
 */
export function MakeEventRow({
  shortcut,
  onTake,
  rowRef,
  onBack,
}: {
  shortcut: string;
  onTake: () => void;
  rowRef?: (el: HTMLButtonElement | null) => void;
  /** ↑ goes back to the line. */
  onBack: () => void;
}) {
  return (
    <div className="px-1.5 pt-1">
      <button
        ref={rowRef}
        type="button"
        data-slot="bar-make-event"
        onClick={onTake}
        onKeyDown={(e) => {
          // cmdk would take Enter on a focused button inside it: run it here.
          if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
            e.preventDefault();
            e.stopPropagation();
            onTake();
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            e.stopPropagation();
            onBack();
          }
        }}
        className={cn(
          "flex h-(--row-h) w-full items-center gap-2 rounded-md px-2 text-left text-sm outline-none",
          "hover:bg-state-hover focus-visible:bg-state-active",
        )}
      >
        <CalendarDays aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
        <span>Make it an event</span>
        <span className="truncate text-muted-foreground">it has a time and a person</span>
        <Kbd className="ms-auto">{shortcut}</Kbd>
      </button>
    </div>
  );
}
