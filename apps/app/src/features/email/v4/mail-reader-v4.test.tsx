// MV4-3: Mail v4's reader on the v4 fixture world (specs/mail-v4.md §3; AC19–AC26).

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";

import { showMailPanel } from "../panels/side-panel";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { OPEN_FETCH_MS } from "../testing/fake-engine-reader-v4";
import { pinPlatform } from "../testing/platform";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { inviteNote, inviteState, summaryText, toLineV4, v4StackItems } from "./reader-model";
import { resetSearchTabsForTest } from "./saved-tabs";
import { senderToPersonal } from "./use-v4-reader";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async (n = 10) => {
  for (let i = 0; i < n; i++) await tick();
};
const wait = (ms: number) => act(async () => await new Promise((r) => setTimeout(r, ms)));

// The drawn keys are a Mac's (⇧S); windows-look.test.tsx pins Windows' words.
let unpin = () => {};
afterAll(() => unpin());
beforeAll(() => {
  unpin = pinPlatform("MacIntel");
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
beforeEach(() => {
  window.localStorage.clear();
  Object.defineProperty(window, "innerWidth", { configurable: true, get: () => 1440 });
  resetGroupedSendersForTest();
  resetSearchTabsForTest();
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

async function mountV4(extra: MailFixtureScenario[] = [], initialThreadId?: string, v4 = true) {
  const scenario: MailFixtureScenario[] = ["v4", ...extra];
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  // The controller's part: a change set re-reads (engine/controller.ts).
  engine.subscribe((e) => {
    if (e.kind === "threads_changed")
      store.setState((s) => ({ threadsVersion: s.threadsVersion + 1 }));
  });
  render(
    <TooltipProvider>
      <HotkeyScope scope="email">
        <MailPage
          store={store}
          compose={createFakeCompose()}
          now={() => V4_NOW_MS}
          initialThreadId={initialThreadId}
          v4={v4}
        />
      </HotkeyScope>
    </TooltipProvider>,
  );
  await settle();
  return { store, engine };
}

const key = (k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init });
  act(() => {
    document.body.dispatchEvent(e);
  });
  return e;
};
const reader = () => document.querySelector<HTMLElement>("[data-reader-v4]");
const title = () => reader()?.querySelector("[data-reader-title]")?.textContent;
const toolbar = () => screen.getByRole("toolbar", { name: "Conversation actions" });
const row = (id: string) => document.querySelector<HTMLElement>(`[data-thread-id="${id}"]`);

describe("the reader's words", () => {
  it("folds past five messages to the first, the earlier ones, and the newest three", () => {
    const m = (i: number) => ({ id: `m${i}` }) as never;
    const items = v4StackItems(
      Array.from({ length: 30 }, (_, i) => m(i)),
      false,
    );
    expect(items.map((x) => (x.kind === "fold" ? `fold ${x.count}` : "msg"))).toEqual([
      "msg",
      "fold 26",
      "msg",
      "msg",
      "msg",
    ]);
  });

  it("writes the summary line from the email's work", () => {
    expect(summaryText({ task: { title: "Send two harbour crops" }, more: 2 })).toBe(
      "Task: Send two harbour crops, and 2 more",
    );
    expect(summaryText({ assignedTo: "Tomasz", task: { title: "Answer Dana" }, more: 0 })).toBe(
      "Assigned to Tomasz: Answer Dana",
    );
    expect(summaryText({ assignedTo: "Tomasz", more: 1 })).toBe("Assigned to Tomasz, and 1 more");
  });

  it("names you first and folds a long to-line", () => {
    const p = (name: string, email: string) => ({ name, email });
    const msg = {
      to: [p("Maciej", "me@x.test")],
      cc: ["A", "B", "C"].map((n) => p(n, `${n}@x.test`)),
    } as never;
    expect(toLineV4(msg, new Set(["me@x.test"]))).toBe("to you, A and 2 others");
  });

  it("reads an update and a past invite as drawn", () => {
    const base = {
      uid: "u",
      method: "REQUEST" as const,
      summary: "Lumen kickoff",
      startMs: V4_NOW_MS + 3_600_000,
      endMs: V4_NOW_MS + 7_200_000,
      location: "Google Meet",
      organizer: { name: "Priya Raman", email: "p@x.test" },
      myStatus: "ACCEPTED" as const,
      canRsvp: true,
      previousStartMs: V4_NOW_MS,
    };
    const ctx = { nowMs: V4_NOW_MS, calendar: true };
    expect(inviteState(base, ctx)).toBe("updated");
    expect(inviteNote(base, "updated", { nowMs: V4_NOW_MS, clash: null })).toBe(
      "Priya moved it one hour later",
    );
  });
});

describe("Mail v4's reader", () => {
  it("Full: ↵ opens it with its toolbar, j moves inside, Esc goes back to the row (AC19, AC20)", async () => {
    await mountV4();
    fireEvent.click(row("v4:t1")!);
    await settle();
    expect(title()).toBe("Spring campaign: hero photos and the launch date");
    const bar = toolbar();
    const names = within(bar)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim());
    expect(names.slice(0, 7)).toEqual([
      "InboxEsc",
      "Done",
      "Snooze",
      "Set aside",
      "Reply",
      "Task",
      "More actions",
    ]);
    // Personal's order (Tabs is a new person's layout).
    expect(within(bar).getByText(/^1 of \d+$/)).toBeTruthy();
    // No list in Full while an email is open; the old back row is gone.
    expect(document.querySelector('[data-mail-pane="list"]')).toBeNull();
    key("j");
    await settle();
    expect(title()).toBe("Can we meet next week about the rebrand?");
    expect(within(toolbar()).getByText(/^2 of \d+$/)).toBeTruthy();
    key("Escape");
    await settle();
    expect(reader()).toBeNull();
    expect(row("v4:t2")).toBeTruthy();
    expect(row("v4:t2")!.outerHTML).toMatch(/aria-current|aria-selected="true"|data-cursor/);
  });

  it("draws each sender's initials on their hue, as the list does (#reader)", async () => {
    await mountV4();
    const listHue = row("v4:t1")!.querySelector("[data-avatar]")!.getAttribute("data-label");
    fireEvent.click(row("v4:t1")!);
    await settle();
    const ana = reader()!.querySelectorAll(
      'article[aria-label="Message from Ana Ruiz"] [data-label]',
    );
    expect(ana.length).toBeGreaterThan(0);
    expect(ana[0]!.getAttribute("data-label")).toBe(listHue);
    expect(listHue).not.toBe("gray");
  });

  it("the ⋯ menu holds the drawn actions with their keys, today's four at the end (AC20)", async () => {
    await mountV4([], "v4:t1");
    const more = within(toolbar()).getByRole("button", { name: "More actions" });
    fireEvent.keyDown(more, { key: "Enter" });
    await settle();
    const items = screen.getAllByRole("menuitem").map((i) => i.textContent);
    expect(items).toEqual([
      "Pinp",
      "Remind if no replyw",
      "Link to…l",
      "Noten",
      "Schedule⇧C",
      "Discuss in chat⇧D",
      "Assign to a teammate@",
      "Reply alla",
      "Forwardf",
      "Move to…m",
      "Group mail from Ana Ruiz",
      expect.stringMatching(/^Print or Save as PDF(⌘P|Ctrl\+P)$/),
      "Mark unreadu",
      "Mute",
      "Report spam",
      "Delete#",
    ]);
    // Esc closes the menu, not the email.
    key("Escape");
    await settle();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(reader()).toBeTruthy();
  });

  it("one summary line under the subject opens the right panel; no chip row (AC21)", async () => {
    const { store } = await mountV4([], "v4:t1");
    store.setState({ panel: null });
    await settle();
    const line = reader()!.querySelector<HTMLButtonElement>("[data-reader-summary]")!;
    expect(line.textContent).toBe("Task: Send two harbour crops to Ana, and 4 more");
    expect(reader()!.querySelector("[data-chip-row]")).toBeNull();
    fireEvent.click(line);
    await settle();
    expect(store.getState().panel).not.toBeNull();
  });

  it("folds a 30-message conversation to 26 earlier (AC22)", async () => {
    await mountV4([], "v4:x1");
    expect(reader()!.querySelector("[data-reader-people]")?.textContent).toBe(
      "30 messages from 7 people",
    );
    const fold = within(reader()!).getByRole("button", { name: /26 earlier/ });
    expect(reader()!.querySelector("[data-reader-summary]")?.textContent).toBe(
      "Assigned to Tomasz, and 1 more",
    );
    fireEvent.click(fold);
    await settle();
    expect(within(reader()!).queryByRole("button", { name: /earlier/ })).toBeNull();
  });

  it("a newsletter names its trackers and its sender with Unsubscribe (AC22)", async () => {
    await mountV4([], "v4:r1");
    const text = reader()!.textContent ?? "";
    expect(text).toContain("2 trackers blocked. Images load through Moduo.");
    expect(text).toContain("Field Notes, weekly. You opened 2 of the last 10.");
    expect(within(reader()!).getByRole("button", { name: "Unsubscribe" })).toBeTruthy();
    // No reply row on a newsletter's message.
    expect(within(reader()!).queryByRole("group", { name: "Message actions" })).toBeNull();
  });

  it("couldn't download says so with Retry, and Retry brings the body (AC23)", async () => {
    await mountV4(["bodyError"], "v4:t1");
    expect(reader()!.textContent).toContain(
      "Couldn't download this email. Google's server timed out.",
    );
    fireEvent.click(within(reader()!).getByRole("button", { name: "Retry" }));
    await settle();
    expect(reader()!.textContent).not.toContain("Couldn't download");
    expect(reader()!.textContent).toContain("Legal also needs the final copy");
  });

  it("offline, a body that isn't here says it comes in when you're online (AC23)", async () => {
    await mountV4(["bodyOffline"]);
    const head = document.querySelector<HTMLElement>("[data-thread-id]")!;
    fireEvent.click(head);
    await settle();
    expect(reader()!.textContent).toContain(
      "This email's text isn't on this computer yet. It comes in when you're online.",
    );
  });

  it("Split with nothing open says so with its keys (AC23)", async () => {
    await mountV4();
    fireEvent.click(screen.getByRole("button", { name: "Display" }));
    await tick();
    fireEvent.click(screen.getByRole("radio", { name: "Split" }));
    await settle();
    expect(screen.getByText("Nothing open")).toBeTruthy();
    fireEvent.click(row("v4:t1")!);
    await settle();
    // Split: no Back and no position on the toolbar.
    expect(within(toolbar()).queryByText(/of 12/)).toBeNull();
    expect(within(toolbar()).queryByText("Inbox")).toBeNull();
  });

  it("j never shows a loading body with read-ahead; a far jump does (AC24)", async () => {
    await mountV4(["pendingBodies"]);
    fireEvent.click(row("v4:t1")!);
    await settle();
    // The opened body and its neighbours' (read ahead) arrive after one fetch's time.
    await wait(OPEN_FETCH_MS + 20);
    await settle();
    expect(reader()!.querySelector('[aria-label="Downloading this email"]')).toBeNull();
    key("j");
    // The next one is already here: no skeleton, not even for a frame.
    expect(title()).toBe("Can we meet next week about the rebrand?");
    expect(reader()!.querySelector('[aria-label="Downloading this email"]')).toBeNull();
    expect(reader()!.textContent).toContain("We'd love an hour");
    // Control: far down the list nothing was read ahead.
    key("Escape");
    await settle();
    fireEvent.click(row("v4:t6")!);
    await settle(2);
    expect(reader()!.querySelector('[aria-label="Downloading this email"]')).toBeTruthy();
  });

  it("e in Full opens the next email and the position follows (the core loop)", async () => {
    await mountV4();
    fireEvent.click(row("v4:t1")!);
    await settle();
    const before = within(toolbar()).getByText(/^1 of \d+$/).textContent ?? "";
    key("e");
    await settle();
    expect(title()).toBe("Can we meet next week about the rebrand?");
    const total = Number(before.split(" of ")[1]);
    expect(within(toolbar()).getByText(`1 of ${total - 1}`)).toBeTruthy();
  });

  it("Move to Personal saves the sender's override as the engine reads it", () => {
    expect(senderToPersonal(" GitHub@Example.com ")).toEqual({
      kind: "sender_override",
      value: { address: "github@example.com", section: "personal" },
    });
  });

  it("a teammate's finished task offers Also mark the email as Done (AC25)", async () => {
    await mountV4([], "v4:t4");
    expect(reader()!.textContent).toContain(
      "Tomasz finished this at 14:20: “Answer Dana's two questions”",
    );
    fireEvent.click(within(reader()!).getByRole("button", { name: /Also mark the email as Done/ }));
    await settle();
    expect(title()).not.toBe("Proposal for Q1 retainer");
    // In Archive the line stays, without the Done offer (edge cases).
    fireEvent.click(screen.getByRole("button", { name: /^Archived/ }));
    await settle();
    fireEvent.click(row("v4:t4")!);
    await settle();
    expect(reader()!.textContent).toContain("Tomasz finished this");
    expect(within(reader()!).queryByRole("button", { name: /Also mark/ })).toBeNull();
  });

  it("an invite shows its bar and Today on its date; y accepts (AC26)", async () => {
    const { store } = await mountV4([], "v4:t3");
    store.setState({ panel: "contact" });
    await settle();
    const bar = screen.getByRole("region", { name: "Invitation" });
    expect(bar.textContent).toContain("Thursday 27 Nov, 14:00 – 15:00");
    expect(bar.textContent).toContain("Google Meet with Priya Raman and 3 others");
    expect(bar.textContent).toContain("overlaps Harbour Bank review");
    const panel = document.querySelector("[data-mail-panel]")!;
    expect(panel.getAttribute("data-mail-panel")).toBe("today");
    expect(panel.textContent).toContain("Thu 27 Nov");
    expect(panel.querySelector('[data-day-event="ghost"]')?.textContent).toContain("Not answered");
    expect(panel.querySelector('[data-day-event="clash"]')?.textContent).toContain(
      "overlaps the invite",
    );
    key("y");
    await settle();
    expect(bar.getAttribute("data-invite-state")).toBe("answered");
    expect(bar.textContent).toContain("Accepted");
    // ⌥2 (or any view asked for) ends the invite's day.
    act(() => showMailPanel(store, "contact"));
    await settle();
    expect(document.querySelector("[data-mail-panel]")?.getAttribute("data-mail-panel")).toBe(
      "contact",
    );
  });

  it("answering an updated invite answers the new time", async () => {
    await mountV4(["inviteUpdated"], "v4:t3");
    fireEvent.click(screen.getByRole("button", { name: /^Accept/ }));
    await settle();
    expect(
      screen.getByRole("region", { name: "Invitation" }).getAttribute("data-invite-state"),
    ).toBe("answered");
  });

  const VARIANTS: [MailFixtureScenario[], string, RegExp][] = [
    [["inviteNoCal"], "nocal", /Connect a calendar to answer here/],
    [["inviteRecurring"], "recurring", /Every Thursday from 27 Nov/],
    [["inviteAnswered"], "answered", /You accepted on Mon 24 Nov.*Accepted.*Change/],
    [["inviteUpdated"], "updated", /Priya moved it one hour later.*Was accepted/],
    [["inviteCancelled"], "cancelled", /Priya cancelled this event.*Remove from calendar/],
    [["invitePast"], "past", /This was last week/],
  ];
  for (const [scenario, state, text] of VARIANTS) {
    it(`draws the ${state} invite (AC26)`, async () => {
      await mountV4(scenario, "v4:t3");
      const bar = screen.getByRole("region", { name: "Invitation" });
      expect(bar.getAttribute("data-invite-state")).toBe(state);
      expect(bar.textContent).toMatch(text);
      if (state === "past") expect(within(bar).queryByRole("button")).toBeNull();
    });
  }

  it("a recurring invite asks which first; a failed answer says so; offline it waits (AC26)", async () => {
    await mountV4(["inviteRecurring"], "v4:t3");
    fireEvent.click(screen.getByRole("button", { name: /^Accept/ }));
    await settle();
    expect(screen.getByText("Accept which?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Only Thu 27 Nov/ }));
    await settle();
    expect(screen.getByRole("region", { name: "Invitation" }).textContent).toContain("Accepted");
    cleanup();

    await mountV4(["rsvpFails"], "v4:t3");
    fireEvent.click(screen.getByRole("button", { name: /^Accept/ }));
    await settle();
    expect(screen.getByRole("alert").textContent).toContain(
      "Your answer couldn't be sent to Priya. Google said: try again later.",
    );
    cleanup();

    await mountV4(["offline"], "v4:t3");
    fireEvent.click(screen.getByRole("button", { name: /^Accept/ }));
    await settle();
    expect(screen.getByRole("region", { name: "Invitation" }).textContent).toContain(
      "Sends to Priya when you're back online",
    );
  });

  it("v4's reader keys stay the browser's while v4 is off", async () => {
    await mountV4([], "v4:t1", false);
    const e = key("p", { metaKey: true, ctrlKey: true });
    expect(e.defaultPrevented).toBe(false);
  });
});
