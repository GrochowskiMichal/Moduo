// HW-2 — the one place a widget turns its data source into a state (AC13): a
// failed source keeps its last value with "Updated <time>"; a first failure
// shows the error state with a retry, never the cheerful empty state.

import { type ReactNode, useState } from "react";

import type { WidgetSource } from "../context/dashboard-data-context";
import { Stale } from "./stale";
import { Tile, type TileProps } from "./tile";
import { WidgetState, type WidgetStateProps } from "./widget-state";

/** The parts of a source the kit reads. */
export type SourceSignals = Pick<WidgetSource<unknown>, "loading" | "error" | "updatedAt">;

export interface TileStatus {
  /** What the body draws: the loading or error state, the empty state, or the data. */
  state: "loading" | "error" | "empty" | "ready";
  /** The value shown is the last good one: a later read failed. */
  stale: boolean;
  /** When the last good value came (ms), or null before the first. */
  updatedAt: number | null;
}

/** What a source's state means for the tile. `isEmpty`: the data has nothing to show. */
export function tileStatus(source: SourceSignals, isEmpty: boolean): TileStatus {
  const updatedAt = source.updatedAt ?? null;
  if (source.error && updatedAt === null) return { state: "error", stale: false, updatedAt };
  if (source.loading && updatedAt === null) return { state: "loading", stale: false, updatedAt };
  const stale = source.error;
  return { state: isEmpty ? "empty" : "ready", stale, updatedAt };
}

export interface SourceGateProps {
  source: SourceSignals & { reload: () => Promise<void> };
  /**
   * The widget's title row (name, icon, right, onTitleClick): the states then
   * draw inside the tile, under it, as the studio draws them. Without it they
   * fill whatever the caller drew around the gate.
   */
  tile?: Omit<TileProps, "children" | "bodyClassName">;
  isEmpty: boolean;
  /** The empty state, in the module's own words. */
  empty: Omit<WidgetStateProps, "kind">;
  /** The first-failure state's words ("Couldn't load your tasks"). */
  errorTitle?: string;
  retryLabel?: string;
  /** "Now" for the stale line's time (stories pin it); the clock by default. */
  now?: Date;
  /**
   * The widget's body. `stale` is the "Updated <time>" line when the value is
   * stale, else null: put it on its own line (P4), usually at the bottom.
   */
  children: (stale: ReactNode) => ReactNode;
}

/**
 * The data states of one source: loading, first failure (error with a retry),
 * empty (with the stale line when a later read failed), else the body. Access
 * states (noAccess, notConnected, web) aren't the source's: draw those with
 * `WidgetState` before the gate.
 */
export function SourceGate({
  source,
  tile,
  isEmpty,
  empty,
  errorTitle,
  retryLabel,
  now,
  children,
}: SourceGateProps) {
  const [retrying, setRetrying] = useState(false);
  const status = tileStatus(source, isEmpty);
  const staleLine =
    status.stale && status.updatedAt !== null ? <Stale at={status.updatedAt} now={now} /> : null;
  // One retry at a time; a failed one is the error state again, not an
  // unhandled rejection.
  const retry = () => {
    if (retrying) return;
    setRetrying(true);
    source
      .reload()
      .catch(() => {})
      .finally(() => setRetrying(false));
  };
  // One column inside the tile, even when a wide tile's body is a row (split).
  const frame = (node: ReactNode) => {
    const column = <div className="flex h-full min-h-0 w-full min-w-0 flex-col">{node}</div>;
    return tile ? <Tile {...tile}>{column}</Tile> : column;
  };
  if (status.state === "loading") return frame(<WidgetState kind="loading" />);
  if (status.state === "error") {
    return frame(
      <WidgetState
        kind="error"
        title={errorTitle}
        retryLabel={retryLabel}
        retrying={retrying}
        onRetry={retry}
      />,
    );
  }
  if (status.state === "empty") {
    return frame(
      <>
        <div className="min-h-0 flex-1">
          <WidgetState kind="empty" {...empty} />
        </div>
        {staleLine}
      </>,
    );
  }
  return <>{children(staleLine)}</>;
}
