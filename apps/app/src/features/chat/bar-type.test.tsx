// SN-10 · New: Message and Channel on the bar's shared top. Message picks who it's to from
// your conversations and people, ↵ sends, and the toast's Undo takes it back within 5 s
// (call 45 a). Channel is a name and Private, never a "#" before the name (AC31, Chat 33).

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast, Toaster } from "sonner";

import type { ChatChannel, ChatPerson } from "./model";

const WS = "w1";
const ME = "u-me";

const h = rs.hoisted(() => ({
  auth: { runtime: null as unknown, userId: "u-me" },
  workspace: {
    selectedWorkspaceId: "w1",
    modulePermissions: {},
    workspaces: [{ id: "w1", name: "Ringdove" }],
  },
}));

rs.mock("../../providers/auth-provider", () => ({ useAuth: () => h.auth }));
rs.mock("../../providers/workspace-provider", () => ({ useWorkspace: () => h.workspace }));

import * as actualUndo from "../../lib/undo-toast" with { rstest: "importActual" };
const undoCalls = rs.hoisted(() => [] as { title: string; durationMs?: number }[]);
rs.mock("../../lib/undo-toast", () => ({
  ...actualUndo,
  undoToast: (title: string, opts: Parameters<typeof actualUndo.undoToast>[1]) => {
    undoCalls.push({ title, durationMs: opts.durationMs });
    return actualUndo.undoToast(title, opts);
  },
}));

import {
  addRecipient,
  BAR_SENT_UNDO_MS,
  channelName,
  ChannelNewBody,
  leadingMention,
  MessageNewBody,
  recipientsLabel,
} from "./bar-type";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
});

const channel = (
  id: string,
  name: string | null,
  over: Partial<ChatChannel> = {},
): ChatChannel => ({
  id,
  workspaceId: WS,
  kind: "channel",
  name,
  topic: "",
  isPrivate: false,
  dmKey: null,
  createdBy: ME,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  archivedAt: null,
  lastMessageAt: null,
  ...over,
});
const person = (userId: string, name: string): ChatPerson => ({
  userId,
  name,
  avatarUrl: null,
  role: null,
});

let chat: Record<string, ReturnType<typeof rs.fn>>;

beforeEach(() => {
  const design = channel("ch-design", "design");
  chat = {
    listChannels: rs.fn(async () => [design]),
    people: rs.fn(async () => ({
      data: [person(ME, "Me"), person("u-ana", "Ana Kowalska"), person("u-bo", "Bo Lind")],
    })),
    listMyMemberships: rs.fn(async () => [{ channelId: "ch-design" }]),
    openDm: rs.fn(async () => channel("dm-1", null, { kind: "dm" })),
    send: rs.fn(async () => ({ data: {}, error: null })),
    remove: rs.fn(async () => ({ data: true, error: null })),
    schedule: rs.fn(async () => ({ data: {}, error: null })),
    scheduleCancel: rs.fn(async () => ({ data: true, error: null })),
    createChannel: rs.fn(async (input: { name: string }) => channel("ch-new", input.name)),
    deleteChannel: rs.fn(async () => {}),
  };
  h.auth.runtime = { chat };
});
afterEach(() => {
  toast.dismiss();
  undoCalls.length = 0;
  cleanup();
});

/** The Undo of the toast showing `text` (sonner keeps earlier toasts on screen a while). */
const undoOf = async (text: string) => {
  const item = (await screen.findByText(text)).closest("li");
  if (!item) throw new Error(`No toast with ${text}`);
  return within(item).getByRole("button", { name: "Undo" });
};

const props = (over: Partial<Record<string, unknown>> = {}) => ({
  token: <span>Message</span>,
  tabsRow: <div>tabs</div>,
  draft: "",
  onDraftChange: () => {},
  onDone: rs.fn(),
  registerEscape: () => {},
  onHints: rs.fn(),
  ...over,
});

const rows = () =>
  [...document.querySelectorAll('[role="option"]')].map((r) => r.textContent ?? "");
const pills = () => document.querySelector('[data-slot="bar-pills"]')?.textContent ?? "";

describe("the words", () => {
  it("joins recipients and reads a leading @mention", () => {
    expect(leadingMention("@ana hello there")).toEqual({ word: "ana", rest: "hello there" });
    expect(leadingMention("@ana")).toBeNull();
    const ana = { kind: "person" as const, person: person("u-ana", "Ana") };
    const bo = { kind: "person" as const, person: person("u-bo", "Bo") };
    const cy = { kind: "person" as const, person: person("u-cy", "Cy") };
    expect(recipientsLabel([ana, bo, cy])).toBe("Ana, Bo and Cy");
    // A conversation stands alone: picking one replaces the people.
    const conv = {
      kind: "conversation" as const,
      channel: channel("c", "design"),
      title: "design",
    };
    expect(addRecipient([ana, bo], conv)).toEqual([conv]);
    expect(addRecipient([ana], bo)).toEqual([ana, bo]);
  });

  it("drops a typed # before a channel's name", () => {
    expect(channelName("  # launch ")).toBe("launch");
    expect(channelName("##ops")).toBe("ops");
    expect(channelName("c#-tips")).toBe("c#-tips");
  });
});

describe("Message: the To picker", () => {
  it("lists your conversations, then people, and ↵ picks the first", async () => {
    const p = props();
    render(<MessageNewBody {...p} />);
    await waitFor(() => expect(rows().length).toBe(3));
    expect(rows()[0]).toContain("design");
    expect(rows().join("|")).toContain("Ana Kowalska");
    // Never # before a channel's name (Chat 33).
    expect(rows()[0]?.startsWith("#")).toBe(false);
    expect(p.onHints).toHaveBeenLastCalledWith({ enter: "Pick", shift: null });
    const line = screen.getByRole("combobox");
    fireEvent.change(line, { target: { value: "ana" } });
    await waitFor(() => expect(rows()).toHaveLength(1));
    fireEvent.keyDown(line, { key: "Enter" });
    await waitFor(() => expect(pills()).toContain("To Ana Kowalska"));
    expect(p.onHints).toHaveBeenLastCalledWith({ enter: "Send", shift: "New line" });
  });

  it("↵ with nobody matching does nothing, and the rows stay", async () => {
    const p = props();
    render(<MessageNewBody {...p} />);
    await waitFor(() => expect(rows().length).toBe(3));
    const line = screen.getByRole("combobox");
    fireEvent.change(line, { target: { value: "zzz" } });
    await waitFor(() => expect(rows()).toHaveLength(0));
    fireEvent.keyDown(line, { key: "Enter" });
    expect(pills()).toBe("");
    expect(chat.send).not.toHaveBeenCalled();
    expect(p.onDone).not.toHaveBeenCalled();
  });

  it("a directory that fails to load says so, not that nobody matches", async () => {
    chat.listChannels = rs.fn(async () => {
      throw new Error("offline");
    });
    render(<MessageNewBody {...props()} />);
    await screen.findByText("Couldn't load your conversations. Close and try again.");
    expect(screen.queryByText("No conversation or person matches.")).toBeNull();
  });

  it("people that fail to load (a result, not a throw) say so too", async () => {
    chat.people = rs.fn(async () => ({ data: null, error: new Error("offline") }));
    render(<MessageNewBody {...props()} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "zzz" } });
    await screen.findByText("Couldn't load your conversations. Close and try again.");
  });

  it("@ana and a space picks Ana and keeps the words after it", async () => {
    render(<MessageNewBody {...props()} />);
    await waitFor(() => expect(rows().length).toBe(3));
    const line = screen.getByRole("combobox") as HTMLTextAreaElement;
    fireEvent.change(line, { target: { value: "@ana see you" } });
    await waitFor(() => expect(pills()).toContain("To Ana Kowalska"));
    expect(line.value).toBe("see you");
  });

  it("⌫ on an empty line takes the last recipient off", async () => {
    render(<MessageNewBody {...props()} />);
    await waitFor(() => expect(rows().length).toBe(3));
    const line = screen.getByRole("combobox");
    fireEvent.keyDown(line, { key: "Enter" });
    await waitFor(() => expect(pills()).toContain("To design"));
    fireEvent.keyDown(line, { key: "Backspace" });
    await waitFor(() => expect(pills()).toBe(""));
  });
});

describe("Message: sending (call 45 a)", () => {
  it("↵ sends to a person through their DM, and Undo deletes it", async () => {
    const p = props();
    render(
      <>
        <MessageNewBody {...p} />
        <Toaster />
      </>,
    );
    await waitFor(() => expect(rows().length).toBe(3));
    const line = screen.getByRole("combobox");
    fireEvent.change(line, { target: { value: "@bo Lunch at one?" } });
    await waitFor(() => expect(pills()).toContain("To Bo Lind"));
    fireEvent.keyDown(line, { key: "Enter" });
    await waitFor(() => expect(chat.send).toHaveBeenCalled());
    expect(chat.openDm).toHaveBeenCalledWith({ workspaceId: WS, userIds: ["u-bo"] });
    const sent = chat.send.mock.calls[0]![0] as { id: string; channelId: string; body: string };
    expect(sent.channelId).toBe("dm-1");
    expect(sent.body).toContain("Lunch at one?");
    expect(p.onDone).toHaveBeenCalled();
    fireEvent.click(await undoOf("Sent to Bo Lind"));
    await waitFor(() => expect(chat.remove).toHaveBeenCalledWith(sent.id));
  });

  it("⇧↵ is a new line, not a send", async () => {
    render(<MessageNewBody {...props()} />);
    await waitFor(() => expect(rows().length).toBe(3));
    const line = screen.getByRole("combobox");
    fireEvent.keyDown(line, { key: "Enter" });
    await waitFor(() => expect(pills()).toContain("To design"));
    fireEvent.change(line, { target: { value: "first" } });
    fireEvent.keyDown(line, { key: "Enter", shiftKey: true });
    expect(chat.send).not.toHaveBeenCalled();
  });

  it("the sent toast's Undo lasts 5 s, not the usual 8", async () => {
    expect(BAR_SENT_UNDO_MS).toBe(5_000);
    render(<MessageNewBody {...props()} />);
    await waitFor(() => expect(rows().length).toBe(3));
    const line = screen.getByRole("combobox");
    fireEvent.keyDown(line, { key: "Enter" });
    await waitFor(() => expect(pills()).toContain("To design"));
    fireEvent.change(line, { target: { value: "Standup moved" } });
    fireEvent.keyDown(line, { key: "Enter" });
    await waitFor(() =>
      expect(undoCalls).toEqual([{ title: "Sent to design", durationMs: BAR_SENT_UNDO_MS }]),
    );
  });
});

describe("Channel (AC31)", () => {
  it("is a name and Private, made in the workspace; Undo deletes it", async () => {
    const p = props({ token: <span>Channel</span>, draft: "#launch" });
    render(
      <>
        <ChannelNewBody {...p} />
        <Toaster />
      </>,
    );
    const frame = document.querySelector('[data-slot="bar-new-channel"]');
    expect(frame?.textContent).toContain("Ringdove");
    fireEvent.click(screen.getByRole("switch", { name: "Private" }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Channel name" }), { key: "Enter" });
    expect(chat.createChannel).toHaveBeenCalledWith({
      workspaceId: WS,
      name: "launch",
      isPrivate: true,
    });
    expect(p.onDone).toHaveBeenCalled();
    fireEvent.click(await undoOf("Private channel"));
    await waitFor(() => expect(chat.deleteChannel).toHaveBeenCalledWith("ch-new"));
  });

  it("an empty name makes nothing", () => {
    const p = props({ token: <span>Channel</span>, draft: "#  " });
    render(<ChannelNewBody {...p} />);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Channel name" }), { key: "Enter" });
    expect(chat.createChannel).not.toHaveBeenCalled();
  });
});
