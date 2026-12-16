// DB-5 AC2 + AC8 — the widget catalog declares valid sizes/default config for
// every type, and the gallery filter hides permission-"none" + platform-
// unavailable types (while keeping an existing instance renderable elsewhere).

import { describe, expect, it } from "@rstest/core";

import type { RuntimeCapabilities } from "@/lib/runtime.types";

import { fitAllowedSizes } from "../engine/grid-engine";
import { WIDGET_SIZES, WIDGET_TYPES } from "../engine/types";
import {
  allowedSizesFor,
  defaultSizeFor,
  galleryTypes,
  isTypeAvailable,
  type LanePermissions,
  permissionFor,
  retireReplacedKinds,
  shownOnHome,
  WIDGET_CATALOG,
  widgetLink,
} from "./catalog";

const ALL_EDIT: LanePermissions = { tasks: "edit", notes: "edit" };
const DESKTOP_CAPS: RuntimeCapabilities = {
  isDesktop: true,
  isWeb: false,
  hasEmail: true,
  hasTimeTracking: true,
  hasCalendarOAuth: true,
  hasLocalMnemonic: true,
  hasOfflineMode: true,
};
const WEB_CAPS: RuntimeCapabilities = {
  isDesktop: false,
  isWeb: true,
  hasEmail: false,
  hasTimeTracking: false,
  hasCalendarOAuth: true,
  hasLocalMnemonic: false,
  hasOfflineMode: false,
};

describe("widget catalog declarations (AC2)", () => {
  it("has an entry for every widget type", () => {
    expect(Object.keys(WIDGET_CATALOG).sort()).toEqual([...WIDGET_TYPES].sort());
  });

  it("every type declares ≥1 size and a defaultSize within its sizes", () => {
    for (const type of WIDGET_TYPES) {
      const meta = WIDGET_CATALOG[type];
      expect(meta.sizes.length).toBeGreaterThan(0);
      expect(meta.sizes).toContain(meta.defaultSize);
      expect(defaultSizeFor(type)).toBe(meta.defaultSize);
      expect(allowedSizesFor(type)).toBe(meta.sizes);
    }
  });

  it("only uses the six sizes", () => {
    for (const type of WIDGET_TYPES) {
      for (const size of WIDGET_CATALOG[type].sizes) {
        expect(WIDGET_SIZES).toContain(size);
      }
    }
  });

  it("every type has an object default config (opaque to the engine)", () => {
    for (const type of WIDGET_TYPES) {
      expect(typeof WIDGET_CATALOG[type].defaultConfig).toBe("object");
      expect(WIDGET_CATALOG[type].defaultConfig).not.toBeNull();
    }
  });

  it("Today offers exactly the sizes the studio drew (HW-12, AC1)", () => {
    expect(WIDGET_CATALOG.today.sizes).toEqual(["2x2", "4x2", "8x2"]);
    expect(WIDGET_CATALOG.today.drawsOwnTitle).toBe(true);
  });

  it("Focus timer offers exactly the sizes the studio drew and replaces Pomodoro (HW-11, AC1)", () => {
    expect(WIDGET_CATALOG["focus-timer"].sizes).toEqual(["1x1", "2x1", "2x2"]);
    expect(WIDGET_CATALOG["focus-timer"].drawsOwnTitle).toBe(true);
    expect(WIDGET_CATALOG.pomodoro.replacedBy).toBe("focus-timer");
    const gallery = galleryTypes(ALL_EDIT, DESKTOP_CAPS);
    expect(gallery).toContain("focus-timer");
    expect(gallery).not.toContain("pomodoro");
  });

  it("Deadlines offers exactly the sizes the studio drew, in the Tasks lane (HW-14, AC1)", () => {
    expect(WIDGET_CATALOG.deadlines.sizes).toEqual(["1x1", "2x1", "2x2"]);
    expect(WIDGET_CATALOG.deadlines.drawsOwnTitle).toBe(true);
    expect(WIDGET_CATALOG.deadlines.permissionModule).toBe("tasks");
    expect(WIDGET_CATALOG.deadlines.openRoute).toBe("/tasks");
    expect(WIDGET_CATALOG.deadlines.replacedBy).toBeUndefined();
    expect(galleryTypes(ALL_EDIT, DESKTOP_CAPS)).toContain("deadlines");
  });

  it("On my plate offers exactly the sizes the studio drew, in the Tasks lane, open to Chat-only people (HW-21, AC1)", () => {
    expect(WIDGET_CATALOG["on-my-plate"].sizes).toEqual(["2x1", "2x2", "4x2"]);
    expect(WIDGET_CATALOG["on-my-plate"].drawsOwnTitle).toBe(true);
    expect(WIDGET_CATALOG["on-my-plate"].moduleLabel).toBe("Tasks");
    // It reads Tasks and Chat: no one module's access gates the whole tile.
    expect(WIDGET_CATALOG["on-my-plate"].permissionModule).toBeUndefined();
    expect(WIDGET_CATALOG["on-my-plate"].openRoute).toBe("/tasks");
    expect(WIDGET_CATALOG["on-my-plate"].replacedBy).toBeUndefined();
    expect(galleryTypes(ALL_EDIT, DESKTOP_CAPS)).toContain("on-my-plate");
  });

  it("Waiting on offers exactly the sizes the studio drew, in the Tasks lane (HW-20, AC1)", () => {
    expect(WIDGET_CATALOG["waiting-on"].sizes).toEqual(["2x1", "2x2", "4x2"]);
    expect(WIDGET_CATALOG["waiting-on"].drawsOwnTitle).toBe(true);
    expect(WIDGET_CATALOG["waiting-on"].permissionModule).toBe("tasks");
    expect(WIDGET_CATALOG["waiting-on"].openRoute).toBe("/tasks");
    expect(WIDGET_CATALOG["waiting-on"].replacedBy).toBeUndefined();
    expect(galleryTypes(ALL_EDIT, DESKTOP_CAPS)).toContain("waiting-on");
  });

  it("Inbox offers exactly the sizes the studio drew and replaces the old email tile (HW-18, AC1, AC2)", () => {
    expect(WIDGET_CATALOG.inbox.sizes).toEqual(["4x2", "4x4"]);
    expect(WIDGET_CATALOG.inbox.defaultSize).toBe("4x2");
    expect(WIDGET_CATALOG.inbox.drawsOwnTitle).toBe(true);
    expect(WIDGET_CATALOG.inbox.openRoute).toBe("/email");
    expect(WIDGET_CATALOG.email.replacedBy).toBe("inbox");
    const gallery = galleryTypes(ALL_EDIT, DESKTOP_CAPS);
    expect(gallery).toContain("inbox");
    expect(gallery).not.toContain("email");
    // On the web the tile draws Mail's web state ("Mail lives on your Mac"), so
    // the platform gate never replaces it with a placeholder.
    expect(isTypeAvailable("inbox", WEB_CAPS)).toBe(true);
  });

  it("a saved email tile opens as Inbox in the same place and size (HW-18, AC2)", () => {
    const layout = retireReplacedKinds({
      version: 2,
      pages: [
        {
          id: "home",
          widgets: [
            { id: "w-mail", type: "email", size: "4x4", x: 4, y: 0, config: {} },
            { id: "w-clock", type: "clock", size: "2x2", x: 0, y: 0, config: {} },
          ],
        },
      ],
    });
    expect(layout.pages[0]!.widgets).toEqual([
      { id: "w-mail", type: "inbox", size: "4x4", x: 4, y: 0, config: {} },
      { id: "w-clock", type: "clock", size: "2x2", x: 0, y: 0, config: {} },
    ]);
  });

  it("Up next offers exactly the sizes the studio drew, under Calendar (HW-13, AC1)", () => {
    expect(WIDGET_CATALOG["up-next"].sizes).toEqual(["1x1", "2x1"]);
    expect(WIDGET_CATALOG["up-next"].drawsOwnTitle).toBe(true);
    expect(WIDGET_CATALOG["up-next"].moduleLabel).toBe("Calendar");
    expect(WIDGET_CATALOG["up-next"].openRoute).toBe("/calendar");
    expect(WIDGET_CATALOG["up-next"].replacedBy).toBeUndefined();
    expect(galleryTypes(ALL_EDIT, DESKTOP_CAPS)).toContain("up-next");
  });

  it("Needs attention and Reconnect merge into one People to reach (HW-22, AC2)", () => {
    expect(WIDGET_CATALOG["needs-attention"].replacedBy).toBe("people-to-reach");
    expect(WIDGET_CATALOG.reconnect.replacedBy).toBe("people-to-reach");
    const gallery = galleryTypes(ALL_EDIT, DESKTOP_CAPS);
    expect(gallery).toContain("people-to-reach");
    expect(gallery).not.toContain("needs-attention");
    expect(gallery).not.toContain("reconnect");
    const layout = retireReplacedKinds({
      version: 2,
      pages: [
        {
          id: "home",
          widgets: [
            // A saved 4×2 takes the nearest offered size in place (2×2), its other cells freed.
            { id: "w-needs", type: "needs-attention", size: "4x2", x: 0, y: 0, config: {} },
            { id: "w-re", type: "reconnect", size: "2x2", x: 4, y: 0, config: {} },
            { id: "w-clock", type: "clock", size: "2x2", x: 6, y: 0, config: {} },
          ],
        },
        {
          id: "two",
          widgets: [{ id: "w-re2", type: "reconnect", size: "2x2", x: 0, y: 2, config: {} }],
        },
      ],
    });
    expect(layout.pages[0]!.widgets).toEqual([
      { id: "w-needs", type: "people-to-reach", size: "2x2", x: 0, y: 0, config: {} },
      { id: "w-clock", type: "clock", size: "2x2", x: 6, y: 0, config: {} },
    ]);
    // Alone on its page, a Reconnect tile becomes People to reach too.
    expect(layout.pages[1]!.widgets).toEqual([
      { id: "w-re2", type: "people-to-reach", size: "2x2", x: 0, y: 2, config: {} },
    ]);
  });

  it("Time offers the sizes the studio drew and replaces the old time tile, in place (HW-43, AC1, AC2)", () => {
    expect(WIDGET_CATALOG.time.sizes).toEqual(["1x1", "2x1", "2x2"]);
    expect(WIDGET_CATALOG.time.drawsOwnTitle).toBe(true);
    expect(WIDGET_CATALOG.time.permissionModule).toBe("tasks");
    expect(WIDGET_CATALOG.time.openRoute).toBe("/tasks");
    expect(WIDGET_CATALOG.timetracking.replacedBy).toBe("time");
    const gallery = galleryTypes(ALL_EDIT, DESKTOP_CAPS);
    expect(gallery).toContain("time");
    expect(gallery).not.toContain("timetracking");
    const layout = retireReplacedKinds({
      version: 2,
      pages: [
        {
          id: "home",
          widgets: [
            // A saved 4×2 and 4×4 take the nearest offered size in place (2×2), their other cells freed.
            { id: "w-time", type: "timetracking", size: "4x2", x: 0, y: 0, config: {} },
            { id: "w-clock", type: "clock", size: "2x2", x: 6, y: 0, config: {} },
          ],
        },
        {
          id: "two",
          widgets: [
            { id: "w-time2", type: "timetracking", size: "4x4", x: 4, y: 0, config: {} },
            { id: "w-time3", type: "timetracking", size: "2x2", x: 0, y: 2, config: {} },
          ],
        },
      ],
    });
    expect(layout.pages[0]!.widgets).toEqual([
      { id: "w-time", type: "time", size: "2x2", x: 0, y: 0, config: {} },
      { id: "w-clock", type: "clock", size: "2x2", x: 6, y: 0, config: {} },
    ]);
    // A second tile of the old kind becomes a second Time tile (no merge).
    expect(layout.pages[1]!.widgets).toEqual([
      { id: "w-time2", type: "time", size: "2x2", x: 4, y: 0, config: {} },
      { id: "w-time3", type: "time", size: "2x2", x: 0, y: 2, config: {} },
    ]);
  });

  it("Catch up offers the sizes the studio drew and replaces chat, in place (HW-25, AC1, AC2)", () => {
    expect(WIDGET_CATALOG["catch-up"].sizes).toEqual(["2x1", "2x2"]);
    expect(WIDGET_CATALOG["catch-up"].drawsOwnTitle).toBe(true);
    // The title and ⌘-click open Catch up, not plain Chat.
    expect(WIDGET_CATALOG["catch-up"].openSearch).toEqual({ view: "catchup" });
    expect(WIDGET_CATALOG.chat.replacedBy).toBe("catch-up");
    const gallery = galleryTypes(ALL_EDIT, DESKTOP_CAPS);
    expect(gallery).toContain("catch-up");
    expect(gallery).not.toContain("chat");
    const layout = retireReplacedKinds({
      version: 2,
      pages: [
        {
          id: "home",
          widgets: [
            // A saved 4×2 takes the nearest offered size in place (2×2), its other cells freed.
            { id: "w-chat", type: "chat", size: "4x2", x: 0, y: 0, config: {} },
            { id: "w-clock", type: "clock", size: "2x2", x: 6, y: 0, config: {} },
          ],
        },
      ],
    });
    expect(layout.pages[0]!.widgets).toEqual([
      { id: "w-chat", type: "catch-up", size: "2x2", x: 0, y: 0, config: {} },
      { id: "w-clock", type: "clock", size: "2x2", x: 6, y: 0, config: {} },
    ]);
  });

  it("Activity offers the sizes the studio drew and Recently linked folds into it (HW-35, AC1, AC2)", () => {
    expect(WIDGET_CATALOG.activity.sizes).toEqual(["2x2", "4x4"]);
    expect(WIDGET_CATALOG.activity.drawsOwnTitle).toBe(true);
    expect(WIDGET_CATALOG.activity.replacedBy).toBeUndefined();
    expect(WIDGET_CATALOG["recently-linked"].replacedBy).toBe("activity");
    const gallery = galleryTypes(ALL_EDIT, DESKTOP_CAPS);
    expect(gallery).toContain("activity");
    expect(gallery).not.toContain("recently-linked");
    const layout = retireReplacedKinds({
      version: 2,
      pages: [
        {
          // Both on one page: the Activity tile stays, the other's cells are freed.
          id: "home",
          widgets: [
            { id: "w-linked", type: "recently-linked", size: "2x2", x: 0, y: 0, config: {} },
            { id: "w-act", type: "activity", size: "4x4", x: 4, y: 0, config: {} },
          ],
        },
        {
          // Alone, a saved 4×2 takes the nearest offered size in place (2×2).
          id: "two",
          widgets: [{ id: "w-l2", type: "recently-linked", size: "4x2", x: 0, y: 0, config: {} }],
        },
        {
          // Two Activity tiles and no Recently linked: untouched.
          id: "three",
          widgets: [
            { id: "w-a1", type: "activity", size: "2x2", x: 0, y: 0, config: {} },
            { id: "w-a2", type: "activity", size: "2x2", x: 2, y: 0, config: {} },
          ],
        },
      ],
    });
    expect(layout.pages[0]!.widgets).toEqual([
      { id: "w-act", type: "activity", size: "4x4", x: 4, y: 0, config: {} },
    ]);
    expect(layout.pages[1]!.widgets).toEqual([
      { id: "w-l2", type: "activity", size: "2x2", x: 0, y: 0, config: {} },
    ]);
    expect(layout.pages[2]!.widgets.map((w) => w.id)).toEqual(["w-a1", "w-a2"]);
  });

  it("only Activity merges with an old kind: a page with chat and Catch up keeps both (HW-35)", () => {
    const layout = retireReplacedKinds({
      version: 2,
      pages: [
        {
          id: "home",
          widgets: [
            { id: "w-chat", type: "chat", size: "2x2", x: 0, y: 0, config: {} },
            { id: "w-cu", type: "catch-up", size: "2x2", x: 2, y: 0, config: {} },
          ],
        },
      ],
    });
    expect(layout.pages[0]!.widgets.map((w) => [w.id, w.type])).toEqual([
      ["w-chat", "catch-up"],
      ["w-cu", "catch-up"],
    ]);
  });

  it("a load with nothing to replace keeps the same layout object (HW-35)", () => {
    const before = {
      version: 2 as const,
      pages: [
        {
          id: "home",
          widgets: [
            {
              id: "w-act",
              type: "activity" as const,
              size: "2x2" as const,
              x: 0,
              y: 0,
              config: {},
            },
          ],
        },
      ],
    };
    expect(retireReplacedKinds(before)).toBe(before);
  });

  it("Getting started offers 2×1 and 2×2, draws its own title and is in the gallery (HW-47)", () => {
    expect(WIDGET_CATALOG["getting-started"].sizes).toEqual(["2x1", "2x2"]);
    expect(WIDGET_CATALOG["getting-started"].drawsOwnTitle).toBe(true);
    expect(WIDGET_CATALOG["getting-started"].replacedBy).toBeUndefined();
    expect(galleryTypes(ALL_EDIT, DESKTOP_CAPS)).toContain("getting-started");
  });

  it("Agenda offers 2×2 and 4×4, draws its own title, opens Calendar and replaces nothing (HW-51)", () => {
    const meta = WIDGET_CATALOG.agenda;
    expect(meta.sizes).toEqual(["2x2", "4x4"]);
    expect(meta.defaultSize).toBe("2x2");
    expect(meta.drawsOwnTitle).toBe(true);
    expect(meta.moduleLabel).toBe("Calendar");
    expect(meta.openRoute).toBe("/calendar");
    expect(meta.replacedBy).toBeUndefined();
    expect(Object.values(WIDGET_CATALOG).some((m) => m.replacedBy === "agenda")).toBe(false);
    expect(galleryTypes(ALL_EDIT, DESKTOP_CAPS)).toContain("agenda");
  });

  it("Project progress offers 1×1, 2×1 and 2×2, and its title opens the picked project (HW-48)", () => {
    const meta = WIDGET_CATALOG["project-progress"];
    expect(meta.sizes).toEqual(["1x1", "2x1", "2x2"]);
    expect(meta.drawsOwnTitle).toBe(true);
    expect(meta.permissionModule).toBe("tasks");
    expect(meta.replacedBy).toBeUndefined();
    expect(galleryTypes(ALL_EDIT, DESKTOP_CAPS)).toContain("project-progress");
    expect(widgetLink(meta, { projectId: "p1" })).toEqual({
      route: "/tasks",
      search: { place: "p1" },
      module: "Tasks",
    });
    expect(widgetLink(meta, {})?.route).toBe("/tasks");
  });

  it("Pinned note offers 2×2 and 4×4, replaces nothing, and its title opens the note (HW-53)", () => {
    const meta = WIDGET_CATALOG["pinned-note"];
    expect(meta.sizes).toEqual(["2x2", "4x4"]);
    expect(meta.drawsOwnTitle).toBe(true);
    expect(meta.permissionModule).toBe("notes");
    expect(meta.replacedBy).toBeUndefined();
    expect(galleryTypes(ALL_EDIT, DESKTOP_CAPS)).toContain("pinned-note");
    expect(widgetLink(meta, { noteId: "n1" })).toEqual({
      route: "/notes",
      search: { id: "n1" },
      module: "Notes",
    });
    expect(widgetLink(meta, {})?.route).toBe("/notes");
  });

  it("Recent notes offers the sizes the studio drew and replaces notes, in place (HW-36, AC1, AC2)", () => {
    expect(WIDGET_CATALOG["recent-notes"].sizes).toEqual(["2x1", "2x2"]);
    expect(WIDGET_CATALOG["recent-notes"].drawsOwnTitle).toBe(true);
    expect(WIDGET_CATALOG["recent-notes"].openRoute).toBe("/notes");
    expect(WIDGET_CATALOG.notes.replacedBy).toBe("recent-notes");
    const gallery = galleryTypes(ALL_EDIT, DESKTOP_CAPS);
    expect(gallery).toContain("recent-notes");
    expect(gallery).not.toContain("notes");
    const layout = retireReplacedKinds({
      version: 2,
      pages: [
        {
          id: "home",
          widgets: [
            // Saved 4×2 and 4×4 tiles take the nearest offered size in place (2×2).
            { id: "w-n1", type: "notes", size: "4x2", x: 0, y: 0, config: {} },
            { id: "w-n2", type: "notes", size: "4x4", x: 4, y: 0, config: {} },
          ],
        },
      ],
    });
    expect(layout.pages[0]!.widgets).toEqual([
      { id: "w-n1", type: "recent-notes", size: "2x2", x: 0, y: 0, config: {} },
      { id: "w-n2", type: "recent-notes", size: "2x2", x: 4, y: 0, config: {} },
    ]);
  });

  it("Hub offers every size from 1×1 to 4×4 and a saved Pinned tile becomes one, its pick kept (HW-30, AC1, AC2)", () => {
    expect(WIDGET_CATALOG.hub.sizes).toEqual(["1x1", "2x1", "2x2", "4x2", "4x4"]);
    expect(WIDGET_CATALOG.hub.drawsOwnTitle).toBe(true);
    expect(WIDGET_CATALOG.pinned.replacedBy).toBe("hub");
    const gallery = galleryTypes(ALL_EDIT, DESKTOP_CAPS);
    expect(gallery).toContain("hub");
    expect(gallery).not.toContain("pinned");
    const pick = { pinned: { type: "company", id: "co1", label: "Northwind", icon: null } };
    const layout = retireReplacedKinds({
      version: 2,
      pages: [
        {
          id: "home",
          widgets: [
            { id: "w-pin", type: "pinned", size: "4x2", x: 0, y: 0, config: pick },
            { id: "w-pin2", type: "pinned", size: "2x2", x: 4, y: 0, config: {} },
          ],
        },
      ],
    });
    expect(layout.pages[0]!.widgets).toEqual([
      { id: "w-pin", type: "hub", size: "4x2", x: 0, y: 0, config: pick },
      { id: "w-pin2", type: "hub", size: "2x2", x: 4, y: 0, config: {} },
    ]);
  });

  it("a replaced kind names its successor and leaves the gallery (HW-12)", () => {
    expect(WIDGET_CATALOG.calendar.replacedBy).toBe("today");
    const gallery = galleryTypes(ALL_EDIT, DESKTOP_CAPS);
    expect(gallery).toContain("today");
    expect(gallery).not.toContain("calendar");
    // A successor is never itself replaced, so a load converts in one step.
    for (const type of WIDGET_TYPES) {
      const next = WIDGET_CATALOG[type].replacedBy;
      if (next) expect(WIDGET_CATALOG[next].replacedBy).toBeUndefined();
    }
  });
});

describe("permission + capability gating (AC8)", () => {
  it("utility widgets with no lane are always writable", () => {
    const locked: LanePermissions = { tasks: "none", notes: "none" };
    expect(permissionFor("clock", locked)).toBe("edit");
    expect(permissionFor("countdown", locked)).toBe("edit");
  });

  it("tasks-lane widgets follow the tasks permission", () => {
    expect(permissionFor("focus", { tasks: "view", notes: "edit" })).toBe("view");
    expect(permissionFor("needs-attention", { tasks: "none", notes: "edit" })).toBe("none");
    expect(permissionFor("calendar", { tasks: "edit", notes: "none" })).toBe("edit");
  });

  it("Recent notes follows the notes permission", () => {
    expect(permissionFor("recent-notes", { tasks: "edit", notes: "view" })).toBe("view");
  });

  it("email is unavailable on web, available on desktop", () => {
    expect(isTypeAvailable("email", WEB_CAPS)).toBe(false);
    expect(isTypeAvailable("email", DESKTOP_CAPS)).toBe(true);
    expect(isTypeAvailable("focus", WEB_CAPS)).toBe(true);
  });

  it("the time widget reads task time, so it's on web too (TV-H1)", () => {
    expect(isTypeAvailable("timetracking", WEB_CAPS)).toBe(true);
    expect(permissionFor("timetracking", { tasks: "none", notes: "edit" })).toBe("none");
  });

  it("Team and Upcoming ride the Tasks lane (TV-H1)", () => {
    expect(permissionFor("team", { tasks: "view", notes: "none" })).toBe("view");
    expect(permissionFor("upcoming", { tasks: "none", notes: "edit" })).toBe("none");
    expect(galleryTypes({ tasks: "none", notes: "edit" }, WEB_CAPS)).not.toContain("team");
  });

  it("gallery hides a locked module's widgets (permission none)", () => {
    const noTasks: LanePermissions = { tasks: "none", notes: "edit" };
    const gallery = galleryTypes(noTasks, DESKTOP_CAPS);
    expect(gallery).not.toContain("focus");
    expect(gallery).not.toContain("needs-attention");
    expect(gallery).not.toContain("today");
    expect(gallery).toContain("recent-notes");
    expect(gallery).toContain("clock");
  });

  it("gallery hides platform-unavailable widgets (email on web)", () => {
    const gallery = galleryTypes(ALL_EDIT, WEB_CAPS);
    expect(gallery).not.toContain("email");
    expect(gallery).toContain("time");
    expect(gallery).toContain("focus");
  });

  it("gallery includes every type but the replaced ones when all lanes edit + all capabilities present", () => {
    expect(galleryTypes(ALL_EDIT, { ...DESKTOP_CAPS, anw: true }).sort()).toEqual(
      WIDGET_TYPES.filter((t) => !WIDGET_CATALOG[t].replacedBy).sort(),
    );
  });
});

describe("ANW-12: the Board widget (AC18, AC1)", () => {
  it("Board is offered only in ANW workspaces", () => {
    expect(galleryTypes(ALL_EDIT, DESKTOP_CAPS)).not.toContain("board");
    expect(galleryTypes(ALL_EDIT, { ...WEB_CAPS, anw: false })).not.toContain("board");
    expect(galleryTypes(ALL_EDIT, { ...DESKTOP_CAPS, anw: true })).toContain("board");
    expect(galleryTypes(ALL_EDIT, { ...WEB_CAPS, anw: true })).toContain("board");
    expect(isTypeAvailable("board", { ...WEB_CAPS, anw: false })).toBe(false);
    // ANW gates nothing else.
    expect(
      galleryTypes(ALL_EDIT, { ...DESKTOP_CAPS, anw: true }).filter((t) => t !== "board"),
    ).toEqual(galleryTypes(ALL_EDIT, DESKTOP_CAPS));
  });
});

describe("HW-24: Board at its drawn sizes (AC1, AC2)", () => {
  it("offers 2×2 and 4×2; a saved 4×4 Board opens as 4×2 in place", () => {
    expect(allowedSizesFor("board")).toEqual(["2x2", "4x2"]);
    expect(WIDGET_CATALOG.board.drawsOwnTitle).toBe(true);
    const layout = {
      version: 2 as const,
      pages: [
        {
          id: "p",
          widgets: [
            { id: "b", type: "board" as const, size: "4x4" as const, x: 4, y: 0, config: {} },
          ],
        },
      ],
    };
    const out = fitAllowedSizes(layout, allowedSizesFor);
    expect(out.pages[0]!.widgets[0]).toMatchObject({
      id: "b",
      type: "board",
      size: "4x2",
      x: 4,
      y: 0,
    });
  });
});

describe("HW-44: Soundspace and Habits at their drawn sizes (AC1, AC2)", () => {
  it("offer 2×1 and 2×2, default 2×2, and draw their own title", () => {
    for (const kind of ["soundspace", "habits"] as const) {
      expect(allowedSizesFor(kind)).toEqual(["2x1", "2x2"]);
      expect(WIDGET_CATALOG[kind].defaultSize).toBe("2x2");
      expect(WIDGET_CATALOG[kind].drawsOwnTitle).toBe(true);
    }
  });

  it("a saved 4×2 or 4×4 tile opens as 2×2 in place, its config kept", () => {
    const scene = { voices: [], master: 0.7 };
    const layout = {
      version: 2 as const,
      pages: [
        {
          id: "p",
          widgets: [
            {
              id: "s",
              type: "soundspace" as const,
              size: "4x2" as const,
              x: 0,
              y: 0,
              config: scene,
            },
            { id: "h", type: "habits" as const, size: "4x4" as const, x: 4, y: 0, config: {} },
          ],
        },
      ],
    };
    const out = fitAllowedSizes(layout, allowedSizesFor);
    expect(out.pages[0]!.widgets[0]).toMatchObject({
      id: "s",
      type: "soundspace",
      size: "2x2",
      x: 0,
      y: 0,
      config: scene,
    });
    expect(out.pages[0]!.widgets[1]).toMatchObject({ id: "h", type: "habits", size: "2x2", x: 4 });
  });
});

describe("agents gate (AC12)", () => {
  it("Board and Agent output pin are absent from the gallery and Home while agents are off", () => {
    const agentKinds = WIDGET_TYPES.filter((t) => WIDGET_CATALOG[t].needsAgents === true);
    // Board now; HW-26 sets the flag on the Agent output pin when it lands.
    expect(agentKinds).toContain("board");
    for (const kind of agentKinds) {
      expect(galleryTypes(ALL_EDIT, { ...DESKTOP_CAPS, anw: false })).not.toContain(kind);
      expect(galleryTypes(ALL_EDIT, { ...WEB_CAPS, anw: false })).not.toContain(kind);
      expect(galleryTypes(ALL_EDIT, { ...WEB_CAPS, anw: true })).toContain(kind);
      expect(shownOnHome(kind, false)).toBe(false);
      expect(shownOnHome(kind, true)).toBe(true);
    }
  });

  it("gates nothing else on Home, and a kind this client doesn't know stays", () => {
    const hidden = WIDGET_TYPES.filter((t) => !shownOnHome(t, false));
    expect(hidden).toEqual(WIDGET_TYPES.filter((t) => WIDGET_CATALOG[t].needsAgents === true));
    expect(shownOnHome("a-kind-from-a-newer-client", false)).toBe(true);
  });
});
