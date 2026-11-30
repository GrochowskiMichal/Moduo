// SF-8 (AC18): a module behind a flag that is off has no capture type. An
// opener that asks for it gets the first type instead, and ⌘ + its number
// does nothing; with the flag on it opens as asked.
import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render, screen } from "@testing-library/react";
import { CheckSquare, FileText } from "lucide-react";

import type { CaptureBodyProps, CaptureTypeDef } from "../../lib/capture-registry";
import * as actualConstants from "./app-chrome-constants" with { rstest: "importActual" };

const h = rs.hoisted(() => ({ notesHidden: true }));

rs.mock("../../providers/workspace-provider", () => ({
  useWorkspace: () => ({
    modulePermissions: {
      notes: "edit",
      tasks: "edit",
      calendar: "edit",
      contacts: "edit",
      chat: "edit",
    },
  }),
}));
// Notes stands in for a flagged module: its tab and its type are hidden while h.notesHidden.
rs.mock("./app-chrome-constants", () => ({
  ...actualConstants,
  moduleHiddenByFlag: (module: string) => h.notesHidden && module === "notes",
  visibleModuleNavItems: (perms: never) =>
    actualConstants
      .visibleModuleNavItems(perms)
      .filter((t) => !(h.notesHidden && t.module === "notes")),
}));

import { CaptureShell, dispatchOpenCapture } from "./capture-shell";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  cleanup();
  h.notesHidden = true;
});

const body = (label: string) =>
  function Body({ draft, onDraftChange }: CaptureBodyProps) {
    return (
      <input
        aria-label={`${label} title`}
        value={draft}
        onChange={(e) => onDraftChange(e.target.value)}
      />
    );
  };
const TASK: CaptureTypeDef = {
  type: "task",
  module: "tasks",
  label: "Task",
  icon: CheckSquare,
  destination: "Inbox",
  canWrite: () => true,
  Body: body("Task"),
};
const NOTE: CaptureTypeDef = {
  type: "note",
  module: "notes",
  label: "Note",
  icon: FileText,
  destination: "Notes",
  canWrite: () => true,
  Body: body("Note"),
};

async function openAs(type: string) {
  await act(async () => {
    dispatchOpenCapture({ type } as never);
    await new Promise((r) => setTimeout(r, 0));
  });
}

const chipName = () =>
  screen.getByRole("button", { name: /^Capture type: / }).getAttribute("aria-label");

describe("a flagged-off module's capture type", () => {
  it("opens as the first type when an opener asks for the hidden one", async () => {
    render(<CaptureShell types={[TASK, NOTE]} />);
    await openAs("note");
    expect(chipName()).toBe("Capture type: Task");
  });

  it("opens as asked once the flag is on", async () => {
    h.notesHidden = false;
    render(<CaptureShell types={[TASK, NOTE]} />);
    await openAs("note");
    expect(chipName()).toBe("Capture type: Note");
  });
});
