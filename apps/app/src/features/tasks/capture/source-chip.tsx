// The capture's "From: …" chip for what was open when it opened (tasks-v3 call 93,
// TV-U14): linked by default, × or Backspace takes it off. A source marked `offer`
// (Mail v4's email, 2a:bar-capture, AC52) starts as a quiet "Link to: …" offer instead
// and links only once clicked; the footer says so.

import { CalendarDays, FileText, Link2, Mail, MessageSquare, User } from "lucide-react";
import type { RefObject } from "react";

import { Chip } from "../../../components/ui/chip";
import type { CaptureSource, CaptureSourceKind } from "../../../lib/capture-source";

const SOURCE_ICON: Record<CaptureSourceKind, typeof Mail> = {
  email: Mail,
  note: FileText,
  event: CalendarDays,
  contact: User,
  message: MessageSquare,
};

/** The footer's line while an offered source isn't taken. */
export const OFFER_NOTE = "The email is offered, not linked, until you click it";

/** Whether the capture starts linked to its source (an offer starts off). */
export const sourceStartsOn = (source: CaptureSource | null | undefined): boolean => !source?.offer;

export function CaptureSourceChip({
  source,
  on,
  setOn,
  titleApi,
}: {
  source: CaptureSource | null | undefined;
  on: boolean;
  setOn: (on: boolean) => void;
  titleApi: RefObject<{ focus(): void } | null>;
}) {
  if (!source) return null;
  if (!on && source.offer)
    return (
      <button
        type="button"
        data-capture-offer
        onClick={() => setOn(true)}
        className="inline-flex h-(--ctrl-h-xs) max-w-64 min-w-0 items-center gap-1.5 rounded-md border border-dashed border-muted-foreground px-2 text-xs text-muted-foreground hover:border-solid hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <Link2 aria-hidden className="size-icon-xs shrink-0" />
        <span className="truncate">Link to: {source.label}</span>
      </button>
    );
  if (!on) return null;
  const Icon = SOURCE_ICON[source.kind];
  return (
    <Chip
      size="sm"
      icon={Icon}
      tabIndex={0}
      title="Becomes a link when you create"
      aria-label={`From: ${source.label}. Backspace removes it.`}
      onRemove={() => setOn(false)}
      removeLabel="Don't link it"
      onKeyDown={(e) => {
        if (e.key === "Backspace" || e.key === "Delete") {
          e.preventDefault();
          setOn(false);
          titleApi.current?.focus();
        }
      }}
      className="max-w-64 focus-visible:ring-2 focus-visible:ring-ring/50"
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
}): string | null {
  if (input.needsProject) return "A task for a team needs a project its members can see";
  if (input.unfiledFor) return `Unfiled · ${input.unfiledFor} finds it in My tasks`;
  return input.offered ? OFFER_NOTE : null;
}
