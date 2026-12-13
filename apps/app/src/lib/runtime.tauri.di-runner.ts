// The desktop runner's Claude Code commands (ANW-16, specs/anw-v1.md decision
// 22): the contract `src-tauri/src/commands/di_runner.rs` registers. Rust
// validates every input and decides the connector address and the project
// folder itself; this port only names the run and whether it may use the folder.

import { invoke } from "@tauri-apps/api/core";

import type { ClaudeSeat, DiRunnerPort } from "./runtime.types.anw";

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
export type Listen = <T>(event: string, cb: (e: { payload: T }) => void) => Promise<() => void>;

/** Subscribes now; the stop works before the subscription has landed too. */
export function subscribe<T>(on: Listen, event: string, cb: (payload: T) => void): () => void {
  let stopped = false;
  let stop: (() => void) | null = null;
  void on<T>(event, (e) => {
    if (!stopped) cb(e.payload);
  }).then((unlisten) => {
    if (stopped) unlisten();
    else stop = unlisten;
  });
  return () => {
    stopped = true;
    stop?.();
  };
}

/** Tauri's `listen`, loaded on first use (only `api/core` has a web stub). */
export const tauriListen: Listen = async (event, cb) => {
  const { listen } = await import("@tauri-apps/api/event");
  return listen(event, cb as Parameters<typeof listen>[1]);
};

export function createTauriDiRunner(call: Invoke = invoke, on: Listen = tauriListen): DiRunnerPort {
  return {
    check: (claudePath) => call<string>("di_runner_check", { claudePath }),
    device: () => call<string>("di_runner_device"),
    hasKey: (diId) => call<boolean>("di_runner_has_key", { diId }),
    setKey: (diId, key) => call<void>("di_runner_set_key", { diId, key }),
    forgetKey: (diId) => call<void>("di_runner_forget_key", { diId }),
    folder: (diId) => call<string | null>("di_runner_folder", { diId }),
    pickFolder: (diId) => call<string | null>("di_runner_pick_folder", { diId }),
    clearFolder: (diId) => call<void>("di_runner_clear_folder", { diId }),
    seats: () => call<ClaudeSeat[]>("claude_seats_list"),
    seat: (diId) => call<string>("di_runner_seat", { diId }),
    setSeat: (diId, seat) => call<void>("di_runner_set_seat", { diId, seat }),
    start: (req) => call<void>("di_runner_start", { req }),
    stop: (runId) => call<boolean>("di_runner_stop", { runId }),
    onLine: (cb) =>
      subscribe<{ runId: string; line: string }>(on, "di-runner://line", (p) =>
        cb(p.runId, p.line),
      ),
    onExit: (cb) =>
      subscribe<{ runId: string; code: number | null; timedOut: boolean; error?: string | null }>(
        on,
        "di-runner://exit",
        (p) => cb(p.runId, p.code, p.timedOut, p.error ?? null),
      ),
  };
}
