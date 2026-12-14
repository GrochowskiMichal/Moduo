// What was open or selected when the capture opened (tasks-v3 call 93, TV-U14):
// offered as a quiet dashed "Link to: …" that links only once clicked
// (search-and-new call 33 b, everywhere since SN-8; Mail v4's email first, AC52).
// Taken, or made "from this" (`fromThis`, chat's "Make a task"), it's a
// "From: …" chip that × or Backspace takes off.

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
export const OFFER_NOTE = "Offered, not linked, until you click it";

/** Whether the capture starts linked to its source: only when made "from this" (33 b). */
export const sourceStartsOn = (source: CaptureSource | null | undefined): boolean =>
  Boolean(source?.fromThis);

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
  if (!on)
    return (
      <button
        type="button"
        data-capture-offer
        onClick={() => setOn(true)}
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
      onRemove={() => setOn(false)}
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
}): string | null {
  if (input.needsProject) return "A task for a team needs a project its members can see";
  if (input.unfiledFor) return `Unfiled. ${input.unfiledFor} finds it in My tasks`;
  return input.offered ? OFFER_NOTE : null;
}
