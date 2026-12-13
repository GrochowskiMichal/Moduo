/** One module's catch-up scheduler: it decides when the module reads the server
 * again, whatever asked. A first ask runs at once, and runs start at least
 * `windowMs` apart: inside the window a return (focus, visible) adds nothing,
 * a change (online, an op, a manual ask) one trailing run. A realtime rejoin
 * waits 2 s plus jitter (every client rejoins at once after a server restart)
 * and what arrives meanwhile rides along. A hidden tab only notes that it is
 * behind and reads once when shown. Never two runs at once. */

import { pageHidden } from "./lifecycle";

export type CatchupReason = "focus" | "visible" | "online" | "op" | "manual" | "rejoin";

export type Scheduler = {
  request(reason: CatchupReason): void;
  /** A read that worked outside the scheduler (a first load, a reload) started at `at`: it counts too. */
  ran(at: number): void;
  dispose(): void;
};

export function createScheduler(opts: {
  run: () => Promise<unknown>;
  /** Runs start at least this far apart. */
  windowMs?: number;
  /** A return reads at most this often, counted from the last run that worked. */
  returnGapMs?: number;
  /** A rejoin waits from [0] to [1]. */
  rejoinDelayMs?: [number, number];
  random?: () => number;
  hidden?: () => boolean;
}): Scheduler {
  const windowMs = opts.windowMs ?? 2000;
  const returnGapMs = opts.returnGapMs ?? windowMs;
  const [rejoinMin, rejoinMax] = opts.rejoinDelayMs ?? [2000, 5000];
  const random = opts.random ?? Math.random;
  const hidden = opts.hidden ?? pageHidden;
  let lastStart = Number.NEGATIVE_INFINITY;
  let lastOk = Number.NEGATIVE_INFINITY;
  let running = false;
  let again = false;
  let dirty = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let rejoinTimer: ReturnType<typeof setTimeout> | null = null;

  const run = () => {
    timer = null;
    if (disposed) return;
    if (hidden()) {
      dirty = true;
      return;
    }
    running = true;
    // This run reads what the hidden tab missed.
    dirty = false;
    const startedAt = Date.now();
    lastStart = startedAt;
    void Promise.resolve()
      .then(opts.run)
      .then(
        () => {
          lastOk = startedAt;
        },
        () => {
          // A failed run doesn't hold the window.
          lastStart = Number.NEGATIVE_INFINITY;
        },
      )
      .finally(() => {
        running = false;
        if (!again) return;
        again = false;
        change();
      });
  };

  const change = () => {
    if (disposed || timer) return;
    if (running) {
      again = true;
      return;
    }
    const wait = lastStart + windowMs - Date.now();
    if (wait <= 0) run();
    else timer = setTimeout(run, wait);
  };

  const request = (reason: CatchupReason) => {
    if (disposed) return;
    if (hidden()) {
      dirty = true;
      return;
    }
    if (rejoinTimer) return;
    if (reason === "rejoin") {
      rejoinTimer = setTimeout(
        () => {
          rejoinTimer = null;
          if (hidden()) dirty = true;
          else change();
        },
        rejoinMin + random() * (rejoinMax - rejoinMin),
      );
      return;
    }
    const isReturn = reason === "focus" || reason === "visible";
    if (isReturn && !dirty) {
      const now = Date.now();
      if (running || timer || now - lastStart < windowMs || now - lastOk < returnGapMs) return;
    }
    dirty = false;
    change();
  };

  return {
    request,
    ran: (at) => {
      lastStart = Math.max(lastStart, at);
      lastOk = Math.max(lastOk, at);
    },
    dispose: () => {
      disposed = true;
      for (const t of [timer, rejoinTimer]) if (t) clearTimeout(t);
      timer = rejoinTimer = null;
    },
  };
}
