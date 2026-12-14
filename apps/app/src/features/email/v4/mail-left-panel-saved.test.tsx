// The left panel's saved searches (S1, S5, S13, L12; frame inbox-savedb): each row's
// menu makes it a tab ("2 of 6 used"), renames it or deletes it, written to Settings
// and shown at once; the next person in the same app session never sees the last
// one's; a save that fails leaves the list; smart counts past what's read say "99+".

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { toast } from "sonner";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { EmailSettingsItem } from "@/lib/runtime.types.email";

import {
  addSavedSearch,
  resetAddedSearchesForTest,
  useSavedSearches,
} from "../hooks/use-saved-searches";
import { SignedIn } from "../testing/signed-in";
import { MailLeftPanel } from "./mail-left-panel";
import { resetSearchTabsForTest } from "./saved-tabs";

const fake = rs.hoisted(() => {
  const state = {
    items: [] as EmailSettingsItem[],
    upserts: [] as { id: string; value: Record<string, unknown> }[],
    deletes: [] as string[],
    failUpsert: false,
  };
  const email = {
    listSettings: async () => state.items.filter((i) => !i.deletedAt),
    upsertSetting: async (input: {
      id: string;
      kind: string;
      value: Record<string, unknown>;
      position?: number;
    }) => {
      if (state.failUpsert) throw new Error("offline");
      state.upserts.push({ id: input.id, value: input.value });
      const row = {
        id: input.id,
        kind: input.kind,
        value: input.value,
        position: input.position ?? 0,
        updatedAt: "2026-11-24T00:00:00Z",
        deletedAt: null,
      } as EmailSettingsItem;
      state.items = [...state.items.filter((i) => i.id !== input.id), row];
      return row;
    },
    deleteSetting: async ({ id }: { id: string }) => {
      state.deletes.push(id);
      state.items = state.items.filter((i) => i.id !== id);
      return true;
    },
  };
  return { state, runtime: { email } };
});

rs.mock("@/lib/runtime", () => ({
  getRuntime: () => fake.runtime,
  // Nothing else in the app starts on this fake (prefs sync waits forever).
  initRuntime: () => new Promise(() => {}),
  isTauriRuntime: () => false,
  runtimeConfigError: null,
}));

const wait = (ms = 0) => act(async () => await new Promise((r) => setTimeout(r, ms)));
const settle = async (n = 10) => {
  for (let i = 0; i < n; i++) await wait();
};

const saved = (id: string, name: string, query: string, position: number): EmailSettingsItem =>
  ({
    id,
    kind: "saved_search",
    value: { name, query },
    position,
    updatedAt: "2026-11-24T00:00:00Z",
    deletedAt: null,
  }) as EmailSettingsItem;

const ACCOUNT = {
  id: "acc-1",
  address: "me@example.com",
  displayName: "Home",
  syncState: "idle",
  lastSyncedMs: 1,
  backfillProgress: null,
} as never;

function Panel(props: { inboxTabs?: boolean; viewCounts?: Record<string, number> }) {
  const searches = useSavedSearches();
  return (
    <MailLeftPanel
      current={{ kind: "unified", role: "inbox" }}
      counts={{ byViewKey: {} } as never}
      accounts={[ACCOUNT]}
      mailboxes={{}}
      hues={{}}
      outboxCount={0}
      screenerOn
      onSelect={() => {}}
      savedSearches={searches}
      inboxTabs={props.inboxTabs ?? true}
      viewCounts={props.viewCounts}
    />
  );
}

function mount(userId = "person-a", props: Parameters<typeof Panel>[0] = {}) {
  return render(
    <SignedIn userId={userId}>
      <TooltipProvider>
        <Panel {...props} />
        <Toaster />
      </TooltipProvider>
    </SignedIn>,
  );
}

const section = () => screen.getByRole("region", { name: "Saved searches" });

async function openMenu(name: string) {
  fireEvent.keyDown(within(section()).getByRole("button", { name: `${name} options` }), {
    key: "Enter",
  });
  await settle();
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  fake.state.items = [
    saved("s1", "Fjordline", "from:fjordline", 0),
    saved("s2", "Invoices", "invoice has:pdf", 1),
  ];
  fake.state.upserts = [];
  fake.state.deletes = [];
  fake.state.failUpsert = false;
  resetAddedSearchesForTest();
  resetSearchTabsForTest();
});
afterEach(() => {
  act(() => void toast.dismiss());
  cleanup();
});

describe("saved searches in the left panel", () => {
  it("Make a tab says how many are used and marks the row a tab (S1)", async () => {
    mount();
    await settle();
    await openMenu("Fjordline");
    const make = screen.getByRole("menuitem", { name: /Make a tab/ });
    expect(make.textContent).toContain("0 of 6 used");
    fireEvent.click(make);
    await settle();
    within(section()).getByText(", shown as a tab");
    expect(fake.state.upserts.at(-1)).toEqual({
      id: "s1",
      value: { name: "Fjordline", query: "from:fjordline", tab: true },
    });
    // A tab already: no Make a tab; the other search says 1 of 6.
    await openMenu("Fjordline");
    expect(screen.queryByRole("menuitem", { name: /Make a tab/ })).toBeNull();
    act(() => void fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    await settle();
    await openMenu("Invoices");
    expect(screen.getByRole("menuitem", { name: /Make a tab/ }).textContent).toContain(
      "1 of 6 used",
    );
  });

  it("Make a tab only while the Inbox shows Tabs (S1)", async () => {
    mount("person-a", { inboxTabs: false });
    await settle();
    await openMenu("Fjordline");
    expect(screen.queryByRole("menuitem", { name: /Make a tab/ })).toBeNull();
    screen.getByRole("menuitem", { name: "Rename" });
    screen.getByRole("menuitem", { name: "Delete search" });
  });

  it("Rename writes the new name to Settings and shows it at once, keeping the tab (S1)", async () => {
    mount();
    await settle();
    await openMenu("Fjordline");
    fireEvent.click(screen.getByRole("menuitem", { name: /Make a tab/ }));
    await settle();
    await openMenu("Fjordline");
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    await settle();
    const field = document.querySelector<HTMLInputElement>("[data-slot='nav-row-input']")!;
    fireEvent.change(field, { target: { value: "Ferries" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await settle();
    within(section()).getByText("Ferries");
    expect(within(section()).queryByText("Fjordline")).toBeNull();
    expect(fake.state.upserts.at(-1)).toEqual({
      id: "s1",
      value: { name: "Ferries", query: "from:fjordline", tab: true },
    });
    within(section()).getByText(", shown as a tab");
  });

  it("Delete search removes it from Settings and the list, its tab with it (S1)", async () => {
    mount();
    await settle();
    await openMenu("Invoices");
    fireEvent.click(screen.getByRole("menuitem", { name: /Make a tab/ }));
    await settle();
    await openMenu("Invoices");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete search" }));
    await settle();
    expect(fake.state.deletes).toEqual(["s2"]);
    expect(within(section()).queryByText("Invoices")).toBeNull();
    within(section()).getByText("Fjordline");
    expect(within(section()).queryByText(", shown as a tab")).toBeNull();
    screen.getByText("Deleted the search Invoices");
    // Undo brings it back as a tab, in one write that carries both.
    const before = fake.state.upserts.length;
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await settle();
    within(section()).getByText("Invoices");
    within(section()).getByText(", shown as a tab");
    expect(fake.state.upserts.slice(before).map((u) => u.value)).toEqual([
      { name: "Invoices", query: "invoice has:pdf", tab: true },
    ]);
  });

  it("the next person in the same app session doesn't see the last one's searches (S5)", async () => {
    const first = mount("person-a");
    await settle();
    act(() => void addSavedSearch("from:ana", 2));
    await settle();
    within(section()).getByText("from:ana");
    first.unmount();
    // Person B's Settings hold nothing; person A's session save mustn't show.
    fake.state.items = [];
    mount("person-b");
    await settle();
    expect(screen.queryByText("from:ana")).toBeNull();
  });

  it("the next person doesn't inherit the last one's tab flags (S5)", async () => {
    const first = mount("person-a");
    await settle();
    await openMenu("Fjordline");
    fireEvent.click(screen.getByRole("menuitem", { name: /Make a tab/ }));
    await settle();
    within(section()).getByText(", shown as a tab");
    first.unmount();
    // The same search id in B's Settings, without a tab: A's flag mustn't carry over.
    fake.state.items = [saved("s1", "Fjordline", "from:fjordline", 0)];
    mount("person-b");
    await settle();
    within(section()).getByText("Fjordline");
    expect(within(section()).queryByText(", shown as a tab")).toBeNull();
  });

  it("a save that fails leaves the list again, with a toast (S13)", async () => {
    mount();
    await settle();
    fake.state.failUpsert = true;
    act(() => void addSavedSearch("from:ana", 2));
    await settle();
    expect(within(section()).queryByText("from:ana")).toBeNull();
    screen.getByText("Couldn't save the search from:ana. Try again.");
  });

  it("a smart count past what the rail reads says 99+, not 100 (L12)", async () => {
    mount("person-a", { viewCounts: { snoozed: 100, followups: 4 } });
    await settle();
    const places = screen.getByRole("navigation", { name: "Mail places" });
    const snoozed = within(places)
      .getByRole("button", { name: /^Snoozed/ })
      .closest("[data-slot='nav-row']")!;
    expect(snoozed.textContent).toContain("99+");
    expect(snoozed.textContent).not.toContain("100");
    const follow = within(places)
      .getByRole("button", { name: /^Follow-ups/ })
      .closest("[data-slot='nav-row']")!;
    expect(follow.textContent).toContain("4");
  });
});
