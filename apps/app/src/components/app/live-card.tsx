// The Live card's frame and rows (LC-1; round 5, frame 2): the one floating
// surface with menu rows, its head the thing's name and one quiet meta line.
// The Offline card lives here too, in the main bundle: it must open offline,
// when a chunk that never loaded can't (the other cards load lazily, live-cards.tsx).

import { type LucideIcon, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

import { type LiveCardHead, offlineCard, type OfflineInput } from "../../features/live/live-words";
import { cn } from "../../lib/utils";

// ── The card ──────────────────────────────────────────────────────────────────

/** A card's head: the thing's name, one quiet meta line, then its rows. */
export function LiveCard({
  head,
  progress,
  children,
}: {
  head: LiveCardHead;
  /** The thin line under the meta (Focus's pomodoro block; live-cards.tsx). */
  progress?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col">
      <div className="px-2 pt-2 pb-1.5">
        <div className="truncate text-sm font-medium text-foreground">{head.title}</div>
        <div className="mt-0.5 text-xs text-muted-foreground tabular-nums">{head.meta}</div>
      </div>
      {progress}
      {children}
    </div>
  );
}

/** One menu row inside a card (the floating surface's row recipe). */
export function LiveCardRow({
  icon: Glyph,
  onSelect,
  disabled,
  children,
}: {
  icon: LucideIcon;
  onSelect: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      className={cn(
        "flex w-full min-w-0 items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-popover-foreground",
        "transition-colors duration-(--motion-fade) ease-(--ease-out) outline-none hover:bg-state-active focus-visible:bg-state-active",
        "disabled:pointer-events-none disabled:opacity-50",
      )}
    >
      <Glyph aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
      <span className="min-w-0 truncate">{children}</span>
    </button>
  );
}

export function OfflineLiveCard({
  input,
  onTryNow,
}: {
  input: OfflineInput;
  onTryNow: () => void;
}) {
  return (
    <LiveCard head={offlineCard(input)}>
      <LiveCardRow icon={RefreshCw} onSelect={onTryNow}>
        Try now
      </LiveCardRow>
    </LiveCard>
  );
}
