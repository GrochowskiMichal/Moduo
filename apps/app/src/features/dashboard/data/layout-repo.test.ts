import { describe, expect, it } from "@rstest/core";

import type { ModuoRuntime, StoredDashboardLayout } from "@/lib/runtime.types";

import type { DashboardLayout, WidgetInstance } from "../engine/types";
import { createLayoutRepo, resolveLoad } from "./layout-repo";

function widget(
  id: string,
  x: number,
  y: number,
  size: WidgetInstance["size"] = "2x2",
): WidgetInstance {
  return { id, type: "clock", size, x, y, config: {} };
}

function layout(widgets: WidgetInstance[]): DashboardLayout {
  return { version: 2, pages: [{ id: "home", widgets }] };
}

function stored(l: DashboardLayout, updatedAt: string): StoredDashboardLayout {
  return { layout: l, updatedAt };
}

/** A fake runtime with an in-memory localStore + a controllable cloud row. */
function fakeRuntime(
  init: { cloud?: StoredDashboardLayout | null; throwGet?: boolean; throwSave?: boolean } = {},
) {
  const ls = new Map<string, unknown>();
  const cloud = {
    row: init.cloud ?? null,
    throwGet: init.throwGet ?? false,
    throwSave: init.throwSave ?? false,
    saveCount: 0,
  };
  const runtime = {
    localStore: {
      async get(ns: string, key: string) {
        return ls.get(`${ns}:${key}`) ?? null;
      },
      async set(ns: string, key: string, value: unknown) {
        ls.set(`${ns}:${key}`, value);
      },
      async remove(ns: string, key: string) {
        ls.delete(`${ns}:${key}`);
      },
    },
    dashboard: {
      async get() {
        if (cloud.throwGet) throw new Error("offline");
        return cloud.row;
      },
      async save({
        layout: l,
        updatedAt,
      }: {
        workspaceId: string;
        layout: DashboardLayout;
        updatedAt: string;
      }) {
        cloud.saveCount += 1;
        if (cloud.throwSave) throw new Error("upsert failed");
        cloud.row = { layout: l, updatedAt };
      },
    },
  } as unknown as ModuoRuntime;
  return { runtime, ls, cloud };
}

describe("resolveLoad", () => {
  const NOW = "2026-07-09T12:00:00.000Z";

  it("seeds the curated default when neither cache nor cloud exists", () => {
    const r = resolveLoad(null, null, NOW);
    expect(r.origin).toBe("seed");
    expect(r.updatedAt).toBe(NOW);
    // The seed is the curated page.
    expect(r.layout.pages[0].widgets.map((w) => w.type).sort()).toEqual([
      "clock",
      "focus",
      "quick-capture",
      "today",
      "up-next",
      "upcoming",
    ]);
  });

  it("a saved calendar tile opens as Today in the same place and size (HW-12, AC2)", () => {
    const saved = {
      version: 2,
      pages: [
        {
          id: "home",
          widgets: [
            { id: "t", type: "tasks", size: "4x4", x: 0, y: 0, config: {} },
            { id: "cal", type: "calendar", size: "4x2", x: 4, y: 0, config: { titleHidden: true } },
          ],
        },
      ],
    } as unknown as DashboardLayout;
    for (const r of [
      resolveLoad(null, stored(saved, "2026-07-05T00:00:00.000Z"), NOW),
      resolveLoad(stored(saved, "2026-07-05T00:00:00.000Z"), null, NOW),
    ]) {
      expect(r.layout.pages[0].widgets).toEqual([
        { id: "t", type: "focus", size: "4x2", x: 0, y: 0, config: {} },
        { id: "cal", type: "today", size: "4x2", x: 4, y: 0, config: { titleHidden: true } },
      ]);
    }
  });

  it("opens a saved Tasks tile as Focus, in place, keeping its settings (HW-10, AC2)", () => {
    const saved = {
      version: 1,
      pages: [
        {
          id: "home",
          widgets: [
            { id: "t", type: "tasks", size: "L", x: 0, y: 0, config: { projectIds: ["p1"] } },
            { id: "c", type: "clock", size: "S", x: 4, y: 0, config: {} },
          ],
        },
      ],
    } as unknown as DashboardLayout;
    for (const r of [
      resolveLoad(null, stored(saved, "2026-07-01T00:00:00.000Z"), NOW),
      resolveLoad(stored(saved, "2026-07-01T00:00:00.000Z"), null, NOW),
    ]) {
      // v1 L is 4×4; Focus's nearest size is 4×2, at the same place; the
      // cells it frees stay empty.
      expect(r.layout.pages[0].widgets).toEqual([
        { id: "t", type: "focus", size: "4x2", x: 0, y: 0, config: { projectIds: ["p1"] } },
        { id: "c", type: "clock", size: "2x2", x: 4, y: 0, config: {} },
      ]);
    }
  });

  it("the device copy alone opens a saved Tasks tile as Focus too", async () => {
    const { runtime, ls } = fakeRuntime();
    const repo = createLayoutRepo(runtime, { debounceMs: 0 });
    ls.set("dashboard:ws1", {
      layout: {
        version: 2,
        pages: [
          {
            id: "home",
            widgets: [{ id: "t", type: "tasks", size: "2x2", x: 2, y: 1, config: {} }],
          },
        ],
      },
      updatedAt: "2026-07-01T00:00:00.000Z",
    });
    const local = await repo.readLocal("ws1");
    expect(local?.pages[0].widgets).toEqual([
      { id: "t", type: "focus", size: "2x2", x: 2, y: 1, config: {} },
    ]);
  });

  it("a saved pomodoro tile opens as Focus timer in the same place, size and config (HW-11, AC2)", () => {
    const saved = {
      version: 2,
      pages: [
        {
          id: "home",
          widgets: [
            { id: "t", type: "tasks", size: "4x4", x: 0, y: 0, config: {} },
            { id: "p", type: "pomodoro", size: "2x2", x: 6, y: 2, config: { titleHidden: true } },
          ],
        },
      ],
    } as unknown as DashboardLayout;
    for (const r of [
      resolveLoad(null, stored(saved, "2026-07-05T00:00:00.000Z"), NOW),
      resolveLoad(stored(saved, "2026-07-05T00:00:00.000Z"), null, NOW),
    ]) {
      expect(r.layout.pages[0].widgets.find((w) => w.id === "p")).toEqual({
        id: "p",
        type: "focus-timer",
        size: "2x2",
        x: 6,
        y: 2,
        config: { titleHidden: true },
      });
    }
  });

  it("a v1 pomodoro tile opens as Focus timer too (HW-11, AC2)", () => {
    const v1 = {
      layout: {
        version: 1,
        pages: [
          {
            id: "home",
            widgets: [{ id: "p", type: "pomodoro", size: "S", x: 2, y: 0, config: {} }],
          },
        ],
      },
      updatedAt: "2026-07-08T00:00:00.000Z",
    } as unknown as StoredDashboardLayout;
    const widgets = resolveLoad(v1, null, NOW).layout.pages[0].widgets;
    expect(widgets.map((w) => [w.id, w.type, w.size, w.x, w.y])).toEqual([
      ["p", "focus-timer", "2x2", 2, 0],
    ]);
  });

  it("takes cloud when it's the only source", () => {
    const cloud = stored(layout([widget("a", 0, 0)]), "2026-07-01T00:00:00.000Z");
    expect(resolveLoad(null, cloud, NOW).origin).toBe("cloud");
  });

  it("takes cache when it's the only source (offline)", () => {
    const cache = stored(layout([widget("a", 0, 0)]), "2026-07-01T00:00:00.000Z");
    expect(resolveLoad(cache, null, NOW).origin).toBe("cache");
  });

  it("cloud-newer wins", () => {
    const cache = stored(layout([widget("a", 0, 0)]), "2026-07-01T00:00:00.000Z");
    const cloud = stored(layout([widget("b", 2, 0)]), "2026-07-05T00:00:00.000Z");
    const r = resolveLoad(cache, cloud, NOW);
    expect(r.origin).toBe("cloud");
    expect(r.layout.pages[0].widgets[0].id).toBe("b");
  });

  it("cache-newer wins (offline edits not yet pushed)", () => {
    const cache = stored(layout([widget("a", 0, 0)]), "2026-07-08T00:00:00.000Z");
    const cloud = stored(layout([widget("b", 2, 0)]), "2026-07-05T00:00:00.000Z");
    const r = resolveLoad(cache, cloud, NOW);
    expect(r.origin).toBe("cache");
    expect(r.layout.pages[0].widgets[0].id).toBe("a");
  });

  it("a newer v1 cache never beats a v2 row (an old build's empty-Home save, HW-1)", () => {
    const v1Cache = {
      layout: {
        version: 1,
        pages: [
          { id: "home", widgets: [{ id: "k", type: "clock", size: "S", x: 0, y: 0, config: {} }] },
        ],
      },
      updatedAt: "2026-07-08T00:00:00.000Z",
    } as unknown as StoredDashboardLayout;
    const cloud = stored(layout([widget("b", 2, 0)]), "2026-07-05T00:00:00.000Z");
    const r = resolveLoad(v1Cache, cloud, NOW);
    expect(r.origin).toBe("cloud");
    expect(r.layout.pages[0].widgets.map((w) => w.id)).toEqual(["b"]);
    // Without a v2 row, a newer v1 cache still wins as before.
    expect(resolveLoad(v1Cache, null, NOW).origin).toBe("cache");
  });

  it("sanitizes a corrupt winning blob into a legal grid (AC11)", () => {
    // Two overlapping + one out-of-bounds + one unknown-type widget.
    const corrupt = {
      version: 2,
      pages: [
        {
          id: "home",
          widgets: [
            { id: "a", type: "tasks", size: "4x4", x: 0, y: 0, config: {} },
            { id: "b", type: "tasks", size: "4x4", x: 0, y: 0, config: {} }, // overlaps a
            { id: "c", type: "clock", size: "2x2", x: 99, y: 99, config: {} }, // out of bounds
            { id: "d", type: "not-a-real-widget", size: "2x2", x: 0, y: 0, config: {} }, // dropped
          ],
        },
      ],
    } as unknown as DashboardLayout;
    const r = resolveLoad(stored(corrupt, "2026-07-09T00:00:00.000Z"), null, NOW);
    const widgets = r.layout.pages[0].widgets;
    // Unknown type dropped; the rest placed legally (in-bounds, no overlaps).
    expect(widgets.find((w) => w.id === "d")).toBeUndefined();
    for (const w of widgets) {
      expect(w.x).toBeGreaterThanOrEqual(0);
      expect(w.y).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("createLayoutRepo", () => {
  const now = () => "2026-07-09T12:00:00.000Z";

  it("first run seeds the default and caches it", async () => {
    const { runtime, ls } = fakeRuntime();
    const repo = createLayoutRepo(runtime, { now, debounceMs: 0 });
    const loaded = await repo.load("w1");
    expect(loaded.origin).toBe("seed");
    // The seed was written back to the cache under the workspace key.
    expect(ls.get("dashboard:w1")).toBeTruthy();
  });

  it("the device's cached copy opens a calendar tile as Today too (HW-12)", async () => {
    const { runtime, ls } = fakeRuntime();
    ls.set(
      "dashboard:w1",
      stored(
        {
          version: 2,
          pages: [
            {
              id: "home",
              widgets: [{ id: "cal", type: "calendar", size: "2x2", x: 2, y: 2, config: {} }],
            },
          ],
        } as unknown as DashboardLayout,
        "2026-07-01T00:00:00.000Z",
      ),
    );
    const repo = createLayoutRepo(runtime, { now, debounceMs: 0 });
    const local = await repo.readLocal("w1");
    expect(local?.pages[0].widgets.map((w) => [w.type, w.size, w.x, w.y])).toEqual([
      ["today", "2x2", 2, 2],
    ]);
  });

  it("the device's cached copy opens a pomodoro tile as Focus timer too (HW-11)", async () => {
    const { runtime, ls } = fakeRuntime();
    ls.set(
      "dashboard:w1",
      stored(
        {
          version: 2,
          pages: [
            {
              id: "home",
              widgets: [{ id: "p", type: "pomodoro", size: "2x2", x: 0, y: 2, config: {} }],
            },
          ],
        } as unknown as DashboardLayout,
        "2026-07-01T00:00:00.000Z",
      ),
    );
    const repo = createLayoutRepo(runtime, { now, debounceMs: 0 });
    const local = await repo.readLocal("w1");
    expect(local?.pages[0].widgets.map((w) => [w.type, w.size, w.x, w.y])).toEqual([
      ["focus-timer", "2x2", 0, 2],
    ]);
  });

  it("save writes the cache immediately and (debounce 0) pushes cloud", async () => {
    const { runtime, cloud, ls } = fakeRuntime();
    const repo = createLayoutRepo(runtime, { now, debounceMs: 0 });
    await repo.save("w1", layout([widget("a", 0, 0)]));
    expect((ls.get("dashboard:w1") as StoredDashboardLayout).layout.pages[0].widgets[0].id).toBe(
      "a",
    );
    expect(cloud.saveCount).toBe(1);
    expect(cloud.row?.layout.pages[0].widgets[0].id).toBe("a");
  });

  it("a failed cloud upsert keeps local truth (reloads from cache)", async () => {
    const { runtime, cloud } = fakeRuntime({ throwSave: true });
    const repo = createLayoutRepo(runtime, { now, debounceMs: 0 });
    await repo.save("w1", layout([widget("z", 4, 0)]));
    expect(cloud.saveCount).toBe(1); // it tried
    expect(cloud.row).toBeNull(); // …and failed — nothing landed in cloud
    // But the cache holds it, so a reload returns the local truth, not a re-seed.
    const loaded = await repo.load("w1");
    expect(loaded.origin).toBe("cache");
    expect(loaded.layout.pages[0].widgets[0].id).toBe("z");
  });

  it("a load NEVER writes to the cloud, even when the local cache leads (DF-12)", async () => {
    const { runtime, cloud } = fakeRuntime();
    const repo = createLayoutRepo(runtime, { now, debounceMs: 0 });
    // A local cache newer than an older cloud row = an offline edit whose flush
    // was cut off. The load must serve it locally but issue NO upsert — the read
    // path is not allowed to write (the boot fetch-storm write-on-read). The edit
    // rides up on the next `save`, not on read.
    await runtime.localStore.set(
      "dashboard",
      "w1",
      stored(layout([widget("x", 0, 0)]), "2026-07-09T13:00:00.000Z"),
    );
    cloud.row = stored(layout([widget("y", 2, 0)]), "2026-07-01T00:00:00.000Z");
    const before = cloud.saveCount;
    const loaded = await repo.load("w1");
    expect(loaded.origin).toBe("cache");
    expect(loaded.layout.pages[0].widgets[0].id).toBe("x"); // local truth served
    expect(cloud.saveCount).toBe(before); // …but no write during the read
    expect(cloud.row?.layout.pages[0].widgets[0].id).toBe("y"); // cloud untouched
  });

  it("a cloud read error degrades to the local cache (offline)", async () => {
    const { runtime } = fakeRuntime({ throwGet: true });
    const repo = createLayoutRepo(runtime, { now, debounceMs: 0 });
    await repo.save("w1", layout([widget("k", 0, 0)]));
    const loaded = await repo.load("w1"); // cloud.get throws → cache wins
    expect(loaded.origin).toBe("cache");
    expect(loaded.layout.pages[0].widgets[0].id).toBe("k");
  });

  it("a failed cloud read with no cache shows a placeholder: not cached, edits stay local", async () => {
    const { runtime, cloud, ls } = fakeRuntime({ throwGet: true });
    const repo = createLayoutRepo(runtime, { now, debounceMs: 0 });
    const loaded = await repo.load("w1");
    expect(loaded.origin).toBe("seed");
    expect(ls.get("dashboard:w1")).toBeUndefined(); // the placeholder is never cached
    await repo.save("w1", layout([widget("p", 0, 0)]));
    expect(cloud.saveCount).toBe(0); // an edit of the placeholder never reaches the cloud
    // Back online and the account really has no row: the local edit is kept.
    cloud.throwGet = false;
    const again = await repo.load("w1");
    expect(again.origin).toBe("cache");
    expect(again.layout.pages[0].widgets[0].id).toBe("p");
    expect(again.updatedAt).toBe(now()); // confirmed: re-stamped, no longer a placeholder
    // Confirmed now, so the next edit pushes as usual.
    await repo.save("w1", layout([widget("q", 0, 0)]));
    expect(cloud.row?.layout.pages[0].widgets[0].id).toBe("q");
  });

  it("a placeholder edit stays unconfirmed across a remount, so the real layout still wins", async () => {
    const real = stored(layout([widget("real", 0, 0)]), "2026-07-01T00:00:00.000Z");
    const { runtime, cloud } = fakeRuntime({ cloud: real, throwGet: true });
    // Mount 1: failed read, edit the placeholder.
    const first = createLayoutRepo(runtime, { now, debounceMs: 0 });
    await first.load("w1");
    await first.save("w1", layout([widget("p1", 0, 0)]));
    // Mount 2 (a new repo on the same device store): the read fails again.
    const second = createLayoutRepo(runtime, { now, debounceMs: 0 });
    const loaded = await second.load("w1");
    expect(loaded.layout.pages[0].widgets[0].id).toBe("p1");
    await second.save("w1", layout([widget("p2", 0, 0)]));
    expect(cloud.saveCount).toBe(0); // never pushed over the real row
    // Back online: the account's real layout wins.
    cloud.throwGet = false;
    const third = createLayoutRepo(runtime, { now, debounceMs: 0 });
    const back = await third.load("w1");
    expect(back.origin).toBe("cloud");
    expect(back.layout.pages[0].widgets[0].id).toBe("real");
  });
});
