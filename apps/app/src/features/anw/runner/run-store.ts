// The runs this computer is running (ANW-17, specs/anw-v1.md decision 25): each
// run's claim and every stream line from its start, so Watch can show the run
// from the beginning and then live. Fed by the desktop runner (`run-feed.ts`);
// read by the Watch panel. Only this device's runs are ever here, so Watch is
// offered only on the computer running it (`live-run-lines.ts` tells the
// thread which line that is). Loaded with the desktop runner, never at first load.

import { useSyncExternalStore } from "react";

import type { WakeClaim } from "../../../lib/runtime.types.anw";
import { liveRunLines } from "./live-run-lines";

/** Lines kept per run; past it the oldest go (a very long run). */
const MAX_LINES = 5000;
/** One stream line kept at most this long (a large tool result). */
const MAX_LINE = 20_000;
/** Ended runs kept (an open panel may still read one). */
const MAX_ENDED = 10;

export type LocalRun = {
  runId: string;
  diId: string;
  diName: string;
  device: string;
  claudePath: string | null;
  /** Stream lines from `base` on; mutable, read up to `count`. */
  lines: string[];
  /** How many lines were dropped from the front. */
  base: number;
  /** `base + lines.length` when this snapshot was taken. */
  count: number;
  live: boolean;
  /** The thread's progress message, once the run has one. */
  lineMessageId: string | null;
  /** The Claude seat it started on (CREW-6); null until started. */
  seat: string | null;
};

const runs = new Map<string, LocalRun>();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

/** Replaces the record, so a snapshot changes identity only when the run changes. */
function update(runId: string, change: (run: LocalRun) => Partial<LocalRun>) {
  const run = runs.get(runId);
  if (!run) return;
  runs.set(runId, { ...run, ...change(run) });
  emit();
}

function forgetOldEnded() {
  const ended = [...runs.values()].filter((r) => !r.live);
  for (const r of ended.slice(0, Math.max(0, ended.length - MAX_ENDED))) runs.delete(r.runId);
}

export const runStore = {
  claimed(claim: WakeClaim, device: string, claudePath: string | null) {
    runs.set(claim.runId, {
      runId: claim.runId,
      diId: claim.diId,
      diName: claim.diName,
      device,
      claudePath,
      lines: [],
      base: 0,
      count: 0,
      live: true,
      lineMessageId: null,
      seat: null,
    });
    emit();
  },
  line(runId: string, line: string) {
    update(runId, (run) => {
      run.lines.push(line.length > MAX_LINE ? line.slice(0, MAX_LINE) : line);
      let base = run.base;
      if (run.lines.length > MAX_LINES) {
        const drop = run.lines.length - MAX_LINES;
        run.lines.splice(0, drop);
        base += drop;
      }
      return { base, count: base + run.lines.length };
    });
  },
  started(runId: string, seat: string) {
    update(runId, () => ({ seat }));
  },
  lineMessage(runId: string, messageId: string) {
    update(runId, () => ({ lineMessageId: messageId }));
    if (runs.get(runId)?.live) liveRunLines.set(messageId, runId);
  },
  ended(runId: string) {
    update(runId, () => ({ live: false }));
    liveRunLines.remove(runId);
    forgetOldEnded();
  },
  get(runId: string): LocalRun | null {
    return runs.get(runId) ?? null;
  },
  /** The live run whose progress line is this message; null for any other. */
  runForMessage(messageId: string): string | null {
    return liveRunLines.get(messageId);
  },
  subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },
  /** Tests only. */
  reset() {
    runs.clear();
    liveRunLines.clear();
    emit();
  },
};

/** One run of this computer, live; null once forgotten. */
export function useLocalRun(runId: string): LocalRun | null {
  return useSyncExternalStore(
    runStore.subscribe,
    () => runStore.get(runId),
    () => null,
  );
}
