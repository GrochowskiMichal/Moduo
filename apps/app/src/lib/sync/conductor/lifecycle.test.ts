import { afterEach, describe, expect, it, rs } from "@rstest/core";
// DP-1 (specs/data-plane.md AC2): one lifecycle source. However many modules
// register, the window gets one listener per event, and every module hears it.
// Tasks, Calendar and Chat no longer add focus, online or visibility listeners
// of their own: they go through this source.

import { type LifecycleEvent, onLifecycle, pageHidden } from "./lifecycle";

const setVisibility = (state: "visible" | "hidden") =>
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });

afterEach(() => {
  rs.restoreAllMocks();
  setVisibility("visible");
});

/** How many listeners of `type` the spy saw added. */
const added = (spy: { mock: { calls: unknown[][] } }, type: string) =>
  spy.mock.calls.filter((c) => c[0] === type).length;

describe("the lifecycle source (DP-1)", () => {
  it("one listener per window event however many sources register", () => {
    const onWindow = rs.spyOn(window, "addEventListener");
    const onDocument = rs.spyOn(document, "addEventListener");
    const stops = Array.from({ length: 5 }, () => onLifecycle(() => {}));
    expect(added(onWindow, "focus")).toBe(1);
    expect(added(onWindow, "online")).toBe(1);
    expect(added(onWindow, "offline")).toBe(1);
    expect(added(onDocument, "visibilitychange")).toBe(1);
    for (const stop of stops) stop();
  });

  it("every source hears every event, in plain words", () => {
    const a: LifecycleEvent[] = [];
    const b: LifecycleEvent[] = [];
    const stopA = onLifecycle((e) => a.push(e));
    const stopB = onLifecycle((e) => b.push(e));
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("offline"));
    setVisibility("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    setVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    const want: LifecycleEvent[] = ["focus", "online", "offline", "hidden", "visible"];
    expect(a).toEqual(want);
    expect(b).toEqual(want);
    stopA();
    stopB();
  });

  it("the last source to leave removes the listeners; a new one adds them again", () => {
    const removed = rs.spyOn(window, "removeEventListener");
    const removedDoc = rs.spyOn(document, "removeEventListener");
    const stopA = onLifecycle(() => {});
    const stopB = onLifecycle(() => {});
    stopA();
    expect(added(removed, "focus")).toBe(0);
    stopB();
    expect(added(removed, "focus")).toBe(1);
    expect(added(removed, "online")).toBe(1);
    expect(added(removedDoc, "visibilitychange")).toBe(1);

    const got: LifecycleEvent[] = [];
    window.dispatchEvent(new Event("focus"));
    const onWindow = rs.spyOn(window, "addEventListener");
    const stopC = onLifecycle((e) => got.push(e));
    expect(added(onWindow, "focus")).toBe(1);
    window.dispatchEvent(new Event("focus"));
    expect(got).toEqual(["focus"]);
    stopC();
  });

  it("a source that left hears nothing more; stopping twice is harmless", () => {
    const got: LifecycleEvent[] = [];
    const keep = onLifecycle(() => {});
    const stop = onLifecycle((e) => got.push(e));
    stop();
    stop();
    window.dispatchEvent(new Event("focus"));
    expect(got).toEqual([]);
    keep();
  });

  it("one source throwing doesn't keep the event from the others", () => {
    const got: LifecycleEvent[] = [];
    const quiet = rs.spyOn(console, "error").mockImplementation(() => {});
    const stopA = onLifecycle(() => {
      throw new Error("boom");
    });
    const stopB = onLifecycle((e) => got.push(e));
    window.dispatchEvent(new Event("online"));
    expect(got).toEqual(["online"]);
    stopA();
    stopB();
    quiet.mockRestore();
  });

  it("pageHidden follows the document", () => {
    setVisibility("hidden");
    expect(pageHidden()).toBe(true);
    setVisibility("visible");
    expect(pageHidden()).toBe(false);
  });
});

describe("Tasks, Calendar and Chat use the one source (DP-1)", () => {
  // A guard on the source: none of the three adds a window or document
  // listener for focus, online or visibility by itself any more.
  const FILES = [
    "../../../features/tasks/realtime.ts",
    "../../runtime.web.calendar.ts",
    "../../../features/chat/store/store.ts",
  ];
  const OWN_LISTENER =
    /(?:window|document)\.addEventListener\(\s*["'`](?:focus|online|visibilitychange)["'`]/;

  it.each(FILES)("%s adds no lifecycle listener of its own", async (path) => {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    const source = readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(OWN_LISTENER.test(code)).toBe(false);
  });
});
