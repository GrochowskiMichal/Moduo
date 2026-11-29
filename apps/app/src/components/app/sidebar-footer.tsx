// A module sidebar's quiet footer (MOD-140): a few destinations side by side
// at its bottom, under the scrolling rows (Tasks: Archived · Recently
// deleted; other modules repeat it). Each item is its icon and label while the
// sidebar is wide enough, and the icon alone, named and with its tooltip, when
// it isn't. The root is an `@container`, so the swap follows the sidebar's own
// width as it's dragged, never the window's.
//
// The item you're on is a destination, not a selection (R5): the neutral
// `bg-state-active` and `aria-current="page"`, like a NavRow.

import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

export type SidebarFooterItem = {
  icon: LucideIcon;
  /** Shown beside the icon when there's room; always its name and tooltip. */
  label: string;
  onSelect: () => void;
  /** The destination you're on. */
  active?: boolean;
  /** Always the icon alone (named, with its tooltip): a secondary item that
   * must not push the main ones' words into truncation. */
  iconOnly?: boolean;
  /** Sits at the far end, apart from the rest (Mail's Recently seen). */
  push?: boolean;
};

export function SidebarFooter({
  items,
  label,
  className,
  crowded = false,
}: {
  items: readonly SidebarFooterItem[];
  /** More items share the row (Mail's four): the words step aside under 16rem, not 14rem. */
  crowded?: boolean;
  /** What the group is called for a screen reader ("Archive and trash"). */
  label: string;
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    // Its own navigation landmark: the items are destinations, like the rows.
    <nav
      aria-label={label}
      data-slot="sidebar-footer"
      className={cn("@container shrink-0", className)}
    >
      <ul className="flex min-w-0 items-center gap-1">
        {items.map((item) => (
          <li key={item.label} className={cn("flex min-w-0", item.push && "ml-auto")}>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={item.label}
                  aria-current={item.active ? "page" : undefined}
                  onClick={item.onSelect}
                  className={cn(
                    // hit-min: 24 px to point at even on the dense rung (22 px, R13).
                    "hit-min flex h-(--ctrl-h-sm) min-w-(--ctrl-h-sm) max-w-full items-center justify-center gap-1.5 rounded-md px-1.5",
                    "font-display text-sm text-muted-foreground outline-none",
                    "transition-colors duration-(--motion-fade) ease-(--ease-out)",
                    "hover:bg-state-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
                    "aria-[current=page]:bg-state-active aria-[current=page]:text-foreground",
                  )}
                >
                  <item.icon className="size-icon-sm shrink-0" aria-hidden />
                  {/* Under 14rem (224 px, what Tasks' "Archived" and
                      "Recently deleted" take at the roomiest density) the
                      words step aside for the icon alone. */}
                  <span
                    data-slot="sidebar-footer-label"
                    className={cn(
                      "truncate",
                      crowded ? "@max-[16rem]:sr-only" : "@max-[14rem]:sr-only",
                      item.iconOnly && "sr-only",
                    )}
                  >
                    {item.label}
                  </span>
                </button>
              </TooltipTrigger>
              <TooltipContent>{item.label}</TooltipContent>
            </Tooltip>
          </li>
        ))}
      </ul>
    </nav>
  );
}
