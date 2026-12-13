// One sync_pull for the table reads a store starts together (DP-3). A first
// load's phase or a catch-up asks every table's read in the same tick (the
// kernel's `readChanges` included): they go as one call. A delta past its
// ceiling reads on in a later call of its own (DELTA_ROUNDS). The call answers
// or fails whole.

import type { SyncPullLane, SyncReadResult } from "./types";

type Waiter = {
  lane: SyncPullLane;
  resolve: (res: SyncReadResult<unknown>) => void;
  reject: (e: unknown) => void;
};

/** A reader that gathers the reads asked in one tick and sends them as one `pull`. */
export function pullBatch(
  pull: (lanes: SyncPullLane[]) => Promise<SyncReadResult<unknown>[]>,
): (lane: SyncPullLane) => Promise<SyncReadResult<unknown>> {
  let batch: Waiter[] | null = null;
  const send = () => {
    const waiting = batch ?? [];
    batch = null;
    // A pull that throws at once, or answers out of shape, still settles every read.
    Promise.resolve()
      .then(() => pull(waiting.map((w) => w.lane)))
      .then(
        (results) => {
          waiting.forEach((w, i) => {
            const res = Array.isArray(results) ? results[i] : undefined;
            if (res) w.resolve(res);
            else w.reject(new Error(`sync_pull gave no answer for ${w.lane.table}.`));
          });
        },
        (e) => {
          for (const w of waiting) w.reject(e);
        },
      );
  };
  return (lane) =>
    new Promise((resolve, reject) => {
      if (!batch) {
        batch = [];
        queueMicrotask(send);
      }
      batch.push({ lane, resolve, reject });
    });
}
