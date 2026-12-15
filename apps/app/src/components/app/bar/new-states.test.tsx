// SN-9 · New's states for Note, Event and Booking link (AC33; frames #new-viewonly,
// #new-offline): a type you can only view is greyed with the reason, offline a note still
// opens (it queues) while an event and a booking link say they need a connection, and each
// type's foot names what its keys do.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

const h = rs.hoisted(() => ({
  online: true,
  workspace: {
    selectedWorkspaceId: "w1",
    modulePermissions: { tasks: "edit", notes: "edit", calendar: "edit" } as Record<string, string>,
  },
}));

rs.mock("./new/use-online", () => ({ useOnline: () => h.online }));
rs.mock("../../../providers/workspace-provider", () => ({ useWorkspace: () => h.workspace }));
rs.mock("../../../features/notes/bar-type", () => ({
  NoteNewBody: () => <div data-testid="note-body" />,
}));
rs.mock("../../../features/calendar/bar-type", () => ({
  EventNewBody: () => <div data-testid="event-body" />,
  BookingNewBody: () => <div data-testid="booking-body" />,
}));

import type { NewFootHints } from "./hint-line";
import { NewBody } from "./new/new-body";
import type { BarModuleId, BarTab } from "./scope";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});

afterEach(() => {
  cleanup();
  h.online = true;
  h.workspace.modulePermissions = { tasks: "edit", notes: "edit", calendar: "edit" };
});

const TABS: BarTab[] = [
  { id: "home", n: 1, label: "Home", hidden: false },
  { id: "tasks", n: 2, label: "Tasks", hidden: false },
  { id: "notes", n: 3, label: "Notes", hidden: false },
  { id: "calendar", n: 4, label: "Calendar", hidden: false },
];

function renderNew(scope: BarModuleId, second = false) {
  let keys: Pick<NewFootHints, "enter" | "next" | "shift"> | undefined;
  let canAdd = false;
  render(
    <NewBody
      scope={scope}
      second={second}
      query=""
      onQuery={() => {}}
      tabs={TABS}
      tabsRow={null}
      numberLabel={(n) => `⌘${n}`}
      request={null}
      openId={1}
      onPick={() => {}}
      onClose={() => {}}
      registerEscape={() => {}}
      onLineFocus={() => {}}
      foot={(hints) => {
        keys = { enter: hints.enter, next: hints.next, shift: hints.shift };
        canAdd = hints.canAdd;
        return null;
      }}
    />,
  );
  return { keys: () => keys, canAdd: () => canAdd };
}

describe("New's own bodies", () => {
  it("opens Note, Event and Booking link on their own bodies, each foot naming its keys", () => {
    const note = renderNew("notes");
    screen.getByTestId("note-body");
    expect(note.keys()).toEqual({ enter: "Open in Notes", next: "Save, next", shift: "Body" });
    cleanup();
    const event = renderNew("calendar");
    screen.getByTestId("event-body");
    expect(event.keys()?.shift).toBe("Notes");
    cleanup();
    const booking = renderNew("calendar", true);
    screen.getByTestId("booking-body");
    expect(booking.keys()).toEqual({ enter: "Make link", next: "Make, next", shift: null });
    expect(booking.canAdd()).toBe(true);
  });
});

describe("view only (frame #new-viewonly)", () => {
  it("greys a note with the reason, and offers a task", () => {
    h.workspace.modulePermissions = { tasks: "edit", notes: "view", calendar: "edit" };
    const note = renderNew("notes");
    expect(screen.queryByTestId("note-body")).toBeNull();
    screen.getByText("View only in Notes. Ask an owner for edit access, or press ⌘2 for a task.");
    expect(note.canAdd()).toBe(false);
  });

  it("greys a booking link with Calendar's rights (the Tasks lane until Calendar has one)", () => {
    h.workspace.modulePermissions = { tasks: "view", notes: "edit", calendar: "view" };
    renderNew("calendar", true);
    expect(screen.queryByTestId("booking-body")).toBeNull();
    screen.getByText(/^View only in Calendar\./);
  });
});

describe("offline (frame #new-offline)", () => {
  it("still opens a note: it waits on this device", () => {
    h.online = false;
    renderNew("notes");
    screen.getByTestId("note-body");
  });

  it("says an event needs a connection", () => {
    h.online = false;
    const event = renderNew("calendar");
    expect(screen.queryByTestId("event-body")).toBeNull();
    screen.getByText(/^Needs a connection\./);
    expect(event.canAdd()).toBe(false);
  });

  it("says a booking link needs a connection", () => {
    h.online = false;
    renderNew("calendar", true);
    expect(screen.queryByTestId("booking-body")).toBeNull();
    screen.getByText(/^Needs a connection\./);
  });
});
