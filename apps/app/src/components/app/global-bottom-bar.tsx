import { ChevronDown } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";

import { useMarkBottomBar, useMarkBottomBarSurface } from "../../lib/bottom-bar-presence";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Kbd } from "../ui/kbd";
import { Separator } from "../ui/separator";
import {
  BOTTOM_BAR_MODE_CAP,
  type BottomBarAction,
  type BottomBarMode,
  useBottomBarMode,
} from "./bottom-bar-mode";

/** One action of a mode's row: its label, then its key. */
function ModeButton({ action }: { action: BottomBarAction }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={action.disabled}
      onClick={action.run}
      className="text-muted-foreground hover:text-foreground"
    >
      {action.label}
      {action.keyHint ? <Kbd>{action.keyHint}</Kbd> : null}
    </Button>
  );
}

/**
 * A mode's row (82b): its first six actions with their keys, divided by a
 * short hairline, then More ▾ for the rest, then its note.
 */
function ModeRow({ mode }: { mode: BottomBarMode }) {
  const shown = mode.actions.slice(0, BOTTOM_BAR_MODE_CAP);
  const more = mode.actions.slice(BOTTOM_BAR_MODE_CAP);
  // More opens upward into the toasts' spot: they step under it while it's open.
  const [moreOpen, setMoreOpen] = useState(false);
  useMarkBottomBarSurface(moreOpen && more.length > 0);
  return (
    <div
      data-slot="global-bottom-bar"
      data-mode={mode.id}
      className="flex flex-row items-center justify-center gap-1"
      style={{ height: "var(--bar-h)" }}
      role="toolbar"
      aria-label={mode.label}
    >
      {shown.map((action, i) => (
        <Fragment key={action.id}>
          {i > 0 ? (
            // A short hairline, as other toolbars divide their groups (no middle
            // dot in copy). The row's gap spaces it, so it's narrower than the dot was.
            <Separator
              orientation="vertical"
              className="bg-hairline data-[orientation=vertical]:h-4"
            />
          ) : null}
          <ModeButton action={action} />
        </Fragment>
      ))}
      {more.length > 0 ? (
        <DropdownMenu open={moreOpen} onOpenChange={setMoreOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground hover:text-foreground"
            >
              More
              <ChevronDown aria-hidden className="size-icon-xs" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="center" className="min-w-40">
            {more.map((action) => (
              <DropdownMenuItem key={action.id} disabled={action.disabled} onSelect={action.run}>
                {action.label}
                {action.keyHint ? (
                  <DropdownMenuShortcut>{action.keyHint}</DropdownMenuShortcut>
                ) : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {mode.note ? (
        <span className="ms-2 font-sans text-xs whitespace-nowrap text-muted-foreground">
          {mode.note}
        </span>
      ) : null}
    </div>
  );
}

/**
 * The bottom bar's centre: what's going on (dock and island DI3.1). A page's
 * mode (the Inbox's triage, a multi-select) takes it while it applies; Live
 * (`live`, the app shell passes `LiveCapsules`) sits after it, compact beside a
 * mode (DI3.5 a). Nothing live and no mode: the centre is empty. Search and New
 * are in the top bar since LC-3, and Quick capture keeps only its key (DI3.3).
 * It keeps one place in the tree, so a card stays open and nothing remounts
 * when a mode starts or ends.
 */
export function GlobalBottomBar({ live }: { live?: (compact: boolean) => ReactNode } = {}) {
  const mode = useBottomBarMode();
  // Toasts sit just above this bar; without it they drop to the window's edge.
  useMarkBottomBar();
  return (
    <div className="flex min-w-0 flex-row items-center justify-center gap-4">
      {/* Keyed by the mode: a new mode starts with More closed. */}
      {mode ? <ModeRow key={mode.id} mode={mode} /> : null}
      {live?.(!!mode)}
    </div>
  );
}
