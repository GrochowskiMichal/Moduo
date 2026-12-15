// SN-9 · New → Note in the bar (AC24, AC26, AC33): ↵ opens the note in Notes' editor in the
// folder you're in, ⌘↵ saves it and keeps the bar, and the quick save rides the device-draft
// path (promote → meta-outbox create → release), which queues when offline.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = rs.hoisted(() => ({
  navigate: null as unknown as (to: unknown) => void,
  auth: { runtime: {} as unknown, userId: "u-me" },
  workspace: { selectedWorkspaceId: "w1" },
  toasts: [] as string[],
}));

rs.mock("@tanstack/react-router", () => ({ useNavigate: () => h.navigate }));
rs.mock("../../providers/auth-provider", () => ({ useAuth: () => h.auth }));
rs.mock("../../providers/workspace-provider", () => ({ useWorkspace: () => h.workspace }));
rs.mock("sonner", () => {
  const toast = Object.assign(
    (title: unknown) => {
      h.toasts.push(`toast:${String(title)}`);
      return "t1";
    },
    {
      error: (title: unknown) => {
        h.toasts.push(`error:${String(title)}`);
      },
      dismiss: () => {},
    },
  );
  return { toast };
});

import {
  draftFor,
  folderBeside,
  INBOX_FOLDER,
  materializeAlone,
  noteMarkdown,
  PAGES_FOLDER,
  provideNotesSaver,
  takePendingNewNote,
} from "./bar-new";
import { noteFolders, NoteNewBody } from "./bar-type";
import type { Note } from "./model";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});

afterEach(() => {
  cleanup();
  takePendingNewNote();
});

const note = (over: Partial<Note>): Note =>
  ({ id: "n", title: "", parentId: null, ...over }) as Note;

describe("where a new note goes", () => {
  it("goes beside the open note: under its parent page", () => {
    const parent = note({ id: "p", title: "Acme brief" });
    const open = note({ id: "c", parentId: "p" });
    expect(folderBeside(open, [parent, open])).toEqual({
      parentId: "p",
      toPages: false,
      label: "Acme brief",
    });
  });

  it("goes to the open root note's section, and to the Inbox with nothing open", () => {
    expect(folderBeside(note({ inInbox: true }), [])).toBe(INBOX_FOLDER);
    expect(folderBeside(note({ inInbox: false }), [])).toBe(PAGES_FOLDER);
    expect(folderBeside(null, [])).toBe(INBOX_FOLDER);
  });

  it("offers only the Inbox off Notes, and here + Inbox + Pages on it", () => {
    expect(noteFolders(undefined)).toEqual([INBOX_FOLDER]);
    const here = { parentId: "p", toPages: false, label: "Acme brief" };
    expect(noteFolders(here)).toEqual([here, INBOX_FOLDER, PAGES_FOLDER]);
  });

  it("opens the draft in that folder", () => {
    const folder = { parentId: "p", toPages: false, label: "Acme brief" };
    expect(draftFor("d1", { folder, title: " Kickoff ", body: "" })).toEqual({
      id: "d1",
      parentId: "p",
      title: "Kickoff",
    });
    expect(draftFor("d2", { folder: PAGES_FOLDER, title: "", body: "" })).toEqual({
      id: "d2",
      parentId: null,
      toPages: true,
    });
  });

  it("writes the title, then the body under it", () => {
    expect(noteMarkdown("Kickoff", "agenda\nnotes")).toContain("Kickoff");
    expect(noteMarkdown("Kickoff", "agenda\nnotes").split("\n\n")).toHaveLength(3);
    expect(noteMarkdown("", "")).toBe("");
  });
});

function renderBody(here?: { parentId: string | null; toPages: boolean; label: string }) {
  const onDone = rs.fn();
  const onDraftChange = rs.fn();
  h.navigate = rs.fn();
  render(
    <NoteNewBody
      token={null}
      tabsRow={null}
      draft=""
      onDraftChange={onDraftChange}
      onDone={onDone}
      here={here}
    />,
  );
  return { onDone, onDraftChange, input: screen.getByLabelText("Note title") };
}

describe("the Note body", () => {
  it("↵ opens it in Notes' editor in the folder you're in", () => {
    const here = { parentId: "p", toPages: false, label: "Acme brief" };
    const { onDone, input } = renderBody(here);
    fireEvent.change(input, { target: { value: "Kickoff" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onDone).toHaveBeenCalled();
    expect(h.navigate).toHaveBeenCalledWith({ to: "/notes", search: { action: "new" } });
    expect(takePendingNewNote()).toEqual({ folder: here, title: "Kickoff", body: "" });
  });

  it("shows the Inbox as the only place off Notes, and Start from a blank note", () => {
    renderBody();
    expect(screen.getByText("Inbox")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Goes to/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Blank note" })).toBeTruthy();
  });

  it("⇧↵ opens the body line, and the Body add leaves once it's there", () => {
    const { input } = renderBody();
    expect(screen.getByRole("button", { name: /Body/ })).toBeTruthy();
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(screen.getByLabelText("Note body")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Body/ })).toBeNull();
  });

  it("a refused save says so once (Notes already did) and puts the words back", async () => {
    h.toasts.length = 0;
    const stop = provideNotesSaver(() => ({ id: "new-2", created: Promise.resolve(false) }));
    try {
      const { input } = renderBody();
      fireEvent.change(input, { target: { value: "Call notes" } });
      fireEvent.keyDown(input, { key: "Enter", metaKey: true });
      await waitFor(() => expect((input as HTMLInputElement).value).toBe("Call notes"));
      expect(h.toasts.filter((t) => t.startsWith("error:"))).toEqual([]);
    } finally {
      stop();
    }
  });

  it("⌘↵ saves it through Notes and keeps the bar for the next one", () => {
    const saved: unknown[] = [];
    const stop = provideNotesSaver((n) => {
      saved.push(n);
      return { id: "new-1", created: Promise.resolve(true) };
    });
    try {
      const { onDone, input } = renderBody();
      fireEvent.change(input, { target: { value: "Call notes" } });
      fireEvent.keyDown(input, { key: "Enter", metaKey: true });
      expect(saved).toEqual([{ folder: INBOX_FOLDER, title: "Call notes", body: "" }]);
      expect(onDone).not.toHaveBeenCalled();
      expect((input as HTMLInputElement).value).toBe("");
    } finally {
      stop();
    }
  });
});

describe("the quick save off Notes (device draft, NR-2)", () => {
  const engine = (outcome: "applied" | "queued" | Error) => {
    const calls: string[] = [];
    return {
      calls,
      promoteDraft: rs.fn(async () => {
        calls.push("promote");
      }),
      runMetaOp: rs.fn(async (op: string, args: Record<string, unknown>) => {
        calls.push(`${op}:${String(args.parentId)}`);
        if (outcome instanceof Error) throw outcome;
        return outcome;
      }),
      releasePush: rs.fn(() => {
        calls.push("release");
      }),
      revertToDraft: rs.fn(async () => {
        calls.push("revert");
      }),
    };
  };

  it("queues the doc, then creates it in the Inbox through the outbox, then releases it", async () => {
    const e = engine("applied");
    await expect(materializeAlone(e as never, "w1", "n1", "Call notes")).resolves.toBe("applied");
    expect(e.calls).toEqual(["promote", "create:null", "release"]);
  });

  it("waits on this device when offline", async () => {
    const e = engine("queued");
    await expect(materializeAlone(e as never, "w1", "n1", "Call notes")).resolves.toBe("queued");
  });

  it("makes it a draft again when the create is refused", async () => {
    const e = engine(new Error("denied"));
    await expect(materializeAlone(e as never, "w1", "n1", "Call notes")).rejects.toThrow("denied");
    expect(e.calls).toEqual(["promote", "create:null", "revert"]);
  });
});
