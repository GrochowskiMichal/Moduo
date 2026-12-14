// One icon button of the top bar's right group (New, Search, Report a bug),
// drawn like its neighbours, the bell and your avatar: the 32 px rung with a
// 14 px icon. Five of them fit the 1024 px minimum with 5 px spare (dock and
// island round 3, frame 4), so no extra padding or gap here.

import type { ComponentType, MouseEvent } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

export function TopBarButton({
  icon: Icon,
  label,
  hint,
  onClick,
  on,
}: {
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /** Its name, and the tooltip's words. */
  label: string;
  /** Its key ("⌘N"), after the name in the tooltip and the accessible name. */
  hint?: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  /** Pressed: what it opens is open (Mail's search). */
  on?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={hint ? `${label} (${hint})` : label}
          onClick={onClick}
          aria-pressed={on || undefined}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-transparent text-muted-foreground transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-state-active aria-pressed:text-foreground"
        >
          <Icon aria-hidden className="size-icon-sm" />
        </button>
      </TooltipTrigger>
      <TooltipContent>
        <span>{label}</span>
        {hint ? (
          <kbd data-key-hint="" className="ml-2 font-mono text-xs text-muted-foreground">
            {hint}
          </kbd>
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
}
