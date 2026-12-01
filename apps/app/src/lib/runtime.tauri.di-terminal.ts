// Take over's terminal (ANW-17, specs/anw-v1.md decision 25): the contract
// `src-tauri/src/commands/di_terminal.rs` registers. Rust validates the ids,
// picks the connector address and the project folder itself, and kills the
// session when the panel closes (or the app quits).

import { invoke } from "@tauri-apps/api/core";

import { type Listen, subscribe, tauriListen } from "./runtime.tauri.di-runner";
import type { DiTerminalPort } from "./runtime.types.anw";

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

/** The pty's bytes come base64 (a chunk may split a UTF-8 character). */
export function fromBase64(data: string): Uint8Array {
  const raw = atob(data);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export function createTauriDiTerminal(
  call: Invoke = invoke,
  on: Listen = tauriListen,
): DiTerminalPort {
  return {
    open: (req) => call<void>("di_terminal_open", { req }),
    write: (runId, data) => call<void>("di_terminal_write", { runId, data }),
    resize: (runId, cols, rows) => call<void>("di_terminal_resize", { runId, cols, rows }),
    close: (runId) => call<boolean>("di_terminal_close", { runId }),
    closeAll: () => call<number>("di_terminal_close_all"),
    onData: (cb) =>
      subscribe<{ runId: string; data: string }>(on, "di-terminal://data", (p) =>
        cb(p.runId, fromBase64(p.data)),
      ),
    onExit: (cb) =>
      subscribe<{ runId: string; code: number | null }>(on, "di-terminal://exit", (p) =>
        cb(p.runId, p.code ?? null),
      ),
  };
}
