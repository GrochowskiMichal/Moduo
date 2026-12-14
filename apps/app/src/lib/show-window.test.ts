// SF-5 review: a reload the shell makes for a UI bundle never shows a hidden window again.
import { describe, expect, it } from "@rstest/core";

import { takeBundleReloadMark } from "./show-window";

function store(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}

describe("takeBundleReloadMark", () => {
  it("is true once after a bundle reload, then false (a later launch shows the window)", () => {
    const s = store({ "moduo:bundle-reload": "1" });
    expect(takeBundleReloadMark(s)).toBe(true);
    expect(s.data.has("moduo:bundle-reload")).toBe(false);
    expect(takeBundleReloadMark(s)).toBe(false);
  });

  it("is false on a normal launch, without storage, or when storage throws", () => {
    expect(takeBundleReloadMark(store({}))).toBe(false);
    expect(takeBundleReloadMark(null)).toBe(false);
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {},
    };
    expect(takeBundleReloadMark(throwing)).toBe(false);
  });
});
