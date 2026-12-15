// HW-2 — every state a Home widget shows, drawn once (catalogue §3 fixes 1–4,
// H52 a, H57 a): centred and quiet, a line illustration from the app's greys,
// the module's own words and no full stop. No motion (H62 b).

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { KIT_COPY } from "./copy";
import { type IllustrationKey, illustrationWidth, LineIllustration } from "./illustrations";
import { useTileBox } from "./tile-box";

export const WIDGET_STATE_KINDS = [
  "loading",
  "empty",
  "error",
  "noAccess",
  "notConnected",
  "web",
] as const;
export type WidgetStateKind = (typeof WIDGET_STATE_KINDS)[number];

const DEFAULT_DRAWING: Record<Exclude<WidgetStateKind, "loading">, IllustrationKey> = {
  empty: "empty",
  error: "error",
  noAccess: "notConnected",
  notConnected: "notConnected",
  web: "notConnected",
};

const DEFAULT_TITLE: Record<Exclude<WidgetStateKind, "loading">, string> = {
  empty: KIT_COPY.empty,
  error: KIT_COPY.error,
  noAccess: KIT_COPY.noAccess,
  notConnected: KIT_COPY.notConnected,
  web: KIT_COPY.web,
};

export interface WidgetStateProps {
  kind: WidgetStateKind;
  /** The module's own words ("Your queue is empty"). No full stop. */
  title?: string;
  /** A quiet second line, shown when the tile has room for it. */
  detail?: string;
  /** One of the kit's drawings, or the widget's own paths in the 96 × 72 frame. */
  illustration?: IllustrationKey | ReactNode;
  /** A button under the words: Connect, Set up, Open Moduo for Mac. */
  action?: ReactNode;
  /** The error state's retry; it draws a button. */
  onRetry?: () => void;
  /** The retry's words, in the module's own ("Retry now"). */
  retryLabel?: string;
  className?: string;
}

function assertNoFullStop(text: string | undefined) {
  if (process.env.NODE_ENV === "production" || !text) return;
  if (text.trim().endsWith(".")) {
    throw new Error(`Home states end without a full stop: "${text}" (specs/home-widgets.md AC5)`);
  }
}

/**
 * A widget's state, filling its body. A tall or narrow tile stacks the drawing
 * over the words; a short wide one puts them side by side (the studio's `zq`).
 */
export function WidgetState({
  kind,
  title,
  detail,
  illustration,
  action,
  onRetry,
  retryLabel = KIT_COPY.retry,
  className,
}: WidgetStateProps) {
  const box = useTileBox();
  assertNoFullStop(title);

  if (kind === "loading") {
    // Quiet: nothing drawn while the first value is on its way (it usually
    // comes from the session cache on the first paint).
    return (
      <div
        data-testid="widget-state"
        data-state="loading"
        aria-busy="true"
        className="h-full w-full"
      >
        <span className="sr-only">{KIT_COPY.loading}</span>
      </div>
    );
  }

  const stacked = box.width === 0 || box.width < 200 || box.height >= 150;
  const roomy = box.height >= 150 && box.width >= 200;
  const words = title ?? DEFAULT_TITLE[kind];
  const button =
    action ??
    (kind === "error" && onRetry ? (
      <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
        {retryLabel}
      </Button>
    ) : null);

  return (
    <div
      data-testid="widget-state"
      data-state={kind}
      role={kind === "error" ? "alert" : undefined}
      className={cn(
        "flex h-full min-h-0 w-full items-center justify-center gap-3 overflow-hidden",
        stacked ? "flex-col text-center" : "flex-row text-left",
        className,
      )}
    >
      <LineIllustration
        drawing={illustration ?? DEFAULT_DRAWING[kind]}
        width={illustrationWidth(box.width === 0 ? { width: 200, height: 150 } : box)}
      />
      <div
        className={cn("flex min-w-0 flex-col gap-0.5", stacked ? "items-center" : "items-start")}
      >
        <p className="line-clamp-2 text-md text-muted-foreground">{words}</p>
        {detail && roomy ? (
          <p className="line-clamp-2 max-w-sm text-sm text-pretty text-subtle-foreground">
            {detail}
          </p>
        ) : null}
        {button ? <div className="mt-2">{button}</div> : null}
      </div>
    </div>
  );
}
