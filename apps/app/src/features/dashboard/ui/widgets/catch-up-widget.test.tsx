// HW-25 — Catch up (W50), live: the widget through the dashboard data context
// (Catch up's open items, the messages they name), its states, no access to
// Chat, and Done and its Undo.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const fake = rs.hoisted(() => {
  const done: { id: string; seenMessageId: string | null }[][] = [];
  const reopened: string[][] = [];
  const reminded: { itemIds: string[]; at: string }[] = [];
  const state = { refuse: false };
  const runtime = {
    email: { engine: null },
    chat: {
      catchupDone: (items: { id: string; seenMessageId: string | null }[]) => {
        done.push(items);
        return Promise.resolve(
          state.refuse
            ? { data: null, error: { code: "x", message: "Couldn't clear it." } }
            : { data: items.length, error: null },
        );
      },
      catchupReopen: (ids: string[]) => {
        reopened.push(ids);
        return Promise.resolve({ data: ids.length, error: null });
      },
      remind: (args: { itemIds: string[]; at: string }) => {
        reminded.push(args);
        return Promise.resolve(
          state.refuse
            ? { data: null, error: { code: "x", message: "Couldn't put it off." } }
            : { data: 1, error: null },
        );
      },
    },
  };
  return { done, reopened, reminded, state, runtime };
});

rs.mock("@/lib/runtime", () => ({ getRuntime: () => fake.runtime }));

type Toast = { said: unknown; undo?: () => void };
const toasts = rs.hoisted(() => ({ shown: [] as Toast[] }));
rs.mock("sonner", () => {
  const record = (said: unknown, opts?: { action?: { onClick: () => void } }) => {
    toasts.shown.push({ said, undo: opts?.action?.onClick });
    return toasts.shown.length;
  };
  return { toast: Object.assign(record, { error: record, dismiss: () => {} }) };
});

import { TooltipProvider } from "@/components/ui/tooltip";
import type { ChatCatchupItem, ChatChannel, ChatMessage, ChatPerson } from "@/features/chat/model";
import { formatTime } from "@/lib/time-format";
import { AuthContext, type AuthContextValue } from "@/providers/auth-provider";

import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from "../../../workspaces/workspace-context";
import type { CatchupChatData } from "../../close-day";
import {
  type DashboardData,
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import type { WidgetSize } from "../../engine/types";
import { TileActionsProvider } from "../../kit/tile-actions";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { CATCH_EMPTY, CATCH_ERROR, CATCH_NO_ACCESS } from "./catch-up-parts";
import { catchUpWhen, CatchUpWidget, stillHidden } from "./catch-up-widget";

afterEach(cleanup);
beforeEach(() => {
  fake.done.length = 0;
  fake.reopened.length = 0;
  fake.reminded.length = 0;
  fake.state.refuse = false;
  toasts.shown.length = 0;
});

const ME = "u-me";
const ANA = "u-ana";
const HOUR = 3_600_000;
const AT = new Date(Date.now() - HOUR).toISOString();

function item(id: string, over: Partial<ChatCatchupItem> = {}): ChatCatchupItem {
  return {
    id,
    channelId: "design",
    messageId: `m-${id}`,
    chainRootId: null,
    reason: "mention",
    actorId: null,
    createdAt: AT,
    laterUntil: null,
    returnedAt: null,
    at: AT,
    ...over,
  };
}

function message(id: string, body: string): ChatMessage {
  return {
    id,
    workspaceId: "w1",
    channelId: "design",
    parentId: null,
    replyToId: null,
    kind: "message",
    authorId: ANA,
    body,
    deletedAt: null,
    createdAt: AT,
    updatedAt: AT,
  } as unknown as ChatMessage;
}

const PEOPLE: ChatPerson[] = [
  { userId: ME, name: "Alex", avatarUrl: null, role: "member" },
  { userId: ANA, name: "Ana Nowak", avatarUrl: null, role: "member" },
];
const CHANNELS = [
  { id: "design", kind: "channel", name: "design", dmKey: null, archivedAt: null },
  { id: "di", kind: "channel", name: "di", dmKey: null, archivedAt: null, anwRoom: true },
] as unknown as ChatChannel[];

function chat(items: ChatCatchupItem[]): CatchupChatData {
  return {
    items,
    messages: Object.fromEntries(
      items.filter((i) => i.messageId).map((i) => [i.messageId, message(i.messageId!, "v3?")]),
    ),
    people: PEOPLE,
    channels: CHANNELS,
  };
}

function renderLive(
  data: Partial<DashboardData>,
  {
    size = "2x2",
    chatAccess = "edit",
    widgetId = "cu1",
  }: { size?: WidgetSize; chatAccess?: string; widgetId?: string } = {},
) {
  const auth = { userId: ME } as AuthContextValue;
  const workspace = {
    anwEnabled: false,
    selectedWorkspaceId: "w1",
    modulePermissions: {
      notes: "edit",
      tasks: "edit",
      calendar: "edit",
      contacts: "edit",
      chat: chatAccess,
    },
  } as unknown as WorkspaceContextValue;
  return render(
    <TooltipProvider>
      <AuthContext.Provider value={auth}>
        <WorkspaceContext.Provider value={workspace}>
          <DashboardSources value={makeMockDashboardData(data)}>
            <TileActionsProvider
              actions={{
                expand: () => {},
                openSettings: () => {},
                openModule: null,
                expanded: false,
              }}
            >
              <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], size)}>
                <CatchUpWidget
                  widget={{ id: widgetId, type: "catch-up", size, x: 0, y: 0, config: {} }}
                  size={size}
                  canWrite
                  updateConfig={() => {}}
                />
              </TileBoxProvider>
            </TileActionsProvider>
          </DashboardSources>
        </WorkspaceContext.Provider>
      </AuthContext.Provider>
    </TooltipProvider>,
  );
}

describe("Catch up, live (HW-25)", () => {
  it("lists what's waiting: who, why it's yours, the time; the D.I. room only with agents on", () => {
    renderLive({
      catchupChat: loadedSource(chat([item("a"), item("d", { channelId: "di" })])),
    });
    const row = screen.getByRole("button", {
      name: `Ana Nowak mentioned you, design, ${catchUpWhen(AT, new Date())}`,
    });
    expect(row).toBeTruthy();
    expect(screen.getByText("Ana Nowak").className).toContain("font-medium");
    // The D.I. room's item stays out while agents are off.
    expect(screen.getAllByRole("button", { name: /^Ana Nowak mentioned you/ })).toHaveLength(1);
  });

  it("is all caught up with nothing waiting", () => {
    renderLive({ catchupChat: loadedSource(chat([])) });
    expect(screen.getByText(CATCH_EMPTY)).toBeTruthy();
  });

  it("a first failed read is the error state with Retry (AC13)", () => {
    renderLive({
      catchupChat: { ...loadedSource(chat([])), error: true, updatedAt: null },
    });
    expect(screen.getByText(CATCH_ERROR)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("a later failure keeps the rows with the Updated line", () => {
    renderLive({
      catchupChat: { ...loadedSource(chat([item("a")])), error: true, updatedAt: Date.now() },
    });
    expect(screen.getByText(/Updated/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Ana Nowak mentioned you/ })).toBeTruthy();
  });

  it("with no access to Chat it says so, never 'All caught up'", () => {
    renderLive({}, { chatAccess: "none" });
    expect(screen.getByText(CATCH_NO_ACCESS)).toBeTruthy();
    expect(screen.queryByText(CATCH_EMPTY)).toBeNull();
  });

  it("renders with the data context's defaults (no source placed yet)", () => {
    renderLive({});
    expect(screen.getByText(CATCH_EMPTY)).toBeTruthy();
  });

  it("Done closes the item on the message it was shown on, at once, with Undo", async () => {
    renderLive(
      {
        catchupChat: loadedSource(
          chat([item("a"), item("b", { at: new Date(Date.now() - 2 * HOUR).toISOString() })]),
        ),
      },
      { widgetId: "done1" },
    );
    const dones = screen.getAllByRole("button", { name: /^Done:/ });
    fireEvent.click(dones[0]!);
    expect(fake.done).toEqual([[{ id: "a", seenMessageId: "m-a" }]]);
    // Gone at once; the other stays.
    expect(screen.getAllByRole("button", { name: /^Done:/ })).toHaveLength(1);
    await waitFor(() => expect(toasts.shown.some((t) => t.said === "Done")).toBe(true));
    // The list read before the write still names it: it stays gone.
    expect(screen.getAllByRole("button", { name: /^Done:/ })).toHaveLength(1);
    toasts.shown.find((t) => t.said === "Done")!.undo!();
    await waitFor(() => expect(fake.reopened).toEqual([["a"]]));
    // Undo shows it again at once.
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^Done:/ })).toHaveLength(2));
  });

  it("Later puts the item off by item, says when it's back, and a refused one comes back", async () => {
    renderLive({ catchupChat: loadedSource(chat([item("a")])) }, { widgetId: "later1" });
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Tomorrow/ }));
    expect(fake.reminded).toHaveLength(1);
    expect(fake.reminded[0]!.itemIds).toEqual(["a"]);
    expect(screen.queryByRole("button", { name: /^Ana Nowak mentioned you/ })).toBeNull();
    await waitFor(() =>
      expect(toasts.shown.some((t) => String(t.said).startsWith("Back "))).toBe(true),
    );

    cleanup();
    fake.state.refuse = true;
    renderLive({ catchupChat: loadedSource(chat([item("b")])) }, { widgetId: "later2" });
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Tomorrow/ }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^Ana Nowak mentioned you/ })).toBeTruthy(),
    );
    expect(toasts.shown.some((t) => t.said === "Couldn't put it off.")).toBe(true);
  });

  it("a refused Done puts the row back", async () => {
    fake.state.refuse = true;
    renderLive({ catchupChat: loadedSource(chat([item("a")])) }, { widgetId: "refuse1" });
    fireEvent.click(screen.getByRole("button", { name: /^Done:/ }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^Ana Nowak mentioned you/ })).toBeTruthy(),
    );
    expect(toasts.shown.some((t) => t.said === "Couldn't clear it.")).toBe(true);
  });
});

describe("stillHidden", () => {
  const listed = new Set(["a", "b", "c"]);
  const mine = new Map([
    ["a", 100], // landed at 100
    ["b", Number.POSITIVE_INFINITY], // write still out
    ["gone", 100], // the server no longer lists it
  ]);
  it("keeps everything listed until a read after the write applies", () => {
    expect([...stillHidden(mine, listed, 50, false).keys()]).toEqual(["a", "b"]);
    expect([...stillHidden(mine, listed, null, false).keys()]).toEqual(["a", "b"]);
  });
  it("a failed read never shows a row again", () => {
    expect([...stillHidden(mine, listed, 200, true).keys()]).toEqual(["a", "b"]);
  });
  it("a read after the write shows what the server still lists", () => {
    expect([...stillHidden(mine, listed, 200, false).keys()]).toEqual(["b"]);
  });
});

describe("catchUpWhen", () => {
  it("is the clock today, else the day", () => {
    const now = new Date(2026, 11, 14, 10, 40);
    const today = new Date(2026, 11, 14, 10, 31).toISOString();
    expect(catchUpWhen(today, now)).toBe(formatTime(today));
    expect(catchUpWhen(new Date(2026, 11, 13, 18, 0).toISOString(), now)).toBe("Yesterday");
  });
});
