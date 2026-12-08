// Calls 11 and 12 (CF-5): the left panel's row actions, collapsed sections
// that keep unread rows and the open one, the quiet Browse channels row, and
// "+ New conversation" offering New message or New channel; plus what the row
// actions do to the store.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";

import type { ChatPerson } from "../model";
import { channel, ME, member, YOU } from "../store/testing";
import { ChatSidebar } from "./chat-sidebar";
import {
  levelBeforeMute,
  markConversationRead,
  muteLevel,
  sidebarRowHandlers,
} from "./sidebar-actions";
import { buildChatSidebar, closeStamp } from "./sidebar-model";
import type { SidebarRowHandlers } from "./sidebar-row-actions";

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
afterEach(cleanup);

const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const GENERAL = id(1);
const DESIGN = id(2);
const DEV = id(3);
const DM = id(4);
const people: Record<string, ChatPerson> = {
  [ME]: { userId: ME, name: "Alex Rivera", avatarUrl: null, role: null },
  [YOU]: { userId: YOU, name: "Sam Okafor", avatarUrl: null, role: null },
};
const personOf = (uid: string) => people[uid];

const model = buildChatSidebar({
  channels: {
    [GENERAL]: channel(GENERAL, { name: "General", isDefault: true }),
    [DESIGN]: channel(DESIGN, { name: "design" }),
    [DEV]: channel(DEV, { name: "dev" }),
    [DM]: channel(DM, { kind: "dm", name: null, dmKey: [ME, YOU].sort().join(",") }),
  },
  mine: {
    [GENERAL]: member(GENERAL),
    [DESIGN]: member(DESIGN),
    [DEV]: member(DEV, { notifyLevel: "none" }),
    [DM]: member(DM, { notifyLevel: "all" }),
  },
  unread: {
    [DESIGN]: { channelId: DESIGN, unread: 2, mentions: 0, addressed: 0, catchup: 0 },
  },
  selfId: ME,
  personOf,
});

function handlers(): SidebarRowHandlers {
  return { onMarkRead: rs.fn(), onMute: rs.fn(), onLeave: rs.fn(), onClose: rs.fn() };
}

function sidebar(
  opts: {
    activeId?: string | null;
    collapsed?: string[];
    rowHandlers?: SidebarRowHandlers;
    onNewMessage?: () => void;
    onNewChannel?: () => void;
    onBrowse?: () => void;
  } = {},
) {
  return render(
    <TooltipProvider>
      <ChatSidebar
        model={model}
        activeId={opts.activeId ?? null}
        personOf={personOf}
        collapsed={new Set(opts.collapsed ?? [])}
        onToggleSection={() => {}}
        onOpen={() => {}}
        onOpenCatchup={() => {}}
        onNewMessage={opts.onNewMessage ?? (() => {})}
        onNewChannel={opts.onNewChannel}
        onBrowse={opts.onBrowse ?? (() => {})}
        rowHandlers={opts.rowHandlers}
      />
    </TooltipProvider>,
  );
}

const rowOf = (channelId: string) => {
  const el = document.querySelector(`[data-conversation="${channelId}"]`)?.parentElement;
  if (!el) throw new Error(`no row for ${channelId}`);
  return el as HTMLElement;
};

describe("row actions (call 12)", () => {
  it("offer Mark read, Mute and Leave on a channel; Close on a direct message", () => {
    const h = handlers();
    sidebar({ rowHandlers: h });
    const design = within(rowOf(DESIGN));
    fireEvent.click(design.getByRole("button", { name: "Mark read" }));
    fireEvent.click(design.getByRole("button", { name: "Mute" }));
    fireEvent.click(design.getByRole("button", { name: "Leave" }));
    expect(h.onMarkRead).toHaveBeenCalledWith(DESIGN);
    expect(h.onMute).toHaveBeenCalledWith(DESIGN, true);
    expect(h.onLeave).toHaveBeenCalledWith(DESIGN);
    const dm = within(rowOf(DM));
    expect(dm.queryByRole("button", { name: "Leave" })).toBeNull();
    fireEvent.click(dm.getByRole("button", { name: "Close" }));
    expect(h.onClose).toHaveBeenCalledWith(DM);
  });

  it("unmute a muted conversation, never leave General, and stay off the open one", () => {
    const h = handlers();
    sidebar({ rowHandlers: h, activeId: DESIGN });
    fireEvent.click(within(rowOf(DEV)).getByRole("button", { name: "Unmute" }));
    expect(h.onMute).toHaveBeenCalledWith(DEV, false);
    expect(within(rowOf(GENERAL)).queryByRole("button", { name: "Leave" })).toBeNull();
    expect(within(rowOf(DESIGN)).queryByRole("button", { name: "Mark read" })).toBeNull();
  });

  it("Mark read does nothing on a row with nothing new", () => {
    const h = handlers();
    sidebar({ rowHandlers: h });
    fireEvent.click(within(rowOf(GENERAL)).getByRole("button", { name: "Mark read" }));
    expect(h.onMarkRead).not.toHaveBeenCalled();
  });
});

describe("collapsed sections and Browse channels (call 12)", () => {
  it("a collapsed Channels keeps its unread row and the open one, and hides Browse channels", () => {
    sidebar({ collapsed: ["channels"], activeId: DEV });
    const section = document.querySelector('[data-section="channels"]') as HTMLElement;
    const shown = [...section.querySelectorAll("[data-conversation]")].map((el) =>
      el.getAttribute("data-conversation"),
    );
    expect(shown).toEqual([DESIGN, DEV]);
    expect(within(section).queryByRole("button", { name: "Browse channels" })).toBeNull();
  });

  it("Browse channels is a row under Channels", () => {
    const onBrowse = rs.fn();
    sidebar({ onBrowse });
    const section = document.querySelector('[data-section="channels"]') as HTMLElement;
    fireEvent.click(within(section).getByRole("button", { name: "Browse channels" }));
    expect(onBrowse).toHaveBeenCalledTimes(1);
  });
});

describe("+ New conversation (call 11)", () => {
  it("goes straight to New message for a role that can't make channels", () => {
    const onNewMessage = rs.fn();
    sidebar({ onNewMessage });
    fireEvent.click(screen.getByRole("button", { name: "New conversation" }));
    expect(onNewMessage).toHaveBeenCalledTimes(1);
  });
});

describe("what the row actions do", () => {
  it("Mute is Nothing; Unmute goes back to the default level", () => {
    expect(muteLevel("channel", true)).toBe("none");
    expect(muteLevel("channel", false)).toBe("mentions");
    expect(muteLevel("dm", false)).toBe("all");
  });

  it("Unmute goes back to the level you had before muting", async () => {
    window.localStorage.clear();
    const setPrefs = rs.fn(async () => {});
    const store = {
      getSnapshot: () => ({
        channels: { [DESIGN]: { kind: "channel" } },
        mine: { [DESIGN]: { notifyLevel: "all" } },
      }),
      setPrefs,
    };
    const handlers = sidebarRowHandlers(
      store as never,
      () => {},
      () => {},
    );
    handlers.onMute?.(DESIGN, true);
    expect(setPrefs).toHaveBeenLastCalledWith(DESIGN, { notifyLevel: "none" });
    expect(levelBeforeMute(DESIGN)).toBe("all");
    handlers.onMute?.(DESIGN, false);
    expect(setPrefs).toHaveBeenLastCalledWith(DESIGN, { notifyLevel: "all" });
    await Promise.resolve();
    await Promise.resolve();
    expect(levelBeforeMute(DESIGN)).toBeNull();
  });

  it("Leave asks first in a private channel; a public one leaves at once", async () => {
    const leave = rs.fn(async () => {});
    const confirmLeave = rs.fn();
    const onLeft = rs.fn();
    const store = (isPrivate: boolean) => ({
      getSnapshot: () => ({ channels: { [DESIGN]: { name: "design", isPrivate } } }),
      leave,
    });
    sidebarRowHandlers(
      store(true) as never,
      () => {},
      () => {},
      confirmLeave,
    ).onLeave?.(DESIGN);
    expect(leave).not.toHaveBeenCalled();
    expect(confirmLeave).toHaveBeenCalledWith("design", expect.any(Function));
    // Confirming leaves.
    (confirmLeave.mock.calls[0]![1] as () => void)();
    expect(leave).toHaveBeenCalledTimes(1);
    sidebarRowHandlers(
      store(false) as never,
      () => {},
      () => {},
      confirmLeave,
      onLeft,
    ).onLeave?.(DESIGN);
    expect(leave).toHaveBeenCalledTimes(2);
    expect(confirmLeave).toHaveBeenCalledTimes(1);
    // Left: the screen moves off it when it was open.
    await Promise.resolve();
    await Promise.resolve();
    expect(onLeft).toHaveBeenCalledWith(DESIGN);
  });

  it("Mark read on a conversation that isn't held marks its newest message on the server", async () => {
    const newest = { id: id(9) };
    const store = {
      transport: {
        page: rs.fn(async () => ({ data: [newest], error: null })),
        markRead: rs.fn(async () => ({ data: null, error: null })),
      },
      rowById: () => undefined,
      markSeen: rs.fn(),
      sync: rs.fn(async () => {}),
    };
    await markConversationRead(store as never, DESIGN);
    expect(store.transport.page).toHaveBeenCalledWith({ channelId: DESIGN, limit: 1 });
    expect(store.transport.markRead).toHaveBeenCalledWith({
      channelId: DESIGN,
      messageId: newest.id,
    });
    expect(store.sync).toHaveBeenCalledTimes(1);
    expect(store.markSeen).not.toHaveBeenCalled();
  });

  it("Close is stamped no earlier than the newest message, and reads an unread one", () => {
    const now = new Date("2026-12-08T10:00:00.000Z");
    expect(closeStamp(now, null)).toBe(now.toISOString());
    expect(closeStamp(now, "2026-12-08T09:00:00.000Z")).toBe(now.toISOString());
    // A device clock behind the server's: the close still covers the newest message.
    expect(closeStamp(now, "2026-12-08T10:00:05.123456+00:00")).toBe("2026-12-08T10:00:05.123Z");

    const closeDm = rs.fn();
    const store = {
      getSnapshot: () => ({
        unread: { [DM]: { unread: 1 } },
        channels: { [DM]: { lastMessageAt: "2026-12-08T09:00:00.000Z" } },
      }),
      transport: { page: rs.fn(async () => ({ data: [], error: null })) },
    };
    sidebarRowHandlers(store as never, closeDm, () => {}).onClose(DM);
    expect(store.transport.page).toHaveBeenCalledWith({ channelId: DM, limit: 1 });
    expect(closeDm).toHaveBeenCalledWith(DM, "2026-12-08T09:00:00.000Z");
  });

  it("Mark read on a held conversation goes through the store's own read mark", async () => {
    const newest = { id: id(9) };
    const store = {
      transport: {
        page: rs.fn(async () => ({ data: [newest], error: null })),
        markRead: rs.fn(),
      },
      rowById: () => newest,
      markSeen: rs.fn(),
      sync: rs.fn(),
    };
    await markConversationRead(store as never, DESIGN);
    expect(store.markSeen).toHaveBeenCalledWith(DESIGN, newest.id);
    expect(store.transport.markRead).not.toHaveBeenCalled();
  });
});
