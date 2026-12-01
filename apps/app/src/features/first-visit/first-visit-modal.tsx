// The first-visit modal (AO-10, call 31a, frame M1 in
// .design/auth-onboarding/prototypes/round-4.html). The app's Dialog drawn as
// the card system's media card (AO-1): the clip sits --inset-media (6 px)
// inside with corners following the card's (AuthCardMedia), and the words keep
// the card's 24 px edge (AuthCardMediaBody). Under them: dots, Skip and Next.
// Skip, Esc or Done closes it for good; the caller stamps it (use-first-visit).

import { useRef } from "react";

import { AuthCardMedia, AuthCardMediaBody } from "../../components/auth/auth-card";
import { Button } from "../../components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../components/ui/dialog";
import { useReturnFocus } from "../../hooks/use-return-focus";
import { cn } from "../../lib/utils";
import type { FirstVisitEntry } from "./registry";

function Dots({ index, ids }: { index: number; ids: readonly string[] }) {
  return (
    <div className="flex items-center gap-1.5" data-slot="first-visit-dots">
      {ids.map((id, n) => (
        <span
          key={id}
          aria-hidden
          className={cn(
            "size-1.5 rounded-full transition-colors duration-(--motion-fade) ease-(--ease-out)",
            n === index ? "bg-foreground" : "bg-hairline",
          )}
        />
      ))}
      <span className="sr-only">
        {index + 1} of {ids.length}
      </span>
    </div>
  );
}

export function FirstVisitModal({
  entry,
  open,
  index,
  onIndexChange,
  onClose,
  onCloseAutoFocus,
}: {
  entry: FirstVisitEntry;
  open: boolean;
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  /** Where focus goes once it closes; by default, back to what opened it. */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const returnFocus = useReturnFocus(open);
  const nextRef = useRef<HTMLButtonElement>(null);
  const count = entry.highlights.length;
  const at = Math.min(Math.max(index, 0), count - 1);
  const highlight = entry.highlights[at];
  const last = at === count - 1;
  if (!highlight) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        data-slot="first-visit"
        data-module={entry.module}
        showCloseButton={false}
        className="w-(--auth-card-w-lg) max-w-full gap-0 p-(--inset-media)"
        // Next is the way on; Skip sits beside it.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          nextRef.current?.focus();
        }}
        onCloseAutoFocus={onCloseAutoFocus ?? returnFocus}
      >
        <AuthCardMedia key={highlight.id} className="h-(--first-visit-media-h)">
          {highlight.media}
        </AuthCardMedia>
        <AuthCardMediaBody>
          {/* Next swaps the words while focus stays on it: read them out. */}
          <div className="flex flex-col gap-1.5" aria-live="polite">
            <DialogTitle className="font-display text-xl leading-tight">
              {highlight.title}
            </DialogTitle>
            <DialogDescription asChild>
              <div className="text-base text-muted-foreground">{highlight.body}</div>
            </DialogDescription>
          </div>
          <div className="flex items-center justify-between gap-2">
            {count > 1 ? <Dots index={at} ids={entry.highlights.map((h) => h.id)} /> : <span />}
            <div className="flex items-center gap-2">
              {last ? null : (
                <Button variant="outline" onClick={onClose}>
                  Skip
                </Button>
              )}
              <Button
                ref={nextRef}
                onClick={() => {
                  if (last) onClose();
                  else {
                    onIndexChange(at + 1);
                    nextRef.current?.focus();
                  }
                }}
              >
                {last ? "Done" : "Next"}
              </Button>
            </div>
          </div>
        </AuthCardMediaBody>
      </DialogContent>
    </Dialog>
  );
}
