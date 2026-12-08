// The chip popover (single click, DESIGN_BRIEF §7b) — quick glance + the two
// escalations: Open (right-panel Detail) and Delete (native only; repeats get
// series language via the page's confirm dialog). External events show their
// source attribution instead of edit affordances; read-only fields are
// visibly static, never disabled-looking form controls.

import { ExternalLink, Trash2, Video } from "lucide-react";

import { Button } from "../../../components/ui/button";
import type { ModuoRuntime } from "../../../lib/runtime.types";
import { ItemWaitingLine } from "../../anw/item-waiting-line";
import { LeaseLine } from "../../anw/lease-line";
import { useProposalWatch } from "../../anw/use-proposal-watch";
import type { CalendarEventModel } from "../events";
import { meetingLinkOf } from "../meeting-link";
import { ChipPopover } from "./chip-popover";
import { rruleSummary } from "./repeat-picker";
import { formatDayLabel, formatTimeOfDay } from "./time-format";

type Props = {
  event: CalendarEventModel;
  /** The clicked occurrence's real span (recurring chips differ per day). */
  occStartMs: number;
  occEndMs: number;
  anchorRect: DOMRect;
  canEdit: boolean;
  /** The event can change here (native, or a Google event you connected, CALR-8). Omitted = native only. */
  writable?: boolean;
  /** "Personal — Google" attribution for mirrored events. */
  sourceLabel: string | null;
  /** Reads the event's lease line (ANW-6) and proposal line (ANW-10); none without it. */
  runtime?: ModuoRuntime | null;
  /** The reader, for the proposal line's live signal; it reads once without one. */
  userId?: string | null;
  onOpenDetail: () => void;
  onDelete: () => void;
  onClose: () => void;
};

export function EventPopover({
  event,
  occStartMs,
  occEndMs,
  anchorRect,
  canEdit,
  writable,
  sourceLabel,
  runtime = null,
  userId = null,
  onOpenDetail,
  onDelete,
  onClose,
}: Props) {
  const external = event.sourceAccountId !== null;
  const canWrite = writable ?? !external;
  const meeting = meetingLinkOf(event);
  const proposalWatch = useProposalWatch(runtime, userId, event.workspaceId, "event", event.id);
  const timeLabel = event.allDay
    ? `${formatDayLabel(occStartMs)} · All day`
    : `${formatDayLabel(occStartMs)} · ${formatTimeOfDay(occStartMs)} – ${formatTimeOfDay(occEndMs)}`;

  return (
    <ChipPopover anchorRect={anchorRect} onClose={onClose}>
      <span className="font-display text-sm font-medium text-foreground">{event.title}</span>
      <span className="text-xs text-muted-foreground">{timeLabel}</span>
      {event.rrule ? (
        <span className="text-xs text-muted-foreground">{rruleSummary(event.rrule)}</span>
      ) : null}
      <span className="text-xs text-muted-foreground">
        {external ? (sourceLabel ?? "External calendar") : "Moduo"}
        {external && !canWrite ? " · read-only" : ""}
      </span>
      {event.workspaceId ? (
        <LeaseLine
          runtime={runtime}
          workspaceId={event.workspaceId}
          entityType="event"
          entityId={event.id}
        />
      ) : null}
      {/* ANW-10: a pending proposal on this event opens its approval message. */}
      {event.workspaceId ? (
        <ItemWaitingLine
          workspaceId={event.workspaceId}
          entityType="event"
          entityId={event.id}
          runtime={runtime}
          watch={proposalWatch}
          className="text-xs"
        />
      ) : null}
      <div className="mt-1 flex items-center gap-1.5">
        {meeting ? (
          <Button asChild size="sm" className="gap-1.5">
            <a href={meeting.url} target="_blank" rel="noreferrer">
              <Video aria-hidden />
              {meeting.label}
            </a>
          </Button>
        ) : null}
        <Button size="sm" variant="outline" className="gap-1.5" onClick={onOpenDetail}>
          <ExternalLink aria-hidden />
          Open
        </Button>
        {canWrite && canEdit ? (
          <Button
            size="sm"
            variant="ghost"
            className="gap-1.5 text-danger-text hover:bg-destructive/10"
            onClick={onDelete}
          >
            <Trash2 aria-hidden />
            Delete
          </Button>
        ) : null}
      </div>
    </ChipPopover>
  );
}
