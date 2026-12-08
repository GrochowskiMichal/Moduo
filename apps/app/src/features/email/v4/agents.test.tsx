// MV4-11: the agents line, Review, Undo all, "Agent draft" and Details' History on the
// page (specs/mail-v4.md §13, `#agents`, 2a:agents-history, AC61, AC72).

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { toast } from "sonner";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";

import { showMailPanel } from "../panels/side-panel";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { fakeAgentsOf } from "../testing/fake-engine-agents";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import {
  agentLineText,
  agentsCanReadBodies,
  agentUndoCount,
  agentWhen,
  undoAllText,
  undoAllWords,
} from "./agents-model";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { resetSearchTabsForTest } from "./saved-tabs";
import { agentHistory } from "./use-agent-history";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async (n = 12) => {
  for (let i = 0; i < n; i++) await tick();
};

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

async function mount(
  extra: MailFixtureScenario[] = [],
  opts: { v4?: boolean; open?: string } = {},
) {
  const scenario: MailFixtureScenario[] = ["v4", ...extra];
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  engine.subscribe((e) => {
    if (e.kind === "threads_changed")
      store.setState((s) => ({ threadsVersion: s.threadsVersion + 1 }));
  });
  render(
    <TooltipProvider>
      <HotkeyScope scope="email">
        <MailPage
          store={store}
          compose={createFakeCompose({ now: () => V4_NOW_MS })}
          now={() => V4_NOW_MS}
          initialThreadId={opts.open}
          v4={opts.v4 ?? true}
        />
        <Toaster />
      </HotkeyScope>
    </TooltipProvider>,
  );
  await settle();
  return { store, engine };
}

const agentsLine = () => document.querySelector<HTMLElement>("[data-agents-line]");
const review = () => document.querySelector<HTMLElement>("[data-agents-review]");
const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-thread-id="${id}"]`);
const inboxCount = () =>
  within(screen.getByRole("navigation", { name: "Mail places" }))
    .getByText("Inbox")
    .closest("button, a")?.textContent;
const inboxIds = async (engine: ReturnType<typeof createFakeMailEngine>) =>
  (await engine.listThreads({ view: { kind: "unified", role: "inbox" }, limit: 500 })).rows.map(
    (r) => r.threadId,
  );

describe("the agents line (MV4-11, #agents)", () => {
  it("tops the inbox only when an agent did something since you last looked", async () => {
    await mount(["agents"]);
    const line = agentsLine()!;
    expect(line.textContent).toContain(
      "Claude did 12 things since 9:00: 7 Done, 3 snoozed, 2 linked, 1 draft",
    );
    expect(within(line).getByRole("button", { name: "Review" })).toBeTruthy();
    expect(within(line).getByRole("button", { name: "Undo all" })).toBeTruthy();
    expect(line.textContent).not.toMatch(/·|thread|this Mac/);
    cleanup();
    await mount();
    expect(agentsLine()).toBeNull();
  });

  it("counts in neither the Inbox's count nor its rows", async () => {
    const { engine } = await mount(["agents"]);
    const withLine = { count: inboxCount(), rows: (await inboxIds(engine)).length };
    expect(agentsLine()).toBeTruthy();
    cleanup();
    const base = await mount();
    expect({ count: inboxCount(), rows: (await inboxIds(base.engine)).length }).toEqual(withLine);
  });

  it("Review lists each action with its own Undo, and the line goes once you've looked", async () => {
    const { engine } = await mount(["agents"]);
    fireEvent.click(within(agentsLine()!).getByRole("button", { name: "Review" }));
    await settle();
    const sheet = review()!;
    expect(within(sheet).getByText("What Claude did since 9:00")).toBeTruthy();
    const rows = sheet.querySelectorAll("[data-agent-action]");
    expect(rows).toHaveLength(13);
    expect(within(sheet).getAllByRole("button", { name: /^Undo .*: / })).toHaveLength(13);
    expect(sheet.textContent).toContain("Linked to Fjordline, Spring");
    expect(sheet.textContent).toContain("Claude at 9:14");
    expect(sheet.textContent).toContain("Drafted a reply");
    expect(sheet.textContent).toMatch(/Snoozed to Mon 9:00/);
    expect(agentsLine()).toBeNull();
    // One Undo puts that one back and says so on its row.
    const first = sheet.querySelector<HTMLElement>('[data-agent-action="ag-d1"]')!;
    fireEvent.click(within(first).getByRole("button"));
    await settle();
    expect(first.textContent).toContain("Undone");
    expect(await inboxIds(engine)).toContain("v4:ag1");
    expect(await inboxIds(engine)).not.toContain("v4:ag2");
    fireEvent.click(within(sheet).getByRole("button", { name: /^Close/ }));
    await settle();
    expect(review()).toBeNull();
    expect(agentsLine()).toBeNull();
  });

  it("keys pressed in Review never reach the list behind it", async () => {
    const { engine } = await mount(["agents"]);
    fireEvent.keyDown(document.body, { key: "j", code: "KeyJ" });
    await settle();
    const before = await inboxIds(engine);
    fireEvent.click(within(agentsLine()!).getByRole("button", { name: "Review" }));
    await settle();
    const first = within(review()!).getAllByRole("button", { name: /^Undo .*: / })[0]!;
    act(() => first.focus());
    for (const init of [
      { key: "Backspace", code: "Backspace" },
      { key: "e", code: "KeyE" },
      { key: "z", code: "KeyZ", metaKey: true },
      { key: "z", code: "KeyZ", ctrlKey: true },
      { key: "a", code: "KeyA", metaKey: true },
      { key: "a", code: "KeyA", ctrlKey: true },
      { key: "ArrowDown", code: "ArrowDown" },
    ])
      fireEvent.keyDown(first, init);
    await settle();
    expect(await inboxIds(engine)).toEqual(before);
    expect(document.body.textContent).not.toMatch(/\d+ selected/);
  });

  it("a failed undo changes nothing: the line and the rows stay to retry", async () => {
    const { engine } = await mount(["agents"]);
    engine.undoAgentActions = async () => {
      throw new Error("store busy");
    };
    fireEvent.click(within(agentsLine()!).getByRole("button", { name: "Undo all" }));
    await settle();
    expect(screen.getByText("Couldn't undo. Try again in a moment.")).toBeTruthy();
    expect(screen.queryByText(/^Undid|^Nothing to undo/)).toBeNull();
    expect(agentsLine()).toBeTruthy();
    fireEvent.click(within(agentsLine()!).getByRole("button", { name: "Review" }));
    await settle();
    const row = review()!.querySelector<HTMLElement>('[data-agent-action="ag-d1"]')!;
    fireEvent.click(within(row).getByRole("button"));
    await settle();
    expect(within(row).getByRole("button", { name: /^Undo / })).toBeTruthy();
  });

  it("the line comes back when Claude acts again after you looked", async () => {
    const { engine } = await mount(["agents"]);
    fireEvent.click(within(agentsLine()!).getByRole("button", { name: "Undo all" }));
    await settle();
    expect(agentsLine()).toBeNull();
    const lab = fakeAgentsOf(engine)!;
    act(() => {
      lab.queue({ id: "p", agent: "Claude", kind: "pin", threadId: "v4:t3", askedAtMs: V4_NOW_MS });
      lab.drain();
    });
    await settle();
    expect(agentsLine()?.textContent).toContain("Claude did 1 thing since 15:00: 1 pinned");
  });

  it("Undo all undoes every one and toasts once, without an Undo of its own", async () => {
    const { engine } = await mount(["agents"]);
    const undoAll = within(agentsLine()!).getByRole("button", { name: "Undo all" });
    fireEvent.click(undoAll);
    fireEvent.click(undoAll);
    await settle();
    const live = await inboxIds(engine);
    for (let i = 1; i <= 10; i++) expect(live).toContain(`v4:ag${i}`);
    expect(screen.getAllByText("Undid everything Claude did since 9:00")).toHaveLength(1);
    expect(screen.queryByText(/^Nothing to undo/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Undo$/ })).toBeNull();
    expect(agentsLine()).toBeNull();
  });

  it("a conversation you moved after Claude asked isn't applied or counted", async () => {
    const { engine } = await mount(["agentsMoved"]);
    expect(agentsLine()?.textContent).toContain(
      "Claude did 11 things since 9:00: 6 Done, 3 snoozed, 2 linked, 1 draft",
    );
    const aside = await engine.listThreads({ view: { kind: "set_aside" }, limit: 100 });
    expect(aside.rows.map((r) => r.threadId)).toContain("v4:ag1");
  });

  it("requests made while your computer was off show under since {time}", async () => {
    await mount(["agentsOff"]);
    expect(agentsLine()?.textContent).toContain(
      "Claude did 4 things since yesterday 18:20: 3 Done, 1 snoozed",
    );
  });

  it("an agent's draft marks its conversation's row and the draft", async () => {
    await mount(["agents"]);
    expect(rowOf("v4:t2")?.textContent).toContain("Agent draft");
    expect(rowOf("v4:t1")?.textContent).not.toContain("Agent draft");
  });

  it("only on the Inbox, and never with the flag off (AC72)", async () => {
    await mount(["agents"]);
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Mail places" })).getByText("Sent"),
    );
    await settle();
    expect(agentsLine()).toBeNull();
    cleanup();
    await mount(["agents"], { v4: false });
    expect(agentsLine()).toBeNull();
    expect(document.body.textContent).not.toContain("Claude did");
  });
});

describe("Details' History (2a:agents-history)", () => {
  it("shows what Claude did to the email, with times", async () => {
    const { store } = await mount(["agents"], { open: "v4:t1" });
    act(() => showMailPanel(store, "details"));
    await settle();
    const p = document.querySelector<HTMLElement>("[data-mail-panel]")!;
    const history = within(p).getByRole("region", { name: "History" }).textContent ?? "";
    expect(history).toContain("Claude pinned it");
    expect(history).toContain("8:46");
    expect(history).toContain("Claude linked it to Fjordline, Spring");
    expect(history).toContain("9:14");
  });

  it("lists your last open after the agents' actions, and nothing without one", () => {
    const at = (hm: string) => {
      const d = new Date(V4_NOW_MS);
      const [h, m] = hm.split(":").map(Number);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
    };
    const pin = {
      id: "a",
      agent: "Claude",
      kind: "pin" as const,
      threadId: "t",
      accountId: "x",
      from: "Ana Ruiz",
      subject: "S",
      askedAtMs: at("9:14"),
      appliedAtMs: at("9:14"),
    };
    expect(agentHistory([pin], at("10:44"), V4_NOW_MS)).toEqual([
      { label: "Claude pinned it", when: "9:14", agent: true },
      { label: "You opened it", when: "10:44", agent: false },
    ]);
    expect(agentHistory([], at("10:44"), V4_NOW_MS)).toEqual([]);
  });
});

describe("the agents' words", () => {
  const base = {
    agent: "Claude",
    threadId: "t",
    accountId: "x",
    from: "",
    subject: "",
    askedAtMs: V4_NOW_MS - 3_600_000,
    appliedAtMs: V4_NOW_MS,
  };
  it("drafts alone, two agents, older times", () => {
    expect(agentLineText([{ ...base, id: "1", kind: "draft" }], null, V4_NOW_MS)).toBe(
      "Claude wrote 1 draft since 14:00",
    );
    expect(
      agentLineText(
        [
          { ...base, id: "1", kind: "done" },
          { ...base, id: "2", kind: "label", agent: "Codex" },
        ],
        V4_NOW_MS - 3 * 86_400_000,
        V4_NOW_MS,
      ),
    ).toMatch(/^Claude and Codex did 2 things since \w{3} 15:00: 1 Done, 1 labelled$/);
    expect(agentLineText([], null, V4_NOW_MS)).toBeNull();
    expect(agentWhen(V4_NOW_MS - 86_400_000, V4_NOW_MS)).toBe("yesterday 15:00");
  });
  it("Undo all's toast, and the body setting off unless the account allows it", () => {
    expect(undoAllText(3, 3, "Claude", "9:00")).toBe("Undid everything Claude did since 9:00");
    expect(undoAllText(2, 3, "Claude", "9:00")).toBe("Undid 2 of 3. Your own moves stay.");
    expect(agentsCanReadBodies({})).toBe(false);
    expect(agentsCanReadBodies({ agentsReadBodies: false })).toBe(false);
    expect(agentsCanReadBodies({ agentsReadBodies: true })).toBe(true);
  });
});

describe("Mail v4 final pass: Undo all counts things and drafts apart (P14)", () => {
  it("never says everything when a draft stayed, nor counts a draft as a thing", () => {
    const of = { things: 2, drafts: 1 };
    expect(undoAllWords({ things: 2, drafts: 0 }, of, "Claude", "9:00")).toBe(
      "Undid 2 of 2 things and 0 of 1 draft. Your own moves stay.",
    );
    expect(undoAllWords({ things: 0, drafts: 1 }, of, "Claude", "9:00")).toBe(
      "Undid 0 of 2 things and the draft. Your own moves stay.",
    );
    expect(undoAllWords({ things: 2, drafts: 1 }, of, "Claude", "9:00")).toBe(
      "Undid everything Claude did since 9:00",
    );
    expect(undoAllWords({ things: 0, drafts: 0 }, of, "Claude", "9:00")).toBe(
      "Nothing to undo. Your own moves stay.",
    );
    // One kind only reads as before.
    expect(undoAllWords({ things: 0, drafts: 1 }, { things: 0, drafts: 2 }, "Claude", "9:00")).toBe(
      "Undid 1 of 2. Your own moves stay.",
    );
    expect(
      agentUndoCount([
        { kind: "draft" },
        { kind: "done" },
        { kind: "snooze" },
      ] as unknown as Parameters<typeof agentUndoCount>[0]),
    ).toEqual({ things: 2, drafts: 1 });
  });
});
