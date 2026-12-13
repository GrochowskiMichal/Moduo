// Feeds the run store (ANW-17) from the desktop runner's own calls: the claim,
// each stream line, the end, and the progress message once the run posted one
// (asked of the server once, through `anw_op_run_line`). The runner loop
// (`runner.ts`) runs on the wrapped ports unchanged.

import type { AnwRunnerRuntime, DiRunnerPort } from "../../../lib/runtime.types.anw";
import { runStore } from "./run-store";

type RunnerDesktop = Pick<DiRunnerPort, "start" | "stop" | "onLine" | "onExit">;

export function feedRunStore(d: {
  server: AnwRunnerRuntime;
  desktop: RunnerDesktop;
  device: string;
  claudePath: string | null;
  store?: typeof runStore;
}): { server: AnwRunnerRuntime; desktop: RunnerDesktop } {
  const store = d.store ?? runStore;
  const asking = new Set<string>();

  function findLine(runId: string) {
    if (asking.has(runId) || store.get(runId)?.lineMessageId) return;
    asking.add(runId);
    d.server
      .runLine(runId, d.device)
      .then((id) => {
        if (id) store.lineMessage(runId, id);
      })
      .catch(() => {})
      .finally(() => asking.delete(runId));
  }

  const server: AnwRunnerRuntime = {
    ...d.server,
    async claim(diId, device) {
      const claim = await d.server.claim(diId, device);
      if (claim) store.claimed(claim, d.device, d.claudePath);
      return claim;
    },
    async progress(runId, text) {
      const running = await d.server.progress(runId, text);
      if (running) findLine(runId);
      return running;
    },
    async finish(runId, state, reply, error) {
      store.ended(runId);
      return d.server.finish(runId, state, reply, error);
    },
  };

  const desktop: RunnerDesktop = {
    ...d.desktop,
    async start(req) {
      // Recorded first, so Take over never opens the session on another seat.
      store.started(req.runId, req.seat);
      await d.desktop.start(req);
    },
    onLine: (cb) =>
      d.desktop.onLine((runId, line) => {
        store.line(runId, line);
        cb(runId, line);
      }),
    onExit: (cb) =>
      d.desktop.onExit((runId, code, timedOut, error) => {
        store.ended(runId);
        cb(runId, code, timedOut, error);
      }),
  };

  return { server, desktop };
}
