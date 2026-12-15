// The shared top of New for the types SN-10 adds (Email, Person, Company, Message, Channel;
// specs/search-and-new.md §4.1–4.2, AC20, AC24): the type's token, the line, where it lands,
// the tabs row, the pills row, then the type's "what else you can add" and its helper rows.
// The body owns its line (its keys differ per type); this lays the parts out the way
// project-body.tsx does, so every type reads the same.

import { CornerDownRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../../../lib/utils";
import { buttonVariants } from "../../../ui/button";
import { ChipButton } from "../../../ui/chip";
import type { NewFootHints } from "../hint-line";

/** What New hands a type's own body (Project's props, plus the open's context). */
export type NewTypeBodyProps = {
  token: ReactNode;
  tabsRow: ReactNode;
  /** The words on the line when the body opens (shared with Search). */
  draft: string;
  onDraftChange: (draft: string) => void;
  /** Close the bar (after ↵, not after ⌘↵). */
  onDone: () => void;
  /** Claim Esc before the bar closes (a highlighted row goes back to the line). */
  registerEscape: (handler: (() => boolean) | null) => void;
  /** What the foot says ↵ does now, when it changes as you type (Message: Pick, then Send). */
  onHints?: (hints: Partial<NewFootHints>) => void;
};

/** The line's look (a single-line input or a growing textarea), as Project's line. */
export const NEW_LINE_CLASS =
  "min-h-(--ctrl-h-lg) min-w-0 flex-1 bg-transparent py-2 font-display text-xl text-foreground outline-none placeholder:text-muted-foreground";

/** A recognised part of the line: a click turns it back into words (or takes it off). */
export type NewPill = {
  key: string;
  icon?: ReactNode;
  label: ReactNode;
  /** Undo the part: its words go back into the line, or a picked value is cleared. */
  undo: () => void;
};

export function NewFrame({
  slot,
  token,
  line,
  destination,
  tabsRow,
  pills,
  adds,
  note,
  children,
}: {
  /** `data-slot` of the whole body ("bar-new-person"). */
  slot: string;
  token: ReactNode;
  line: ReactNode;
  /** Where it lands ("People", "Pick who it's to"). */
  destination: ReactNode;
  tabsRow: ReactNode;
  pills: readonly NewPill[];
  /** The type's adds (dashed offers); null when it has none. */
  adds?: ReactNode;
  /** A quiet line under the adds (Channel's "Members, topic…"). */
  note?: ReactNode;
  /** Helper rows (matches, To, templates). */
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col" data-slot={slot}>
      <div className="flex min-w-0 items-start gap-2 px-3 pt-2.5 pb-1">
        {token}
        {line}
        <span
          data-slot="capture-destination"
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "pointer-events-none max-w-56 shrink-0 gap-1.5 text-muted-foreground",
          )}
        >
          <CornerDownRight aria-hidden />
          <span className="truncate">{destination}</span>
        </span>
      </div>
      {tabsRow}
      {pills.length > 0 ? (
        <div data-slot="bar-pills" className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5">
          {pills.map((p) => (
            <ChipButton key={p.key} active icon={p.icon} title="Keep it as words" onClick={p.undo}>
              {p.label}
            </ChipButton>
          ))}
        </div>
      ) : null}
      {adds ? (
        <div
          data-slot="bar-adds"
          className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5 pb-2.5"
        >
          {adds}
        </div>
      ) : (
        <div className="pb-1" />
      )}
      {note ? <div className="px-3 pb-2.5 text-sm text-muted-foreground">{note}</div> : null}
      {children}
    </div>
  );
}

export type NewRow = {
  key: string;
  icon: LucideIcon;
  label: ReactNode;
  /** A quiet second fact ("Acme, finance"). */
  meta?: ReactNode;
  /** What ↵ does on it ("Open instead"). */
  side?: ReactNode;
};

/**
 * A helper's rows under the line (frame #new-person's "Already in Contacts", #new-message's
 * "To", #new-email's templates): ↓ moves into them from the line, ↵ takes the highlighted
 * one. A listbox the line controls (`id`).
 */
export function NewRows({
  id,
  heading,
  rows,
  active,
  onActive,
  onPick,
  empty,
}: {
  id: string;
  heading: string;
  rows: readonly NewRow[];
  /** The highlighted row, or -1 (none: ↵ is the line's). */
  active: number;
  onActive: (index: number) => void;
  onPick: (index: number) => void;
  /** Said when there are no rows (null: the group hides). */
  empty?: string | null;
}) {
  if (rows.length === 0 && !empty) return null;
  return (
    <div className="flex flex-col border-t border-hairline px-1.5 py-1.5">
      <p className="px-1.5 pb-1 text-xs text-muted-foreground" id={`${id}-heading`}>
        {heading}
      </p>
      <div id={id} role="listbox" aria-labelledby={`${id}-heading`} className="flex flex-col">
        {rows.map((r, i) => {
          const Icon = r.icon;
          return (
            <div
              key={r.key}
              id={`${id}-${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              onPointerMove={() => {
                if (i !== active) onActive(i);
              }}
              onMouseDown={(e) => {
                // Keep the line's focus: the pick acts, the line stays where you type.
                e.preventDefault();
                onPick(i);
              }}
              className={cn(
                "flex h-(--row-h) cursor-default items-center gap-2 rounded-md px-1.5 text-sm text-foreground",
                "aria-selected:bg-state-active",
              )}
            >
              <Icon aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate">{r.label}</span>
              {r.meta ? (
                <span className="min-w-0 truncate text-xs text-muted-foreground">{r.meta}</span>
              ) : null}
              {r.side ? (
                <span className="ms-auto shrink-0 text-xs text-muted-foreground">{r.side}</span>
              ) : null}
            </div>
          );
        })}
        {rows.length === 0 && empty ? (
          <p className="px-1.5 py-1 text-sm text-muted-foreground">{empty}</p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * ↓ / ↑ between the line and a helper's rows: from the line (-1) ↓ goes to the first row;
 * ↑ from the first goes back to the line when `lineStop`, else stays. Null when the key
 * isn't a move.
 */
export function moveActive(
  key: string,
  active: number,
  count: number,
  lineStop = true,
): number | null {
  if (count === 0) return null;
  if (key === "ArrowDown") return Math.min(active + 1, count - 1);
  if (key === "ArrowUp") return Math.max(active - 1, lineStop ? -1 : 0);
  return null;
}
