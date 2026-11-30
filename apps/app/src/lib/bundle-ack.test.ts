import { describe, expect, it } from "@rstest/core";

import { ackBundle, parseBundleBuild } from "./bundle-ack";

type Call = { cmd: string; args: unknown };

function recorder(result: Promise<unknown> = Promise.resolve(null)) {
  const calls: Call[] = [];
  return {
    calls,
    invoke: (cmd: string, args: unknown) => {
      calls.push({ cmd, args });
      return result;
    },
  };
}

describe("ackBundle", () => {
  it("tells the desktop shell this UI build mounted", async () => {
    const r = recorder();
    const acked = await ackBundle({ build: 1_764_500_000, isTauri: () => true, invoke: r.invoke });
    expect(acked).toBe(true);
    expect(r.calls).toEqual([{ cmd: "bundle_ack", args: { build: 1_764_500_000 } }]);
  });

  it("does nothing on the web", async () => {
    const r = recorder();
    expect(await ackBundle({ build: 1_764_500_000, isTauri: () => false, invoke: r.invoke })).toBe(
      false,
    );
    expect(r.calls).toEqual([]);
  });

  it("does nothing for a build without a bundle number (dev, tests)", async () => {
    const r = recorder();
    expect(await ackBundle({ build: 0, isTauri: () => true, invoke: r.invoke })).toBe(false);
    expect(r.calls).toEqual([]);
  });

  it("never throws when the shell refuses (an older shell has no bundle_ack)", async () => {
    const r = recorder(Promise.reject(new Error("command bundle_ack not found")));
    expect(await ackBundle({ build: 5, isTauri: () => true, invoke: r.invoke })).toBe(false);
  });
});

describe("parseBundleBuild", () => {
  it("reads the build the bundle was built with", () => {
    expect(parseBundleBuild("1764500000")).toBe(1_764_500_000);
    expect(parseBundleBuild(" 42 ")).toBe(42);
  });

  it("is 0 when unset or not a positive integer", () => {
    for (const raw of [undefined, "", "dev", "-3", "1.5", "12abc", "0"]) {
      expect(parseBundleBuild(raw)).toBe(0);
    }
  });
});
