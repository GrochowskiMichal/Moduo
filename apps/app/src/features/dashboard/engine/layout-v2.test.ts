// HW-1 (AC2): layout v2. A saved v1 layout opens with the same widgets in the
// same places at the mapped sizes; a kind this client doesn't know survives load
// and save; `replaceKind` turns an old kind into its successor for the widget
// blocks (HW-10 onwards).

import { describe, expect, it } from "@rstest/core";

import type { ModuoRuntime, StoredDashboardLayout } from "@/lib/runtime.types";

import { createLayoutRepo } from "../data/layout-repo";
import {
  isKnownKind,
  isKnownScopeKind,
  isValidPlacement,
  replaceKind,
  sanitizeLayout,
} from "./grid-engine";
import type {
  DashboardLayout,
  UnknownWidgetKind,
  WidgetInstance,
  WidgetKind,
  WidgetSize,
} from "./types";

function w(
  id: string,
  type: WidgetKind,
  size: WidgetSize,
  x: number,
  y: number,
  config: Record<string, unknown> = {},
): WidgetInstance {
  return { id, type, size, x, y, config };
}

function onePage(widgets: WidgetInstance[]): DashboardLayout {
  return { version: 2, pages: [{ id: "home", widgets }] };
}

/** A kind only a newer client knows (made the way the sanitizer makes one). */
const FUTURE = "stocks-ticker" as WidgetKind;

/** In-memory localStore + one cloud row, counting cloud writes. */
function fakeRuntime(cloudRow: StoredDashboardLayout | null) {
  const ls = new Map<string, unknown>();
  const cloud = { row: cloudRow, saves: 0 };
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
        return cloud.row;
      },
      async save(input: { workspaceId: string; layout: DashboardLayout; updatedAt: string }) {
        cloud.saves += 1;
        cloud.row = { layout: input.layout, updatedAt: input.updatedAt };
      },
    },
  } as unknown as ModuoRuntime;
  return { runtime, cloud };
}

// Today's saved layout, exactly as v1 wrote it (sizes S/M/L/XL, version 1).
const V1_ROW = {
  version: 1,
  pages: [
    {
      id: "home",
      widgets: [
        { id: "w-tasks", type: "tasks", size: "L", x: 0, y: 0, config: { projectIds: ["p1"] } },
        { id: "w-cal", type: "calendar", size: "M", x: 4, y: 0, config: {} },
        { id: "w-qc", type: "quick-capture", size: "S", x: 4, y: 2, config: {} },
        { id: "w-clock", type: "clock", size: "S", x: 6, y: 2, config: { zones: ["UTC"] } },
      ],
    },
    {
      id: "second",
      name: "Clients",
      widgets: [{ id: "w-chat", type: "chat", size: "XL", x: 0, y: 2, config: {} }],
    },
  ],
};

describe("layout v2", () => {
  it("v1 opens as v2", () => {
    const out = sanitizeLayout(V1_ROW);
    expect(out.version).toBe(2);
    expect(out.pages.map((p) => p.id)).toEqual(["home", "second"]);
    expect(out.pages[1]!.name).toBe("Clients");
    expect(out.pages[0]!.widgets).toEqual([
      w("w-tasks", "tasks" as UnknownWidgetKind, "4x4", 0, 0, { projectIds: ["p1"] }),
      w("w-cal", "calendar", "4x2", 4, 0),
      w("w-qc", "quick-capture", "2x2", 4, 2),
      w("w-clock", "clock", "2x2", 6, 2, { zones: ["UTC"] }),
    ]);
    // A legal page keeps its places: the Wide stays on row 2, its gap above kept.
    expect(out.pages[1]!.widgets).toEqual([w("w-chat", "chat", "8x2", 0, 2)]);
    // Reading it again changes nothing.
    expect(sanitizeLayout(out)).toEqual(out);
  });

  it("v1 opens as v2 through the repo, and the load writes nothing to the cloud", async () => {
    const { runtime, cloud } = fakeRuntime({
      layout: V1_ROW as unknown as DashboardLayout,
      updatedAt: "2026-12-01T10:00:00.000Z",
    });
    const repo = createLayoutRepo(runtime, { debounceMs: 0 });
    const loaded = await repo.load("ws");
    expect(loaded.origin).toBe("cloud");
    expect(loaded.layout.version).toBe(2);
    // The saved Tasks tile opens as Focus (HW-10) and Calendar as Today (HW-12), in place;
    // Quick capture fits to 2×1 (HW-45).
    expect(loaded.layout.pages[0]!.widgets.map((x) => [x.id, x.type, x.size, x.x, x.y])).toEqual([
      ["w-tasks", "focus", "4x2", 0, 0],
      ["w-cal", "today", "4x2", 4, 0],
      ["w-qc", "quick-capture", "2x1", 4, 2],
      ["w-clock", "clock", "2x2", 6, 2],
    ]);
    await repo.flush();
    expect(cloud.saves).toBe(0);
    // The cloud row is still v1 until the first real save.
    expect((cloud.row!.layout as unknown as { version: number }).version).toBe(1);

    await repo.save("ws", loaded.layout);
    await repo.flush();
    expect(cloud.saves).toBe(1);
    expect(cloud.row?.layout.version).toBe(2);
  });

  it("carries a page's name, scope and when, and a widget's stack", () => {
    const out = sanitizeLayout({
      version: 2,
      pages: [
        {
          id: "acme",
          name: "Acme",
          scope: { kind: "client", id: "c1" },
          when: { days: "weekdays", from: "08:00" },
          widgets: [
            {
              id: "a",
              type: "focus",
              size: "2x2",
              x: 0,
              y: 0,
              config: {},
              stack: [{ id: "b", type: "notes" }, "junk"],
            },
          ],
        },
        // A scope kind a newer client saved is kept; one without an id is dropped.
        { id: "later", scope: { kind: "area", id: "x" }, widgets: [] },
        { id: "bad", scope: { kind: "client" }, widgets: [] },
      ],
    });
    expect(out.pages[0]).toMatchObject({
      name: "Acme",
      scope: { kind: "client", id: "c1" },
      when: { days: "weekdays", from: "08:00" },
    });
    expect(out.pages[0]!.widgets[0]!.stack).toEqual([{ id: "b", type: "notes" }]);
    expect(out.pages[1]!.scope).toEqual({ kind: "area", id: "x" });
    expect(isKnownScopeKind(out.pages[1]!.scope!.kind)).toBe(false);
    expect(out.pages[2]!.scope).toBeUndefined();
  });

  it("fields a newer client added to a page or a widget survive", () => {
    const out = sanitizeLayout({
      version: 2,
      pages: [
        {
          id: "p",
          wallpaper: "dusk",
          widgets: [{ id: "a", type: "clock", size: "2x2", x: 0, y: 0, config: {}, face: "serif" }],
        },
      ],
    });
    expect(out.pages[0]).toMatchObject({ wallpaper: "dusk" });
    expect(out.pages[0]!.widgets[0]).toMatchObject({ face: "serif", size: "2x2" });
    // A crafted `__proto__` key is neither carried nor made the prototype.
    const proto = sanitizeLayout(
      JSON.parse('{"version":2,"pages":[{"id":"p","__proto__":{"evil":1},"widgets":[]}]}'),
    );
    expect(Object.getPrototypeOf(proto.pages[0])).toBe(Object.prototype);
    expect(Object.prototype.hasOwnProperty.call(proto.pages[0], "__proto__")).toBe(false);
  });

  it("a newer client's object fields are copied, never aliased", () => {
    const raw = {
      version: 2,
      pages: [{ id: "p", extra: { a: [1] }, widgets: [] as unknown[] }],
    };
    const out = sanitizeLayout(raw);
    const extra = (out.pages[0] as unknown as { extra: { a: number[] } }).extra;
    expect(extra).toEqual({ a: [1] });
    expect(extra).not.toBe(raw.pages[0]!.extra);
    expect(extra.a).not.toBe(raw.pages[0]!.extra.a);
  });

  it("a size reads the same whatever the stored version says", () => {
    const tile = (size: string) => ({ id: "a", type: "focus", size, x: 0, y: 0, config: {} });
    // No version but v2 ids, and version 2 but v1 letters: both keep their widget.
    expect(
      sanitizeLayout({ pages: [{ id: "p", widgets: [tile("2x2")] }] }).pages[0]!.widgets,
    ).toEqual([w("a", "focus", "2x2", 0, 0)]);
    expect(
      sanitizeLayout({ version: 2, pages: [{ id: "p", widgets: [tile("L")] }] }).pages[0]!.widgets,
    ).toEqual([w("a", "focus", "4x4", 0, 0)]);
  });

  it("a v2 size this client doesn't have becomes the largest of its six inside that span", () => {
    const out = sanitizeLayout({
      version: 2,
      pages: [
        {
          id: "p",
          widgets: [
            { id: "a", type: "focus", size: "3x3", x: 0, y: 0, config: {} },
            { id: "b", type: "notes", size: "1x4", x: 7, y: 0, config: {} },
            { id: "c", type: "notes", size: "huge", x: 4, y: 0, config: {} },
          ],
        },
      ],
    });
    expect(out.pages[0]!.widgets.map((x) => [x.id, x.size])).toEqual([
      ["a", "2x2"],
      ["b", "1x1"],
    ]);
  });

  it("unknown kinds survive", async () => {
    const row = {
      version: 2,
      pages: [
        {
          id: "home",
          widgets: [
            { id: "known", type: "clock", size: "2x2", x: 0, y: 0, config: {} },
            { id: "new", type: "stocks-ticker", size: "4x2", x: 2, y: 0, config: { symbol: "X" } },
          ],
        },
      ],
    };
    const { runtime, cloud } = fakeRuntime({
      layout: row as unknown as DashboardLayout,
      updatedAt: "2026-12-14T10:00:00.000Z",
    });
    const repo = createLayoutRepo(runtime, { debounceMs: 0 });

    // Load: kept in place, at its own size, its config intact.
    const loaded = await repo.load("ws");
    const kept = loaded.layout.pages[0]!.widgets.find((x) => x.id === "new")!;
    expect(kept).toEqual(w("new", FUTURE, "4x2", 2, 0, { symbol: "X" }));
    expect(isKnownKind(kept.type)).toBe(false);

    // Save (an edit elsewhere on the page), then load again: still there.
    const edited: DashboardLayout = {
      ...loaded.layout,
      pages: [
        {
          ...loaded.layout.pages[0]!,
          widgets: loaded.layout.pages[0]!.widgets.map((x) =>
            x.id === "known" ? { ...x, config: { zones: ["UTC"] } } : x,
          ),
        },
      ],
    };
    await repo.save("ws", edited);
    await repo.flush();
    const stored = cloud.row!.layout.pages[0]!.widgets.find((x) => x.id === "new");
    expect(stored).toEqual(w("new", FUTURE, "4x2", 2, 0, { symbol: "X" }));

    const reloaded = await createLayoutRepo(runtime).load("ws");
    expect(reloaded.layout.pages[0]!.widgets.find((x) => x.id === "new")).toEqual(
      w("new", FUTURE, "4x2", 2, 0, { symbol: "X" }),
    );
  });
});

describe("a newer client's layout", () => {
  it("keeps its page and widget fields and its scope through load, save and reload", async () => {
    const row = {
      version: 2,
      pages: [
        {
          id: "home",
          wallpaper: "dusk",
          scope: { kind: "area", id: "a1", colour: "sea" },
          // A kind that offers 4×2 (Clock stopped at 2×2 in HW-40).
          widgets: [{ id: "c", type: "tasks", size: "2x2", x: 0, y: 0, config: {}, face: "serif" }],
        },
      ],
    };
    const { runtime, cloud } = fakeRuntime({
      layout: row as unknown as DashboardLayout,
      updatedAt: "2026-12-14T10:00:00.000Z",
    });
    const repo = createLayoutRepo(runtime, { debounceMs: 0 });
    const loaded = await repo.load("ws");
    const page = loaded.layout.pages[0]!;
    // An edit: resize the widget, then save.
    const edited: DashboardLayout = {
      ...loaded.layout,
      pages: [{ ...page, widgets: page.widgets.map((x) => ({ ...x, size: "4x2" as const })) }],
    };
    await repo.save("ws", edited);
    await repo.flush();
    const reloaded = await createLayoutRepo(runtime).load("ws");
    for (const out of [cloud.row!.layout, reloaded.layout]) {
      expect(out.pages[0]).toMatchObject({
        wallpaper: "dusk",
        scope: { kind: "area", id: "a1", colour: "sea" },
      });
      expect(out.pages[0]!.widgets[0]).toMatchObject({ id: "c", size: "4x2", face: "serif" });
    }
  });
});

describe("replace a kind", () => {
  it("keeps id, place and config, and takes the nearest offered size that fits in place", () => {
    const before = onePage([
      w("p", "pomodoro", "2x2", 0, 0, { minutes: 25 }),
      w("t", "focus", "4x2", 2, 0),
    ]);
    const out = replaceKind(before, "pomodoro", "clock", ["1x1", "2x1", "4x2"]);
    // 2×2 → Medium (2×1, one step away and smaller than Extra large); the freed row stays empty.
    expect(out.pages[0]!.widgets).toEqual([
      w("p", "clock", "2x1", 0, 0, { minutes: 25 }),
      w("t", "focus", "4x2", 2, 0),
    ]);
    // The gap survives the next load: nothing slides into the freed cells.
    expect(sanitizeLayout(out)).toEqual(out);
    // The input is untouched.
    expect(before.pages[0]!.widgets[0]!.type).toBe("pomodoro");
  });

  it("keeps the same size when the successor offers it", () => {
    const out = replaceKind(onePage([w("c", "calendar", "4x2", 4, 0)]), "calendar", "upcoming", [
      "2x2",
      "4x2",
      "4x4",
    ]);
    expect(out.pages[0]!.widgets).toEqual([w("c", "upcoming", "4x2", 4, 0)]);
  });

  it("grows into free cells when only bigger sizes are offered", () => {
    const out = replaceKind(onePage([w("a", "clock", "2x2", 0, 0)]), "clock", "notes", ["4x4"]);
    expect(out.pages[0]!.widgets).toEqual([w("a", "notes", "4x4", 0, 0)]);
  });

  it("moves to the first page with room when no offered size fits in place", () => {
    const before: DashboardLayout = {
      version: 2,
      pages: [
        {
          id: "one",
          widgets: [
            w("a", "pomodoro", "2x2", 0, 0),
            w("b", "focus", "2x2", 2, 0),
            w("c", "focus", "4x4", 4, 0),
            w("d", "focus", "4x2", 0, 2),
          ],
        },
        { id: "two", widgets: [w("e", "notes", "8x2", 0, 0)] },
      ],
    };
    // Extra large (nearest to Large) can't stand where it was; page one's only
    // gap is 2×2, so it goes to page two's free bottom half.
    const out = replaceKind(before, "pomodoro", "calendar", ["4x2", "4x4"]);
    expect(out.pages).toHaveLength(2);
    expect(out.pages[0]!.widgets.map((x) => x.id)).toEqual(["b", "c", "d"]);
    // Its old cells stay empty: nothing on page one moved.
    expect(out.pages[0]!.widgets.find((x) => x.id === "b")).toMatchObject({ x: 2, y: 0 });
    expect(out.pages[1]!.widgets).toEqual([
      w("e", "notes", "8x2", 0, 0),
      w("a", "calendar", "4x2", 0, 2),
    ]);
  });

  it("adds a page at the end when no page has room", () => {
    const before: DashboardLayout = {
      version: 2,
      pages: [
        { id: "home", widgets: [w("big", "focus", "4x4", 0, 0), w("x", "pomodoro", "4x4", 4, 0)] },
      ],
    };
    let n = 0;
    const out = replaceKind(before, "pomodoro", "calendar", ["8x2"], {
      newPageId: () => `new-${n++}`,
    });
    expect(out.pages.map((p) => p.id)).toEqual(["home", "new-0"]);
    expect(out.pages[0]!.widgets.map((x) => x.id)).toEqual(["big"]);
    expect(out.pages[1]!.widgets).toEqual([w("x", "calendar", "8x2", 0, 0)]);
    for (const page of out.pages) expect(isValidPlacement(page.widgets)).toBe(true);
  });

  it("two kinds merging into one keep the first tile and free the second", () => {
    const before = onePage([
      w("r", "reconnect", "2x2", 2, 0),
      w("n", "needs-attention", "2x2", 0, 0),
      w("t", "focus", "4x2", 4, 0),
    ]);
    const out = replaceKind(before, ["needs-attention", "reconnect"], "notes", ["2x2", "4x2"]);
    expect(out.pages[0]!.widgets).toEqual([
      w("n", "notes", "2x2", 0, 0),
      w("t", "focus", "4x2", 4, 0),
    ]);
  });

  it("merging keeps two tiles of one listed kind when the other kind isn't placed", () => {
    const before = onePage([
      w("n1", "needs-attention", "2x2", 0, 0),
      w("n2", "needs-attention", "2x2", 2, 0),
    ]);
    const out = replaceKind(before, ["needs-attention", "reconnect"], "notes", ["2x2"]);
    expect(out.pages[0]!.widgets).toEqual([
      w("n1", "notes", "2x2", 0, 0),
      w("n2", "notes", "2x2", 2, 0),
    ]);
  });

  it("merging one of one kind and two of the other keeps two tiles, the first in reading order", () => {
    const before = onePage([
      w("n", "needs-attention", "2x2", 0, 0),
      w("r1", "reconnect", "2x2", 2, 0),
      w("r2", "reconnect", "2x2", 4, 0),
    ]);
    const out = replaceKind(before, ["needs-attention", "reconnect"], "notes", ["2x2"]);
    expect(out.pages[0]!.widgets).toEqual([
      w("n", "notes", "2x2", 0, 0),
      w("r1", "notes", "2x2", 2, 0),
    ]);
  });

  it("a new page id already in use falls back to an unused one", () => {
    const before: DashboardLayout = {
      version: 2,
      pages: [
        { id: "home", widgets: [w("big", "focus", "4x4", 0, 0), w("x", "pomodoro", "4x4", 4, 0)] },
      ],
    };
    const out = replaceKind(before, "pomodoro", "calendar", ["8x2"], { newPageId: () => "home" });
    expect(out.pages.map((p) => p.id)).toEqual(["home", "page-1"]);
  });

  it("a layout without the kind comes back unchanged", () => {
    const before = onePage([w("t", "focus", "4x2", 0, 0)]);
    expect(replaceKind(before, "pomodoro", "clock", ["2x2"])).toBe(before);
  });

  it("leaves unknown kinds and other pages alone", () => {
    const before: DashboardLayout = {
      version: 2,
      pages: [
        { id: "a", widgets: [w("f", FUTURE, "2x2", 0, 0), w("p", "pomodoro", "2x2", 2, 0)] },
        { id: "b", widgets: [w("q", "pomodoro", "4x2", 0, 0)] },
      ],
    };
    const out = replaceKind(before, "pomodoro", "clock", ["2x2"]);
    expect(out.pages[0]!.widgets).toEqual([
      w("f", FUTURE, "2x2", 0, 0),
      w("p", "clock", "2x2", 2, 0),
    ]);
    // Both tiles of the old kind are replaced (one kind, no merge).
    expect(out.pages[1]!.widgets).toEqual([w("q", "clock", "2x2", 0, 0)]);
  });
});
