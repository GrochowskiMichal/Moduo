// CF-9 (chat-final call 15) in Chat's Search: typed filters filter and show
// as chips, a name that matches nobody says so instead of searching, a change
// in the bar moves the typed filters into the link, and days you picked reach
// the server as the range's end.

import { describe, expect, test } from "@rstest/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";

import type { ChatPerson, ChatResult, ChatRuntime, ChatSearchHit, ChatSearchQuery } from "../model";
import { ChatSearchView } from "./chat-search-view";
import type { SearchParams } from "./model";

const sofia: ChatPerson = {
  userId: "u-sofia",
  name: "Sofia Ortiz",
  avatarUrl: null,
  role: "member",
  readOnly: false,
  former: false,
};

function fakeChat() {
  const calls: ChatSearchQuery[] = [];
  const chat = {
    search: async (args: ChatSearchQuery): Promise<ChatResult<ChatSearchHit[]>> => {
      calls.push(args);
      return { data: [], error: null } as never;
    },
  } as unknown as ChatRuntime;
  return { chat, calls };
}

function view(params: SearchParams, chat: ChatRuntime, onParamsChange = (_: SearchParams) => {}) {
  const wrap = (node: ReactNode) => render(<TooltipProvider>{node}</TooltipProvider>);
  return wrap(
    <ChatSearchView
      chat={chat}
      workspaceId="w"
      params={params}
      onParamsChange={onParamsChange}
      people={[sofia]}
      conversations={[{ id: "c-acme", label: "acme" }]}
      personOf={(id) => (id === sofia.userId ? sofia : undefined)}
      conversationLabel={() => "acme"}
      onOpenHit={() => {}}
      onOpenPerson={() => {}}
      selfId="me"
    />,
  );
}

describe("Chat's Search, CF-9", () => {
  test("typed from: and in: filter the search and show as chips", async () => {
    const { chat, calls } = fakeChat();
    view({ q: "deck from:sofia in:acme has:file" }, chat);
    await waitFor(() => expect(calls.length).toBe(1));
    expect(calls[0]).toMatchObject({
      query: "deck",
      fromId: "u-sofia",
      channelId: "c-acme",
      hasFile: true,
    });
    const bar = document.querySelector('[data-slot="filter-bar"]');
    expect(bar?.textContent).toContain("Sofia Ortiz");
    expect(bar?.textContent).toContain("acme");
  });

  test("a name that matches nobody says so, and nothing is asked", async () => {
    const { chat, calls } = fakeChat();
    view({ q: "deck from:zed" }, chat);
    expect(await screen.findByText("No one matches from:zed")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 200));
    expect(calls).toHaveLength(0);
  });

  test("filters alone ask for a word instead of searching forever", async () => {
    const { chat, calls } = fakeChat();
    view({ q: "from:sofia has:file" }, chat);
    expect(await screen.findByText("Type a word to search for.")).toBeTruthy();
    expect(screen.queryByText("Searching…")).toBeNull();
    expect(calls).toHaveLength(0);
  });

  test("a change in the bar moves the typed filters into the link", () => {
    const { chat } = fakeChat();
    const seen: SearchParams[] = [];
    view({ q: "deck from:sofia" }, chat, (next) => seen.push(next));
    fireEvent.click(screen.getByText("Clear"));
    expect(seen.at(-1)).toEqual({ q: "deck" });
  });

  test("days you picked end the first page at the day after the last", async () => {
    const { chat, calls } = fakeChat();
    view({ q: "deck", date: "2026-11-01..2026-11-30" }, chat);
    await waitFor(() => expect(calls.length).toBe(1));
    expect(calls[0]?.after).toBe(new Date(2026, 10, 1).toISOString());
    expect(calls[0]?.until).toBe(new Date(2026, 11, 1).toISOString());
    expect(document.querySelector('[data-slot="filter-bar"]')?.textContent).toContain(
      "Nov 1 to Nov 30",
    );
    expect(screen.getByRole("button", { name: "Pick dates" })).toBeTruthy();
  });
});
