// Watch on a run's progress line (ANW-17, AC25): only on the computer running
// the D.I. session. In the first-load chunk through the chat stream, so it's
// only the check; the button and the panel load once a run here has a line.

import { lazy, Suspense, useState } from "react";

import { useLiveRunFor } from "./live-run-lines";
import type { WatchPorts } from "./run-watch";
import type { CreateTerminal } from "./terminal-view";

const RunWatch = lazy(() => import("./run-watch"));

export type { WatchPorts };

export function RunWatchLine({
  messageId,
  ports,
  createTerminal,
}: {
  messageId: string;
  ports?: WatchPorts;
  createTerminal?: CreateTerminal;
}) {
  const live = useLiveRunFor(messageId);
  // Once shown, stays mounted: an open panel outlives the run (a take-over ends it).
  const [shown, setShown] = useState(false);
  if (live && !shown) setShown(true);
  if (!live && !shown) return null;
  return (
    <Suspense fallback={null}>
      <RunWatch live={live} ports={ports} createTerminal={createTerminal} />
    </Suspense>
  );
}
