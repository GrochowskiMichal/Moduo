// MV4-7: Send later and the Outbox on the page (specs/mail-v4.md §6; AC4, AC33,
// AC36–AC38, AC72). The Outbox shows only while it holds mail; its rows read "To Ana
// Ruiz" with when they send; an opened one has Send now and Change time; a failed one
// says why with Retry now; a late send says so; quitting with mail due asks once.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";

import { GlobalBottomBar } from "@/components/app/global-bottom-bar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import { formatTime } from "@/lib/time-format";

import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { buildOutbox } from "./outbox-model";
import { resetSearchTabsForTest } from "./saved-tabs";
import { useV4QuitGuard } from "./use-v4-outbox";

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

const D = new Date(V4_NOW_MS);
const at = (day: number, h: number, m = 0) =>
  new Date(D.getFullYear(), D.getMonth(), D.getDate() + day, h, m).getTime();

async function mount(
  extra: string[] = [],
  v4 = true,
  tweak?: (compose: ReturnType<typeof createFakeCompose>) => Promise<void>,
) {
  const scenario = ["v4", ...extra] as MailFixtureScenario[];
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
  const compose = createFakeCompose({ now: () => V4_NOW_MS, scenario: scenario as never });
  await tweak?.(compose);
  render(
    <TooltipProvider>
      <HotkeyScope scope="email">
        <MailPage store={store} compose={compose} now={() => V4_NOW_MS} v4={v4} />
        <GlobalBottomBar />
        <Toaster />
      </HotkeyScope>
    </TooltipProvider>,
  );
  await settle();
  return { store, engine, compose };
}

const places = () => screen.getByRole("navigation", { name: "Mail places" });
const outboxPlace = () => within(places()).queryByText("Outbox")?.closest("[data-slot='nav-row']");
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-thread-id]")];

async function openOutbox() {
  fireEvent.click(within(places()).getByText("Outbox"));
  await settle();
}

describe("the Outbox place (AC4, AC36)", () => {
  it("shows only while it holds mail", async () => {
    await mount();
    expect(within(places()).queryByText("Outbox")).toBeNull();
    cleanup();
    await mount(["outbox"]);
    expect(within(places()).getByText("Outbox")).toBeTruthy();
    expect(outboxPlace()?.textContent).toContain("2");
  });

  it('lists each scheduled email as "To Ana Ruiz" with when it sends', async () => {
    await mount(["outbox"]);
    await openOutbox();
    const [ana, marco] = rows();
    expect(ana?.textContent).toContain("To Ana Ruiz");
    // The time once, in the date slot; the condition isn't repeated on each row (D11).
    expect(ana?.textContent).toContain(formatTime(at(6, 9)));
    expect(ana?.querySelector("[data-flag='sends']")).toBeNull();
    expect(ana?.textContent).not.toContain("Sends while Moduo is open on this computer");
    expect(marco?.textContent).toContain("To Marco Bellini");
    expect(marco?.textContent).toContain(`Tomorrow ${formatTime(at(1, 9))}`);
    // Not conversations: no hover triage on them.
    expect(ana?.querySelector("[data-row-actions]")).toBeNull();
  });
});

describe("Send later from the composer (#send-later, AC36)", () => {
  it("says when it goes, with Undo; the email waits in the Outbox with its time", async () => {
    const { compose } = await mount();
    fireEvent.click(document.querySelector('[data-thread-id="v4:t1"]')!);
    await settle();
    press("r");
    await settle(20);
    fireEvent.keyDown(screen.getByRole("button", { name: "Send later" }), { key: "Enter" });
    await settle();
    const menu = screen.getByRole("menu", { name: "Send later" });
    // The four choices and the condition (#send-later).
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((m) => (m.querySelector("span") ?? m).textContent?.trim()),
    ).toEqual(["Tonight", "Tomorrow", "Monday", "Pick a time…"]);
    expect(
      within(menu).getByText(/^Sends while Moduo is open on this computer\. If it's closed/),
    ).toBeTruthy();
    fireEvent.click(within(menu).getByText("Tomorrow"));
    await settle(20);
    const [queued] = await compose.listOutbox();
    expect(queued?.scheduledForMs).toBe(at(1, 9));
    const wd = new Date(at(1, 9)).toLocaleDateString(undefined, { weekday: "short" });
    expect(screen.getByText(`Sends ${wd} ${formatTime(at(1, 9))}`)).toBeTruthy();
    expect(within(places()).getByText("Outbox")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Undo/ }));
    await settle(20);
    expect(await compose.listOutbox()).toEqual([]);
  });

  it("⌘Z takes a Send later back too", async () => {
    const { compose } = await mount();
    fireEvent.click(document.querySelector('[data-thread-id="v4:t1"]')!);
    await settle();
    press("r");
    await settle(20);
    fireEvent.keyDown(screen.getByRole("button", { name: "Send later" }), { key: "Enter" });
    await settle();
    fireEvent.click(within(screen.getByRole("menu", { name: "Send later" })).getByText("Tomorrow"));
    await settle(20);
    expect(await compose.listOutbox()).toHaveLength(1);
    (document.activeElement as HTMLElement | null)?.blur();
    press("z");
    await settle(20);
    expect(await compose.listOutbox()).toEqual([]);
  });
});

describe("an Outbox email opened (#outbox)", () => {
  it("has Send now and Change time; Send now queues it with Undo", async () => {
    const { compose } = await mount(["outbox"]);
    await openOutbox();
    fireEvent.click(rows()[0]!);
    await settle();
    const bar = screen.getByRole("toolbar", { name: "Outbox email actions" });
    expect(within(bar).getByRole("button", { name: "Send now" })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: "Change time" })).toBeTruthy();
    expect(screen.getByText(/while Moduo is open on this computer\./)).toBeTruthy();
    expect(screen.getByText("to Ana Ruiz, Tomasz Nowak")).toBeTruthy();
    fireEvent.click(within(bar).getByRole("button", { name: "Send now" }));
    await settle();
    const ana = (await compose.listOutbox()).find((o) => o.subject.startsWith("Re: Spring"));
    expect(ana?.state).toBe("pending");
    expect(ana?.scheduledForMs ?? null).toBeNull();
    expect(screen.getByText(/^Sending to Ana Ruiz in/)).toBeTruthy();
  });

  it("in Split its toolbar says 1 of 2 with previous and next, as #outbox draws it", async () => {
    await mount(["outbox"]);
    await openOutbox();
    fireEvent.click(screen.getByRole("button", { name: "Display" }));
    await settle();
    fireEvent.click(screen.getByRole("radio", { name: "Split" }));
    await settle();
    expect(document.querySelector('[data-mail-pane="list"]')).toBeTruthy();
    fireEvent.click(rows()[0]!);
    await settle();
    const bar = screen.getByRole("toolbar", { name: "Outbox email actions" });
    expect(within(bar).getByText("1 of 2")).toBeTruthy();
    // Back stays Full only (spec §3's toolbar); Split keeps the list beside the email.
    expect(within(bar).queryByTitle("Back (Esc)")).toBeNull();
    fireEvent.click(within(bar).getByRole("button", { name: "Next email (j)" }));
    await settle();
    expect(
      within(screen.getByRole("toolbar", { name: "Outbox email actions" })).getByText("2 of 2"),
    ).toBeTruthy();
  });

  it("⌘Z takes Send now back to its time and leaves an earlier Done alone", async () => {
    const { compose, engine } = await mount(["outbox"]);
    const archived = async () =>
      (await engine.listThreads({ view: { kind: "unified", role: "archive" }, limit: 200 })).rows
        .length;
    fireEvent.click(document.querySelector('[data-thread-id="v4:t1"]')!);
    await settle();
    press("e");
    await settle();
    const doneCount = await archived();
    await openOutbox();
    fireEvent.click(rows()[0]!);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Send now" }));
    await settle();
    press("z");
    await settle(20);
    const ana = (await compose.listOutbox()).find((o) => o.subject.startsWith("Re: Spring"));
    expect(ana?.state).toBe("scheduled");
    expect(ana?.scheduledForMs).toBe(at(6, 9));
    expect(await archived()).toBe(doneCount);
  });

  it("⌘⇧L changes the time through the picker", async () => {
    const { compose } = await mount(["outbox"]);
    await openOutbox();
    fireEvent.click(rows()[0]!);
    await settle();
    press("L", { metaKey: true, shiftKey: true });
    await settle();
    const menu = screen.getByRole("menu", { name: "Change time" });
    expect(within(menu).getByText(/Sends while Moduo is open on this computer/)).toBeTruthy();
    fireEvent.click(within(menu).getByText("Tomorrow"));
    await settle();
    const ana = (await compose.listOutbox()).find((o) => o.subject.startsWith("Re: Spring"));
    expect(ana?.scheduledForMs).toBe(at(1, 9));
  });

  it("⌘↵ leaves the email alone while a menu is open over it (L1)", async () => {
    const { compose } = await mount(["outbox"]);
    await openOutbox();
    fireEvent.click(rows()[0]!);
    await settle();
    fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
    await settle();
    expect(screen.getByRole("menu", { name: "More actions" })).toBeTruthy();
    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          metaKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await settle();
    const ana = (await compose.listOutbox()).find((o) => o.subject.startsWith("Re: Spring"));
    expect(ana?.state).toBe("scheduled");
    expect(ana?.scheduledForMs).toBe(at(6, 9));
  });

  it("the triage keys leave an Outbox email alone", async () => {
    const { engine } = await mount(["outbox"]);
    await openOutbox();
    fireEvent.click(rows()[0]!);
    await settle();
    const before = (
      await engine.listThreads({ view: { kind: "unified", role: "archive" }, limit: 200 })
    ).rows.length;
    press("e");
    await settle();
    const after = (
      await engine.listThreads({ view: { kind: "unified", role: "archive" }, limit: 200 })
    ).rows.length;
    expect(after).toBe(before);
    expect(screen.queryByText(/didn't apply/)).toBeNull();
  });
});

describe("a scheduled send that failed (2a:outbox-failed, AC33)", () => {
  it('shows "1 failed" on the place and the banner with Retry now', async () => {
    const { compose } = await mount(["outboxFailed"]);
    expect(outboxPlace()?.textContent).toContain("1 failed");
    await openOutbox();
    const failed = rows().find((r) => r.textContent?.includes("Marco"))!;
    expect(failed.querySelector("[data-flag='failed']")?.textContent).toBe(
      `Couldn't send at ${formatTime(at(0, 9))}`,
    );
    fireEvent.click(failed);
    await settle();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(
      `Couldn't send at ${formatTime(at(0, 9))}. Google asked you to sign in again.`,
    );
    fireEvent.click(within(alert).getByRole("button", { name: "Retry now" }));
    await settle();
    expect((await compose.listDrafts()).some((d) => d.doc.lastError)).toBe(false);
    expect((await compose.listOutbox()).some((o) => o.subject.startsWith("Re: Invoice"))).toBe(
      true,
    );
  });
});

describe("an Outbox action on a reply that's open (W3)", () => {
  it("Retry now closes the reopened reply, so it isn't sent twice or saved back to Drafts", async () => {
    const { compose } = await mount(["sendFailed"]);
    fireEvent.click(document.querySelector('[data-thread-id="v4:t1"]')!);
    await settle(20);
    // The failed reply reopened under its conversation (call 80).
    expect(document.querySelector('[data-composer-v4="inline"]')).toBeTruthy();
    await openOutbox();
    fireEvent.click(rows().find((r) => r.textContent?.includes("Ana"))!);
    await settle();
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: /^Retry/ }));
    await settle(20);
    expect(await compose.listOutbox()).toHaveLength(1);
    // Back on the conversation: no reply open, nothing put back in Drafts.
    fireEvent.click(within(places()).getByText("Inbox"));
    await settle();
    fireEvent.click(document.querySelector('[data-thread-id="v4:t1"]')!);
    await settle(20);
    expect(document.querySelector('[data-composer-v4="inline"]')).toBeNull();
    press("Escape");
    await settle(20);
    expect((await compose.listDrafts()).filter((d) => d.threadId === "v4:t1")).toEqual([]);
    expect(await compose.listOutbox()).toHaveLength(1);
  });
});

describe("Send now that fails after taking it back (W11)", () => {
  it("puts a scheduled email back at its time, and the toast says it's still there", async () => {
    const { compose } = await mount(["outbox"], true, async (c) => {
      c.queueSend = async () => {
        throw new Error("engine busy");
      };
    });
    await openOutbox();
    fireEvent.click(rows()[0]!);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Send now" }));
    await settle(20);
    const ana = (await compose.listOutbox()).find((o) => o.subject.startsWith("Re: Spring"));
    expect(ana?.state).toBe("scheduled");
    expect(ana?.scheduledForMs).toBe(at(6, 9));
    expect(screen.getByText("Couldn't send it. It's still in the Outbox.")).toBeTruthy();
  });
});

describe("Retry now that fails after clearing a failed send (W11)", () => {
  it("says it's in Drafts and opens it when the engine didn't keep it in the Outbox", async () => {
    const { compose } = await mount(["outboxFailed"], true, async (c) => {
      c.queueSend = async () => {
        throw new Error("engine busy");
      };
    });
    await openOutbox();
    fireEvent.click(rows().find((r) => r.textContent?.includes("Marco"))!);
    await settle();
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Retry now" }));
    await settle(20);
    expect(screen.getByText("Couldn't send it. It's in Drafts.")).toBeTruthy();
    expect(screen.queryByText("Couldn't send it. It's still in the Outbox.")).toBeNull();
    expect((await compose.listDrafts()).some((d) => d.doc.subject.startsWith("Re: Invoice"))).toBe(
      true,
    );
  });
});

describe("Send now offline (W16)", () => {
  it("says it waits in the Outbox instead of counting down", async () => {
    await mount(["outbox", "offline"]);
    await openOutbox();
    fireEvent.click(rows().find((r) => r.textContent?.includes("Ana"))!);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Send now" }));
    await settle(20);
    expect(screen.getByText("In Outbox. Sends when you're back online.")).toBeTruthy();
    expect(screen.queryByText(/^Sending to/)).toBeNull();
  });
});

describe("Share as a link on a failed send in the Outbox (AC33)", () => {
  const evil = "<img src=x onerror=alert(1)>.tif";
  /** The failed reply's file gets a name someone else chose. */
  const rename = async (compose: ReturnType<typeof createFakeCompose>) => {
    const d = (await compose.getDraft("draft-v4-failed"))!;
    const files = d.doc.attachments.map((f) => ({ ...f, filename: evil }));
    compose.serverDraft({ ...d, doc: { ...d.doc, attachments: files } });
  };
  const share = async () => {
    await openOutbox();
    fireEvent.click(rows().find((r) => r.textContent?.includes("Ana"))!);
    await settle();
    fireEvent.click(
      within(screen.getByRole("alert")).getByRole("button", { name: "Share as a link" }),
    );
    await settle(20);
  };

  it("escapes the file's name in the HTML and keeps the text plain", async () => {
    const { compose } = await mount(["sendFailedSize"], true, rename);
    await share();
    const queued = (await compose.listOutbox())[0]!;
    const doc = (await compose.getDraft(queued.draftId!))!.doc;
    expect(doc.attachments).toEqual([]);
    expect(doc.html).not.toContain("<img");
    expect(doc.html).toContain("&lt;img src=x onerror=alert(1)&gt;.tif");
    expect(
      doc.text.endsWith(`${evil}: https://moduo.app/f/att-v4-p/${encodeURIComponent(evil)}`),
    ).toBe(true);
  });

  it("refuses a link that isn't a web link and changes nothing", async () => {
    const { compose } = await mount(["sendFailedSize"], true, async (c) => {
      await rename(c);
      c.shareAttachmentLink = async () => ({ url: "javascript:alert(1)" });
    });
    await share();
    expect(screen.getByText("Couldn't share the file.")).toBeTruthy();
    const d = (await compose.getDraft("draft-v4-failed"))!;
    expect(d.doc.attachments).toHaveLength(1);
    expect(d.doc.lastError).toBeTruthy();
    expect(d.doc.html).not.toContain("javascript:");
    expect(await compose.listOutbox()).toEqual([]);
  });
});

describe("sent late (#sent-late, AC37)", () => {
  it("the Sent row and the email say it went late and why", async () => {
    await mount(["sentLate"]);
    fireEvent.click(within(places()).getByText("Sent"));
    await settle();
    const row = document.querySelector<HTMLElement>('[data-thread-id="v4:se1"]')!;
    expect(row.querySelector("[data-flag='late']")?.textContent).toBe("Sent 40 min late");
    fireEvent.click(row);
    await settle();
    expect(document.querySelector("[data-late-note]")?.textContent).toBe(
      `Sent 40 min late: your computer was asleep at ${formatTime(at(0, 9))}. It went at ${formatTime(at(0, 9, 40))}.`,
    );
    // Mail only you wrote: Contact is the person it went to, as #sent-late draws it.
    const right = document.querySelector<HTMLElement>('aside[data-side="right"]')!;
    await waitFor(() => expect(right.textContent).toContain("Marco Bellini"));
    expect(right.textContent).not.toContain("maciej@northwind.studio");
  });
});

describe("with Mail v4 off (AC72)", () => {
  it("today's Outbox is unchanged", async () => {
    await mount(["outbox"], false);
    expect(document.querySelector("[data-outbox-reader]")).toBeNull();
    expect(screen.queryByText("1 failed")).toBeNull();
  });
});

function QuitHarness(p: { atMs: number; onAnswer: (go: boolean) => void }) {
  const entries = buildOutbox(
    [
      {
        id: "o2",
        accountId: "acc-northwind",
        draftId: null,
        subject: "Re: Invoice 2026-114 for the Fjordline shoot",
        to: ["Marco Bellini <marco@bellini.photo>"],
        state: "scheduled",
        attempts: 0,
        lastError: null,
        notBeforeMs: p.atMs,
        scheduledForMs: p.atMs,
      },
    ],
    new Map(),
    [],
    V4_NOW_MS,
  );
  const quit = useV4QuitGuard(true, entries, V4_NOW_MS, true);
  return (
    <>
      <button type="button" onClick={() => p.onAnswer(quit.request())}>
        Quit request
      </button>
      {quit.dialog}
    </>
  );
}

describe("quitting with mail due (#quit, AC38)", () => {
  it("asks once with Keep open as the default", async () => {
    const answers: boolean[] = [];
    render(<QuitHarness atMs={at(1, 9)} onAnswer={(go) => answers.push(go)} />);
    fireEvent.click(screen.getByText("Quit request"));
    await settle();
    expect(answers).toEqual([false]);
    const dialog = screen.getByRole("alertdialog", { name: "Quit Moduo?" });
    expect(dialog.textContent).toContain(
      `1 email is scheduled for ${formatTime(at(1, 9))} tomorrow. It sends when you next open Moduo.`,
    );
    expect(dialog.textContent).toContain(
      "Re: Invoice 2026-114 for the Fjordline shoot, to Marco Bellini",
    );
    expect(document.activeElement?.textContent).toContain("Keep open");
    // A second quit while it asks doesn't stack a second question.
    fireEvent.click(screen.getByText("Quit request", { selector: "button" }), {});
    await settle();
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole("button", { name: /Keep open/ }));
    await settle();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("doesn't ask when nothing is due within 24 hours", async () => {
    const answers: boolean[] = [];
    render(<QuitHarness atMs={at(6, 9)} onAnswer={(go) => answers.push(go)} />);
    fireEvent.click(screen.getByText("Quit request"));
    await settle();
    expect(answers).toEqual([true]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("the quit scenario asks on load for review", async () => {
    window.localStorage.setItem("moduo:mail:engine", "fixture");
    window.localStorage.setItem("moduo:mail:fixture-scenario", "v4,quit");
    await mount(["quit"]);
    await settle();
    expect(screen.getByRole("alertdialog", { name: "Quit Moduo?" })).toBeTruthy();
  });
});
