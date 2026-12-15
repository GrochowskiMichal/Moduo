import { Plus, Trash2 } from "lucide-react";

import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";

import type { DashboardPagerPage } from "../edit-mode-events";

export interface PageDotsProps {
  count: number;
  activeIndex: number;
  onSelect: (index: number) => void;
  /** Edit mode reveals add / remove-page affordances (AC5). */
  editing?: boolean;
  onAddPage?: () => void;
  onRemovePage?: () => void;
  /** HW-6: each page's name (shown on hovering its dot) and whether it has a "when" (a ring). */
  pages?: DashboardPagerPage[];
  /** HW-6: the line by the dots for a moment (a switch, an arrival, a gone scope). */
  flash?: string | null;
  /** HW-6: the page's name by the dots in edit mode opens the Page box (H86 a). */
  onEditPage?: () => void;
  /** HW-6: the Page box is open. */
  pageBoxOpen?: boolean;
}

/**
 * The page indicator (AC5) — one dot per page, in the bottom bar's left slot.
 * Dots are buttons (keyboard-reachable with a focus ring, AC12); the active one
 * widens. Hidden entirely for a single page in normal mode (no chrome to show);
 * in edit mode it always renders so pages can be added/removed.
 *
 * HW-6 (studio group 5, frames `dot-hover`, `switched`, `arrive`, `edit`):
 * - names on demand (H7 b): hovering or focusing a dot shows its page's name
 *   above it, and the name shows by the dots for a moment after a switch;
 * - a page with a "when" has a ring for a dot (H87 a), filled while it's on;
 * - in edit mode the page's name sits by the dots and opens the Page box.
 * Nothing moves or fades (H62 b): the name and the lines appear and go at once.
 */
export function PageDots({
  count,
  activeIndex,
  onSelect,
  editing = false,
  onAddPage,
  onRemovePage,
  pages,
  flash = null,
  onEditPage,
  pageBoxOpen = false,
}: PageDotsProps) {
  // One page with nothing to say: no chrome (a gone scope's line still shows once).
  if (count <= 1 && !editing && !flash) return null;
  const activeLabel = pages?.[activeIndex]?.label ?? `Page ${activeIndex + 1}`;

  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {count > 1 || editing ? (
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Dashboard pages">
          {Array.from({ length: count }, (_, i) => (
            <PageDot
              key={i}
              index={i}
              count={count}
              active={i === activeIndex}
              page={pages?.[i]}
              onSelect={onSelect}
            />
          ))}
        </div>
      ) : null}

      {editing ? (
        <EditControls
          label={activeLabel}
          count={count}
          onEditPage={onEditPage}
          onAddPage={onAddPage}
          onRemovePage={onRemovePage}
          pageBoxOpen={pageBoxOpen}
        />
      ) : flash ? (
        <span role="status" className="truncate text-xs whitespace-nowrap text-muted-foreground">
          {flash}
        </span>
      ) : null}
    </div>
  );
}

/** One dot: wide while on, a ring for a page with a "when", its name above on hover or focus. */
function PageDot({
  index,
  count,
  active,
  page,
  onSelect,
}: {
  index: number;
  count: number;
  active: boolean;
  page: DashboardPagerPage | undefined;
  onSelect: (index: number) => void;
}) {
  const label = page?.label ?? `Page ${index + 1}`;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      aria-label={
        page ? `${label}, page ${index + 1} of ${count}` : `Go to page ${index + 1} of ${count}`
      }
      onClick={() => onSelect(index)}
      className={cn(
        "group relative h-1.5 rounded-full",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "w-4 bg-foreground"
          : page?.when
            ? "w-1.5 ring-1 ring-muted-foreground ring-inset hover:bg-muted-foreground"
            : "w-1.5 bg-muted-foreground/40 hover:bg-muted-foreground",
      )}
    >
      {page ? (
        // The name, above the dot, on hover or keyboard focus (H7 b).
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-4 left-1/2 hidden -translate-x-1/2 rounded-md border border-hairline bg-popover px-2 py-0.5 text-xs whitespace-nowrap text-popover-foreground shadow-md group-hover:block group-focus-visible:block"
        >
          {label}
        </span>
      ) : null}
    </button>
  );
}

/** Edit mode: the page's name (opens the Page box), add a page, remove this one. */
function EditControls({
  label,
  count,
  onEditPage,
  onAddPage,
  onRemovePage,
  pageBoxOpen,
}: {
  label: string;
  count: number;
  onEditPage?: () => void;
  onAddPage?: () => void;
  onRemovePage?: () => void;
  pageBoxOpen: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center gap-0.5">
      {onEditPage ? (
        <button
          type="button"
          data-page-name=""
          aria-haspopup="dialog"
          aria-expanded={pageBoxOpen}
          aria-label={`${label}: name, what it's about and when`}
          onClick={onEditPage}
          className={cn(
            "mr-1 inline-flex h-7 max-w-48 items-center rounded-md px-2.5 text-sm whitespace-nowrap text-foreground hover:bg-state-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            pageBoxOpen ? "ring-2 ring-ring ring-inset" : "ring-1 ring-hairline ring-inset",
          )}
        >
          <span className="truncate">{label}</span>
        </button>
      ) : null}
      {onAddPage ? <IconButton icon={Plus} label="Add page" onClick={onAddPage} /> : null}
      {onRemovePage ? (
        <IconButton
          icon={Trash2}
          label="Remove this page"
          onClick={onRemovePage}
          disabled={count <= 1}
        />
      ) : null}
    </div>
  );
}
