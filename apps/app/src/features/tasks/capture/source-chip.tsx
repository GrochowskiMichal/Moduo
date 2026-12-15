// What was open or selected when the capture opened (tasks-v3 call 93, TV-U14).
// In the bar's New it's offered as a quiet dashed "Link to: …" that links only once
// clicked (search-and-new call 33 b), unless made "from this" (`fromThis`, chat's
// "Make a task"). The old dialog keeps it linked by default, except a source marked
// `offer` (Mail v4's email, AC52). Taken, it's a "From: …" chip that × or Backspace
// takes off.

import {
  CalendarDays,
  CircleCheck,
  FileText,
  Link2,
  Mail,
  MessageSquare,
  User,
} from "lucide-react";
import type { RefObject } from "react";

import { Chip } from "../../../components/ui/chip";
import type { CaptureSource, CaptureSourceKind } from "../../../lib/capture-source";

const SOURCE_ICON: Record<CaptureSourceKind, typeof Mail> = {
  email: Mail,
  note: FileText,
  event: CalendarDays,
  contact: User,
  message: MessageSquare,
  task: CircleCheck,
};

/** The footer's line while an offered source isn't taken. */
export const OFFER_NOTE = "The email is offered, not linked, until you click it";

/**
 * Whether the capture starts linked to its source. In the bar only when made "from
 * this" (33 b); in the old dialog unless it's an offer.
 */
export const sourceStartsOn = (source: CaptureSource | null | undefined, bar = false): boolean =>
  bar ? Boolean(source?.fromThis) : !source?.offer;

export function CaptureSourceChip({
  source,
  on,
  setOn,
  titleApi,
  offerAlways = false,
}: {
  source: CaptureSource | null | undefined;
  on: boolean;
  setOn: (on: boolean) => void;
  titleApi: RefObject<{ focus(): void } | null>;
  /** The bar's New: whatever isn't linked stays offered (33 b). */
  offerAlways?: boolean;
}) {
  if (!source) return null;
  // The chip swaps for the offer (and back) under the pointer: in the bar the line keeps focus.
  const toggle = (next: boolean) => {
    setOn(next);
    if (offerAlways) titleApi.current?.focus();
  };
  // Taken off in the old dialog, a source that wasn't an offer is simply gone.
  if (!on && !source.offer && !offerAlways) return null;
  if (!on)
    return (
      <button
        type="button"
        data-capture-offer
        onClick={() => toggle(true)}
        className="inline-flex h-(--ctrl-h-xs) max-w-64 min-w-0 items-center gap-1.5 rounded-md border border-dashed border-muted-foreground px-2 text-xs text-muted-foreground hover:border-solid hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <Link2 aria-hidden className="size-icon-xs shrink-0" />
        <span className="truncate">Link to: {source.label}</span>
      </button>
    );
  const Icon = SOURCE_ICON[source.kind];
  return (
    <Chip
      size="sm"
      icon={Icon}
      tabIndex={0}
      title="Becomes a link when you create"
      aria-label={`From: ${source.label}. Backspace removes it.`}
      onRemove={() => toggle(false)}
      removeLabel="Don't link it"
      onKeyDown={(e) => {
        if (e.key === "Backspace" || e.key === "Delete") {
          e.preventDefault();
          setOn(false);
          titleApi.current?.focus();
        }
      }}
      className="max-w-64 focus-visible:ring-2 focus-visible:ring-ring"
    >
      From: {source.label}
    </Chip>
  );
}

/** The footer's hint: a team task needs a project, an unfiled one says who finds it,
 *  an offered email says it isn't linked yet. */
export function captureFooterHint(input: {
  needsProject: boolean;
  unfiledFor: string | null;
  offered: boolean;
  /** The bar's line: no middle dot (it reads as one sentence there). */
  bar?: boolean;
}): string | null {
  if (input.needsProject) return "A task for a team needs a project its members can see";
  if (input.unfiledFor) {
    return `Unfiled${input.bar ? "." : " ·"} ${input.unfiledFor} finds it in My tasks`;
  }
  return input.offered ? OFFER_NOTE : null;
}
