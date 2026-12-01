/**
 * A D.I.'s proposed new or moved event on its person's calendar (ANW-10,
 * AC15): a dashed block at the times it would have, until the proposal is
 * decided. Clicking it opens its approval message in the D.I. channel; it
 * never accepts drag, and a press on it never reaches the grid's gestures.
 * Hovering or focusing it previews what is proposed and why: decision 14
 * keeps those out of the D.I. channel's message, and this calendar is only
 * its person's. All-day proposals aren't drawn here (the timed grid only).
 */

import { createContext, useContext } from "react";

import { HoverCard, HoverCardContent, HoverCardTrigger } from "../../../components/ui/hover-card";
import type { CalendarProposal } from "../../../lib/runtime.types.anw";
import { ProposalChanges } from "../../anw/approval-message";
import { openProposalMessage } from "../../anw/item-waiting-line";
import { type DayGeometry, GRID_LAYER, wallMinuteOf } from "../grid-layout";
import { gridY } from "./grid-units";
import { formatTimeOfDay } from "./time-format";

const NONE: readonly CalendarProposal[] = [];

/** The page's pending calendar proposals (`useCalendarProposals`); none by default. */
export const CalendarProposalsContext = createContext<readonly CalendarProposal[]>(NONE);

/** Keeps a press on the block from the grid's draw and drag gestures. */
function stopGridGestures(el: HTMLButtonElement | null) {
  if (!el) return;
  const stop = (e: Event) => e.stopPropagation();
  el.addEventListener("pointerdown", stop);
  return () => el.removeEventListener("pointerdown", stop);
}

export function ProposalBlocks({ geom }: { geom: DayGeometry }) {
  const list = useContext(CalendarProposalsContext);
  const today = list.filter(
    (p) => !p.allDay && p.endMs > geom.dayStartMs && p.startMs < geom.dayEndMs,
  );
  if (today.length === 0) return null;
  return (
    <>
      {today.map((p) => {
        const top = wallMinuteOf(p.startMs, geom);
        const bottom = wallMinuteOf(p.endMs, geom);
        const title = p.title || "New event";
        const when = `${formatTimeOfDay(p.startMs)} – ${formatTimeOfDay(p.endMs)}`;
        const what = p.kind === "create" ? "proposes" : "proposes moving";
        const changes = p.changes ?? [];
        const block = (
          <button
            key={p.id}
            type="button"
            ref={stopGridGestures}
            data-slot="proposal-block"
            data-kind={p.kind}
            draggable={false}
            aria-label={`${title}, ${when}: ${p.diName} ${what} this. Open the proposal`}
            onDragStart={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              openProposalMessage(p);
            }}
            className="absolute right-0.5 left-1/3 flex min-w-0 flex-col items-start overflow-hidden rounded-md border border-dashed border-pencil bg-background px-1.5 py-0.5 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={{
              top: gridY(top),
              height: `max(${gridY(Math.max(bottom - top, 15))}, 1.125rem)`,
              // Over the cards, under the now line; the cards keep their left third.
              zIndex: GRID_LAYER.overflow,
            }}
          >
            <span className="block w-full truncate text-2xs text-foreground">
              {title}
              <span className="text-muted-foreground">
                {" · "}
                {when}
              </span>
            </span>
            <span className="block w-full truncate text-2xs text-muted-foreground">
              {p.diName} {what}
            </span>
          </button>
        );
        if (changes.length === 0 && !p.reason) return block;
        return (
          <HoverCard key={p.id}>
            <HoverCardTrigger asChild>{block}</HoverCardTrigger>
            <HoverCardContent className="flex flex-col gap-1.5">
              <p className="text-sm font-medium text-foreground">
                {p.diName} {what}
              </p>
              {p.reason ? (
                <p className="text-sm break-words text-muted-foreground">
                  <span className="text-subtle-foreground">Why: </span>
                  {p.reason}
                </p>
              ) : null}
              <ProposalChanges
                className="text-xs"
                changes={changes.map((c) => ({ ...c, hasBefore: p.kind === "move" }))}
              />
            </HoverCardContent>
          </HoverCard>
        );
      })}
    </>
  );
}
