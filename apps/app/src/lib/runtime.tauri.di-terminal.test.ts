import { describe, expect, it } from "@rstest/core";

import { createTauriDiTerminal, fromBase64 } from "./runtime.tauri.di-terminal";

describe("the di_terminal port (ANW-17)", () => {
  it("names the Rust commands and decodes the pty's base64 bytes", async () => {
    const calls: [string, Record<string, unknown> | undefined][] = [];
    const handlers = new Map<string, (e: { payload: unknown }) => void>();
    const port = createTauriDiTerminal(
      async <T>(cmd: string, args?: Record<string, unknown>) => {
        calls.push([cmd, args]);
        return true as T;
      },
      async (event, cb) => {
        handlers.set(event, cb as (e: { payload: unknown }) => void);
        return () => handlers.delete(event);
      },
    );
    await port.write("r1", "ls\r");
    await port.resize("r1", 120, 40);
    await port.close("r1");
    expect(calls).toEqual([
      ["di_terminal_write", { runId: "r1", data: "ls\r" }],
      ["di_terminal_resize", { runId: "r1", cols: 120, rows: 40 }],
      ["di_terminal_close", { runId: "r1" }],
    ]);

    const got: string[] = [];
    const stop = port.onData((runId, bytes) =>
      got.push(`${runId}:${new TextDecoder().decode(bytes)}`),
    );
    await Promise.resolve();
    handlers.get("di-terminal://data")?.({ payload: { runId: "r1", data: btoa("hello") } });
    stop();
    handlers.get("di-terminal://data")?.({ payload: { runId: "r1", data: btoa("x") } });
    expect(fromBase64(btoa("ok"))).toEqual(new Uint8Array([111, 107]));
    expect(got.length).toBe(1);
  });
});
