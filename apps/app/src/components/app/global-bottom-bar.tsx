import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Kbd } from "../ui/kbd";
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
      variant={action.primary ? "default" : "ghost"}
      size="sm"
      disabled={action.disabled}
      onClick={action.run}
      className={action.primary ? undefined : "text-muted-foreground hover:text-foreground"}
    >
      {action.label}
      {action.keyHint ? <Kbd>{action.keyHint}</Kbd> : null}
    </Button>
  );
}

/**
 * A mode's row (82b): its lead, its first six actions with their keys, then
 * More ▾ for the rest, its note, its status and its end actions.
 */
function ModeRow({ mode }: { mode: BottomBarMode }) {
  const shown = mode.actions.slice(0, BOTTOM_BAR_MODE_CAP);
  const more = [...mode.actions.slice(BOTTOM_BAR_MODE_CAP), ...(mode.more ?? [])];
  return (
    <div
      data-slot="global-bottom-bar"
      data-mode={mode.id}
      className="flex flex-row items-center justify-center gap-2"
      style={{ height: "var(--bar-h)" }}
      role="toolbar"
      aria-label={mode.label}
    >
      {mode.lead ? (
        <span className="me-2 font-sans text-sm font-medium whitespace-nowrap text-foreground">
          {mode.lead}
        </span>
      ) : null}
      {/* Actions are separated by spacing only, never a "·" (call 64 a). */}
      {shown.map((action) => (
        <ModeButton key={action.id} action={action} />
      ))}
      {more.length > 0 ? (
        <DropdownMenu>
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
      {mode.status ? (
        <span className="font-sans text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          {mode.status}
        </span>
      ) : null}
      {mode.end?.map((action) => (
        <ModeButton key={action.id} action={action} />
      ))}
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
  return (
    <div className="flex min-w-0 flex-row items-center justify-center gap-4">
      {mode ? <ModeRow mode={mode} /> : null}
      {live?.(!!mode)}
    </div>
  );
}
