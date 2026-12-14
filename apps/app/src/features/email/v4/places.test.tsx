// MV4-9: Mail v4's other places on the page (specs/mail-v4.md §12; AC58–AC60, AC72):
// each place is a list in the v4 row style with its own chip and its own empty line;
// Send again on a Sent row opens a copy as a new draft; Allow and Block only in New
// senders; Recently seen lists the last 20 you opened and where each went; an account's
// Archive ends with what isn't on this computer and Load more history; Move filters
// folders and offers a new one; folders rename and delete (delete asks first);
// Subscriptions opens only from the Newsletters tab's menu.

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { toast } from "sonner";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import { formatTime } from "@/lib/time-format";

import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { SignedIn, TEST_PERSON } from "../testing/signed-in";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import * as actualNewSenders from "../ui/new-senders-panel" with { rstest: "importActual" };
import { resetGroupedSendersForTest } from "./grouped-senders";
import { backText } from "./places-model";
import { noteOpened, readRecentlySeen } from "./recently-seen";
import { resetSearchTabsForTest } from "./saved-tabs";

// Allow and Block save the decision in Settings; the test has no Settings behind it.
rs.mock("../ui/new-senders-panel", () => ({
  ...actualNewSenders,
  saveSenderSetting: async () => undefined,
}));

const D = new Date(V4_NOW_MS);
const at = (day: number, h: number, m = 0) =>
  new Date(D.getFullYear(), D.getMonth(), D.getDate() + day, h, m).getTime();

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async (n = 12) => {
  for (let i = 0; i < n; i++) await tick();
};

function press(key: string, init: KeyboardEventInit = {}) {
  const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key;
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ...init }),
    );
  });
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
  window.localStorage.clear();
  Object.defineProperty(window, "innerWidth", { configurable: true, get: () => 1440 });
  resetGroupedSendersForTest();
  resetSearchTabsForTest();
});
afterEach(() => {
  act(() => void toast.dismiss());
  cleanup();
  window.localStorage.clear();
});

async function mount(extra: string[] = [], opts: { v4?: boolean; screener?: boolean } = {}) {
  const scenario = ["v4", ...extra] as MailFixtureScenario[];
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  if (opts.screener) store.setState((s) => ({ behavior: { ...s.behavior, screener: true } }));
  engine.subscribe((e) => {
    if (e.kind === "threads_changed")
      store.setState((s) => ({ threadsVersion: s.threadsVersion + 1 }));
    if (e.kind === "sync_status")
      store.setState((s) => ({
        accounts: s.accounts.map((a) =>
          a.id === e.accountId ? { ...a, syncState: e.state, backfillProgress: e.progress } : a,
        ),
      }));
  });
  render(
    <SignedIn>
      <TooltipProvider>
        <HotkeyScope scope="email">
          <MailPage
            store={store}
            compose={createFakeCompose({ now: () => V4_NOW_MS })}
            now={() => V4_NOW_MS}
            v4={opts.v4 ?? true}
          />
          <Toaster />
        </HotkeyScope>
      </TooltipProvider>
    </SignedIn>,
  );
  await settle();
  return { store, engine };
}

const places = () => screen.getByRole("navigation", { name: "Mail places" });
const footer = () =>
  screen.getByRole("navigation", { name: "Archived, deleted, spam and recently seen" });
const list = () => document.querySelector<HTMLElement>('[data-mail-pane="list"]')!;
const row = (id: string) => document.querySelector<HTMLElement>(`[data-thread-id="${id}"]`);
const rowIds = () =>
  [...document.querySelectorAll<HTMLElement>("[data-mail-row]")].map((r) => r.dataset.threadId);
const flag = (id: string, kind: string) =>
  row(id)?.querySelector<HTMLElement>(`[data-flag="${kind}"]`) ?? null;
const again = (id: string) =>
  row(id)?.querySelector<HTMLElement>('[data-row-action="Send again"]') ?? null;

async function go(name: string) {
  fireEvent.click(within(places()).getByText(name));
  await settle();
}

describe("each place's rows and chips (AC58)", () => {
  it('Snoozed: "Back tomorrow 9:00" stands out, "Back Mon 1 Dec, 9:00" after it', async () => {
    await mount();
    await go("Snoozed");
    within(list()).getByRole("heading", { name: "Snoozed" });
    expect(rowIds()).toEqual(["v4:s1", "v4:s2"]);
    expect(flag("v4:s1", "back")?.textContent).toBe(`Back tomorrow ${formatTime(at(1, 9))}`);
    expect(flag("v4:s1", "back")?.className).toContain("ring-hairline");
    expect(flag("v4:s2", "back")?.textContent).toBe(backText(at(6, 9), V4_NOW_MS));
    expect(flag("v4:s2", "back")?.textContent).toMatch(/^Back Mon /);
    expect(flag("v4:s2", "back")?.className).not.toContain("ring-hairline");
  });

  it('Follow-ups: "No reply, due today" and "Remind Thu", rows read "To Sam Oduya"', async () => {
    await mount();
    await go("Follow-ups");
    expect(rowIds()).toEqual(["v4:f1", "v4:f2"]);
    expect(row("v4:f1")?.querySelector("[data-row-who]")?.textContent).toContain("To Sam Oduya");
    expect(flag("v4:f1", "followup")?.textContent).toBe("No reply, due today");
    expect(row("v4:f2")?.querySelector("[data-row-who]")?.textContent).toContain("To Priya Raman");
    expect(flag("v4:f2", "followup")?.textContent).toBe("Remind Thu");
  });

  it('Drafts: "To Sam Oduya" with "Agent draft", then "To Ana Ruiz"', async () => {
    await mount();
    await go("Drafts");
    expect(row("v4:d1")?.querySelector("[data-row-who]")?.textContent).toContain("To Sam Oduya");
    expect(flag("v4:d1", "agent")?.textContent).toBe("Agent draft");
    expect(row("v4:d2")?.querySelector("[data-row-who]")?.textContent).toContain("To Ana Ruiz");
  });

  it('Sent: "To Marco Bellini", never your own name, and no explainer line', async () => {
    await mount();
    await go("Sent");
    const who = row("v4:se1")?.querySelector("[data-row-who]")?.textContent ?? "";
    expect(who).toContain("To Marco Bellini");
    expect(who).not.toContain("Maciej");
    // No explainer line over Sent (Mike's list 14), and no Send again chip on every row
    // (15): it's a hover action. Sent today isn't offered again; yesterday's report is.
    expect(list().textContent).not.toContain("Send again");
    expect(again("v4:se1")).toBeNull();
    expect(again("v4:se2")?.getAttribute("title")).toBe("Send again opens a copy as a new draft");
  });

  it("Send again on a Sent row opens a copy as a new draft", async () => {
    await mount();
    await go("Sent");
    fireEvent.click(again("v4:se2")!);
    await settle(20);
    const column = document.querySelector("[data-v4-new-email]") as HTMLElement;
    expect(within(column).getByRole("textbox", { name: "Subject" })).toHaveProperty(
      "value",
      "Monthly report for October",
    );
    expect(within(column).getByText("Ana Ruiz")).toBeTruthy();
  });
});

describe("a Sent conversation opened (#sent-late)", () => {
  it("its toolbar has Send again and Forward in place of Done, Snooze, Reply and Task", async () => {
    await mount();
    await go("Sent");
    fireEvent.click(row("v4:se2")!);
    await settle(20);
    const bar = screen.getByRole("toolbar", { name: "Conversation actions" });
    expect(within(bar).getByRole("button", { name: "Send again" })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: "Forward" })).toBeTruthy();
    expect(within(bar).queryByRole("button", { name: "Done" })).toBeNull();
    expect(within(bar).queryByRole("button", { name: "Reply" })).toBeNull();
    // Your own message reads "You", as the frame names it.
    expect(document.querySelector('article[aria-label="Message from You"]')).toBeTruthy();
    fireEvent.click(within(bar).getByRole("button", { name: "Send again" }));
    await settle(20);
    const column = document.querySelector("[data-v4-new-email]") as HTMLElement;
    expect(within(column).getByRole("textbox", { name: "Subject" })).toHaveProperty(
      "value",
      "Monthly report for October",
    );
  });

  it("the Inbox's toolbar keeps Done, Snooze, Set aside, Reply and Task", async () => {
    await mount();
    fireEvent.click(row("v4:t1")!);
    await settle(20);
    const bar = screen.getByRole("toolbar", { name: "Conversation actions" });
    expect(within(bar).getByRole("button", { name: "Done" })).toBeTruthy();
    expect(within(bar).queryByRole("button", { name: "Send again" })).toBeNull();
  });
});

describe("New senders (Allow y, Block b, only there)", () => {
  it("rows show the address with Allow and Block; Allow lets the sender in", async () => {
    await mount(["newSenders"], { screener: true });
    await go("New senders");
    expect(rowIds()).toEqual(["v4:j1", "v4:t7"]);
    const jonas = row("v4:j1")!;
    expect(jonas.textContent).toContain("jonas");
    expect(jonas.querySelector('[data-row-action="Allow"]')?.textContent).toContain("y");
    expect(jonas.querySelector('[data-row-action="Block"]')?.textContent).toContain("b");
    fireEvent.click(jonas.querySelector('[data-row-action="Allow"]')!);
    await settle(20);
    expect(rowIds()).toEqual(["v4:t7"]);
  });

  it("y on the selected row allows it", async () => {
    await mount(["newSenders"], { screener: true });
    await go("New senders");
    fireEvent.click(row("v4:t7")!);
    await settle();
    press("Escape");
    await settle();
    press("y");
    await settle(20);
    expect(rowIds()).toEqual(["v4:j1"]);
  });

  it("no other place draws Allow or Block", async () => {
    await mount(["newSenders"], { screener: true });
    expect(document.querySelector('[data-row-action="Allow"]')).toBeNull();
    await go("Snoozed");
    expect(document.querySelector('[data-row-action="Allow"]')).toBeNull();
  });
});

describe("Recently seen (g r)", () => {
  it("lists what you opened, newest first, each with where it went", async () => {
    await mount(["recent"]);
    fireEvent.click(within(footer()).getByRole("button", { name: "Recently seen" }));
    await settle(20);
    within(list()).getByRole("heading", { name: "Recently seen" });
    expect(list().textContent).toContain("What you opened lately, wherever it went");
    expect(rowIds()).toEqual(["v4:t4", "v4:n2", "v4:t3"]);
    expect(flag("v4:t4", "done")?.textContent).toBe(
      `Done at ${formatTime(at(0, 10, 51))}, in Archive`,
    );
    expect(flag("v4:t3", "in")?.textContent).toBe("In Inbox");
  });

  it("g r goes there, and opening a conversation puts it first next time", async () => {
    await mount();
    fireEvent.click(row("v4:t2")!);
    await settle();
    press("Enter");
    await settle();
    press("Escape");
    await settle();
    press("g");
    press("r");
    await settle(20);
    within(list()).getByRole("heading", { name: "Recently seen" });
    expect(rowIds()[0]).toBe("v4:t2");
  });

  it("keeps the last 20", () => {
    for (let i = 0; i < 25; i++) noteOpened(TEST_PERSON, `v4:x${i}`, i);
    const seen = readRecentlySeen(TEST_PERSON);
    expect(seen).toHaveLength(20);
    expect(seen[0]?.id).toBe("v4:x24");
    expect(seen.at(-1)?.id).toBe("v4:x5");
  });

  it("is per person: someone else signed in on this computer sees none of it", () => {
    noteOpened(TEST_PERSON, "v4:t1", 1);
    expect(readRecentlySeen("someone-else")).toEqual([]);
    expect(readRecentlySeen(null)).toEqual([]);
  });
});

describe("empty lines (2a:places-empty)", () => {
  it('Snoozed says "Nothing snoozed" and what s does', async () => {
    const { engine } = await mount();
    await engine.applyOp({ kind: "unsnooze", threadIds: ["v4:s1", "v4:s2"] });
    await go("Snoozed");
    const empty = list().querySelector<HTMLElement>("[data-place-empty='snoozed']")!;
    within(empty).getByRole("heading", { name: "Nothing snoozed" });
    expect(empty.querySelector("p")?.textContent).toBe(
      "h on an email hides it until the time you pick.",
    );
  });

  it("Spam has its own", async () => {
    await mount();
    fireEvent.click(within(footer()).getByRole("button", { name: "Spam" }));
    await settle();
    expect(list().querySelector("[data-place-empty='spam']")?.textContent).toContain("No spam");
  });
});

async function scopeNorthwind() {
  fireEvent.click(within(places()).getByRole("button", { name: /^Northwind Studio/ }));
  await settle();
}

describe("the end of an account's Archive (AC60)", () => {
  it("all accounts together: only the account missing older mail, as drawn", async () => {
    await mount();
    fireEvent.click(within(footer()).getByRole("button", { name: "Archived" }));
    await settle(20);
    const ends = [...list().querySelectorAll<HTMLElement>("[data-archive-history]")];
    expect(ends.map((e) => e.dataset.archiveHistory)).toEqual(["acc-northwind"]);
    expect(ends[0]?.textContent).toContain("Mail before Sep 2023 isn't on this computer");
  });

  it("says what isn't on this computer, with Load more history", async () => {
    await mount();
    await scopeNorthwind();
    fireEvent.click(within(footer()).getByRole("button", { name: "Archived" }));
    await settle(20);
    const end = list().querySelector<HTMLElement>("[data-archive-history='acc-northwind']")!;
    expect(end.textContent).toContain("Mail before Sep 2023 isn't on this computer");
    fireEvent.click(within(end).getByRole("button", { name: "Load more history" }));
    await settle(20);
    expect(end.querySelector("[role='progressbar']")).toBeTruthy();
  });

  it('shows how far it has come: "Bringing in 2021–2023: 4,120 of 9,800"', async () => {
    await mount(["backfill"]);
    await scopeNorthwind();
    fireEvent.click(within(footer()).getByRole("button", { name: "Archived" }));
    await settle(20);
    const end = list().querySelector<HTMLElement>("[data-archive-history='acc-northwind']")!;
    expect(end.textContent).toContain("Bringing in 2021–2023: 4,120 of 9,800");
    within(end).getByRole("button", { name: "Load more history" });
  });
});

describe("Mail v4 final pass: places (L13, L15)", () => {
  it("an empty Archive still says what isn't on this computer, under its empty line (L15)", async () => {
    const { engine } = await mount();
    const archived = (
      await engine.listThreads({ view: { kind: "unified", role: "archive" }, limit: 200 })
    ).rows.filter((r) => r.accountId === "acc-northwind");
    await engine.applyOp({ kind: "undone", threadIds: archived.map((r) => r.threadId) });
    await settle();
    await scopeNorthwind();
    fireEvent.click(within(footer()).getByRole("button", { name: "Archived" }));
    await settle(20);
    expect(list().querySelector("[data-place-empty='archive']")).toBeTruthy();
    const end = list().querySelector<HTMLElement>("[data-archive-history='acc-northwind']");
    expect(end?.textContent).toContain("Mail before Sep 2023 isn't on this computer");
  });

  it("an account that can't load never blanks Recently seen's empty line (L13)", async () => {
    await mount(["error"]);
    fireEvent.click(within(footer()).getByRole("button", { name: "Recently seen" }));
    await settle(20);
    expect(list().querySelector("[data-place-empty='recent']")).toBeTruthy();
  });

  it("an account that can't load never blanks another account's empty place (L13)", async () => {
    await mount(["error"]);
    fireEvent.click(within(places()).getByRole("button", { name: /^Home/ }));
    await settle();
    fireEvent.click(within(footer()).getByRole("button", { name: "Spam" }));
    await settle(20);
    expect(list().querySelector("[data-place-empty='spam']")?.textContent).toContain("No spam");
    expect(screen.queryByText(/Northwind Studio's mail couldn't load/)).toBeNull();
  });
});

describe("Move and folders (AC59)", () => {
  it("m filters the folders as you type and offers a new one", async () => {
    const { engine } = await mount();
    fireEvent.click(row("v4:t5")!);
    await settle();
    press("Escape");
    await settle();
    press("m");
    await settle();
    const dialog = screen.getByRole("dialog", { name: "Move 1 conversation" });
    const field = within(dialog).getByRole("textbox", { name: "Folder" });
    fireEvent.change(field, { target: { value: "inv" } });
    const options = within(dialog)
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(options[0]).toContain("Invoices");
    expect(options[1]).toBe("Invoices / 2026");
    expect(options[2]).toBe("New folder “inv”");
    // ↓ ↓ ↵ makes the folder and moves the email there.
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "Enter" });
    await settle(20);
    expect(screen.queryByRole("dialog", { name: "Move 1 conversation" })).toBeNull();
    const boxes = await engine.listMailboxes("acc-northwind");
    const inv = boxes.find((b) => b.path === "inv");
    expect(inv?.total).toBe(1);
    expect(row("v4:t5")).toBeNull();
  });

  it("deleting the folder you're in goes to the account's Archive, where its mail went (G5)", async () => {
    const { engine } = await mount();
    await engine.applyOp({
      kind: "move",
      threadIds: ["v4:t5"],
      args: { mailboxId: "acc-northwind:folder:invoices" },
    });
    await settle();
    fireEvent.click(
      within(places()).getByRole("button", { name: "Show folders for Northwind Studio" }),
    );
    await settle();
    fireEvent.click(within(places()).getByRole("button", { name: /^Invoices( \d+)?$/ }));
    await settle(20);
    within(list()).getByRole("heading", { name: "Invoices" });
    const more = within(places()).getByRole("button", { name: "Invoices options" });
    fireEvent.keyDown(more, { key: "Enter" });
    await settle();
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete folder…" }));
    await settle();
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete folder" }),
    );
    await settle(30);
    within(list()).getByRole("heading", { name: "Archive" });
    expect(row("v4:t5")).toBeTruthy();
  });

  it("a folder renames in place and deletes after asking, its mail going to Archive", async () => {
    const { engine } = await mount();
    await engine.applyOp({
      kind: "move",
      threadIds: ["v4:t5"],
      args: { mailboxId: "acc-northwind:folder:invoices" },
    });
    await settle();
    fireEvent.click(
      within(places()).getByRole("button", { name: "Show folders for Northwind Studio" }),
    );
    await settle();
    const more = within(places()).getByRole("button", { name: "Invoices options" });
    fireEvent.keyDown(more, { key: "Enter" });
    await settle();
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete folder…" }));
    await settle();
    const ask = screen.getByRole("alertdialog");
    expect(ask.textContent).toContain("Delete the folder Invoices?");
    expect(ask.textContent).toContain(
      "Its 1 conversation moves to Archive in Northwind Studio. Nothing is deleted.",
    );
    fireEvent.click(within(ask).getByRole("button", { name: "Delete folder" }));
    await settle(20);
    const boxes = await engine.listMailboxes("acc-northwind");
    expect(boxes.some((b) => b.path === "Invoices")).toBe(false);
    const archive = await engine.listThreads({
      view: { kind: "unified", role: "archive" },
      limit: 50,
    });
    expect(archive.rows.some((r) => r.threadId === "v4:t5")).toBe(true);

    // Rename in place: the row shows the path; what's typed names the folder itself.
    const nested = within(places()).getByRole("button", { name: "Invoices / 2026 options" });
    fireEvent.keyDown(nested, { key: "Enter" });
    await settle();
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    await settle();
    const field = document.querySelector<HTMLInputElement>("[data-slot='nav-row-input']")!;
    fireEvent.change(field, { target: { value: "Invoices / 2027" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await settle(20);
    const paths = (await engine.listMailboxes("acc-northwind")).map((b) => b.path);
    expect(paths).toContain("Invoices/2027");
    within(places()).getByText("Invoices / 2027");
  });

  it("with v4 off, Move is today's dialog (AC72)", async () => {
    await mount([], { v4: false });
    fireEvent.click(row("v4:t5")!);
    await settle();
    press("m");
    await settle();
    expect(screen.getByRole("dialog", { name: "Move to folder" })).toBeTruthy();
  });
});

describe("Subscriptions (call 63 a)", () => {
  it("opens only from the Newsletters tab's menu, as v4 rows", async () => {
    await mount(["subscriptions"]);
    expect(within(places()).queryByText("Subscriptions")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "Newsletters tab menu" }), {
      key: "Enter",
    });
    await settle();
    fireEvent.click(screen.getByRole("menuitem", { name: "Manage subscriptions" }));
    await settle(20);
    const subs = document.querySelector<HTMLElement>("[data-mail-subscriptions]")!;
    within(subs).getByRole("heading", { name: "Subscriptions" });
    const fn = subs.querySelector<HTMLElement>("[data-subscription='hello@fieldnotes.example']")!;
    expect(fn.textContent).toContain("Field Notes");
    expect(fn.textContent).toContain("Weekly, opened 2 of 10");
    within(fn).getByRole("button", { name: "Unsubscribe from Field Notes" });
    expect(subs.textContent).toContain("Daily, opened 12 of 30");
    expect(subs.textContent).not.toMatch(/·|thread/);
  });
});
