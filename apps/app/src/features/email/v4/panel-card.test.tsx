// MV4-5: Mail v4's right panel on the v4 fixture world (specs/mail-v4.md §8, §9;
// AC42–AC47, AC53): Contact first, ⌥1–⌥5 and ⌥0, Today, Task, Details, Note, unknown and
// automated senders, and the panel's lab states.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Toaster } from "sonner";

import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import { MAX_PANEL_VIEWS, panelViewsFor } from "@/lib/panel-registry";

import {
  createMailSpineCommands,
  type MailSpinePort,
  type MailThreadLink,
} from "../commands/spine";
import { mailLegend } from "../keys";
import { panelForKey, showMailPanel } from "../panels/side-panel";
import type { MailTaskDetail } from "../panels/task-view";
import { messageNonce } from "../reader/sanitize";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { FIXTURE_NOW_MS, generateFixture } from "../testing/fixture";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { titleLine } from "../ui/mail-page-wiring";
import { EMAIL_IFRAME_SELECTION_MESSAGE } from "../utils/email-html";
import { resetGroupedSendersForTest } from "./grouped-senders";
import {
  companyKindFor,
  dayNote,
  excerptOf,
  factsFromLinks,
  isAutomatedSender,
  isOwnDomain,
  personFromContacts,
  recentWith,
} from "./panel-model";
import { V4NoteView } from "./panel-note";
import { emailV4PanelViews } from "./panel-views-v4";
import { resetSearchTabsForTest } from "./saved-tabs";
import { guestPicks } from "./schedule-confirm";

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

/** A spine whose writes only log, for `t` and `n`. */
function fakeSpine(log: string[], fail = false, links: Record<string, MailThreadLink[]> = {}) {
  let n = 0;
  const port: MailSpinePort = {
    linksFor: async (threadId) => links[threadId] ?? [],
    upsertRef: async () => ({ id: "ref1", created: true }),
    removeRef: async () => {},
    createTask: async (i) => {
      if (fail) throw new Error("Tasks didn't answer");
      log.push(`task ${i.title}`);
      return { id: "task1" };
    },
    deleteTask: async () => void log.push("-task"),
    createNote: async (i) => (log.push(`note ${i.title} | ${i.body}`), { id: "note1" }),
    deleteNote: async () => void log.push("-note"),
    createEvent: async (i) => (
      log.push(`event ${(i.attendees ?? []).map((a) => a.email).join(",")}`),
      { id: "ev1" }
    ),
    deleteEvent: async () => {},
    isLinked: async () => false,
    createLink: async () => ({ id: `l${++n}` }),
    deleteLink: async () => {},
    resolveContactId: () => null,
  };
  return createMailSpineCommands(port);
}

async function mountV4(
  extra: MailFixtureScenario[] = [],
  initialThreadId?: string,
  opts: {
    spine?: ReturnType<typeof fakeSpine>;
    taskFor?: (taskId: string) => MailTaskDetail | null;
    completeTask?: (taskId: string, done: boolean) => boolean;
  } = {},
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
          compose={createFakeCompose()}
          now={() => V4_NOW_MS}
          initialThreadId={initialThreadId}
          spine={opts.spine ?? null}
          taskFor={opts.taskFor}
          completeTask={opts.completeTask}
          v4
        />
      </HotkeyScope>
      <Toaster />
    </TooltipProvider>,
  );
  await settle();
  return { store, engine };
}

const panel = () => document.querySelector<HTMLElement>("[data-mail-panel]");
const view = () => panel()?.getAttribute("data-mail-panel");
const press = (key: string, init: KeyboardEventInit = {}) => {
  const code = /^\d$/.test(key)
    ? `Digit${key}`
    : /^[a-z]$/.test(key)
      ? `Key${key.toUpperCase()}`
      : key;
  act(() => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ...init }),
    );
  });
};
const reader = () => document.querySelector<HTMLElement>("[data-reader-v4]");
const title = () => reader()?.querySelector("[data-reader-title]")?.textContent;

describe("the panel's words", () => {
  it("counts the day's events and the free hours still ahead (#today)", () => {
    const at = (h: number, m = 0) => new Date(2025, 10, 25, h, m).getTime();
    const events = [
      { startMs: at(9), endMs: at(9, 30) },
      { startMs: at(10), endMs: at(11) },
      { startMs: at(11, 15), endMs: at(12, 45) },
      { startMs: at(14), endMs: at(15) },
    ];
    expect(dayNote(events, at(12), at(15))).toBe("4 events, 2 h free");
    // Another day counts its whole working day.
    expect(dayNote(events, at(12), at(15) + 86_400_000)).toBe("4 events, 3 h free");
  });

  it("knows an automated sender, and leaves the open email out of a contact's mail", () => {
    expect(isAutomatedSender("notifications@github.example")).toBe(true);
    expect(isAutomatedSender("no-reply@figma.example")).toBe(true);
    expect(isAutomatedSender("hello@fieldnotes.example", { tab: "newsletters" })).toBe(true);
    expect(isAutomatedSender("ana@fjordline.example", { tab: "personal" })).toBe(false);
    const rows = [
      { threadId: "a", lastDateMs: 1, subject: "Contract" },
      { threadId: "b", lastDateMs: 3, subject: "Hero photos" },
      { threadId: "c", lastDateMs: 2, subject: "Specs" },
      // A reply saved apart from the open email is the same conversation.
      { threadId: "d", lastDateMs: 4, subject: "Re: Hero photos" },
    ] as never[];
    expect(recentWith(rows, "b", false).map((r: { threadId: string }) => r.threadId)).toEqual([
      "c",
      "a",
    ]);
    expect(recentWith(rows, "b", true).map((r: { threadId: string }) => r.threadId)).toEqual([
      "d",
      "b",
      "c",
      "a",
    ]);
    // A draft reply to another conversation isn't a second row beside it.
    const withDraft = [
      ...rows,
      { threadId: "e", lastDateMs: 5, subject: "Re: Specs", mailboxRole: "drafts" },
      { threadId: "f", lastDateMs: 6, subject: "Fresh idea", mailboxRole: "drafts" },
    ] as never[];
    expect(recentWith(withDraft, "b", false).map((r: { threadId: string }) => r.threadId)).toEqual([
      "f",
      "c",
      "a",
    ]);
  });

  it("lists Contact, Today, Task, Details, Note in that order (AC42, #switcher)", () => {
    const views = emailV4PanelViews;
    expect(views.length).toBeLessThanOrEqual(MAX_PANEL_VIEWS);
    expect(views.map((v) => v.label)).toEqual(["Contact", "Today", "Task", "Details", "Note"]);
    expect(views.find((v) => v.id === "note")?.hint).toBe("after n");
    // Today's Mail keeps its own order (AC72).
    expect(panelViewsFor("email").map((v) => v.label)).toEqual(["Today", "Contact", "Task"]);
    // ⌥1–⌥5 with the panel hidden follow v4's menu; today's Mail has no ⌥4, ⌥5.
    expect(panelForKey("today", true)).toBe("contact");
    expect(panelForKey("contact", true)).toBe("today");
    expect(panelForKey("note", true)).toBe("note");
    expect(panelForKey("details", false)).toBeNull();
    const keys = (v4: boolean) =>
      mailLegend(true, v4)
        .flatMap((g) => g.rows)
        .filter((r) => r.ids.includes("email.panel-today"))
        .map((r) => `${r.label}: ${r.keys.join(" ")}`);
    expect(keys(true)).toEqual(["Contact, Today, Task, Details, Note: ⌥1 ⌥2 ⌥3 ⌥4 ⌥5"]);
    expect(keys(false)).toEqual(["Today · Contact · Task: ⌥1 ⌥2 ⌥3"]);
  });
});

describe("the panel's reads", () => {
  it("reads Contacts' facts into Contact, the count from the detail when it came", () => {
    const who = {
      contactId: "c1",
      name: "Ana Ruiz",
      role: "Marketing lead",
      company: "Fjordline Ferries",
      lastTouch: null,
      openTasks: 7,
      notes: 0,
      nextMeeting: "Thu",
    };
    const sender = { name: "Ana", email: "ana@fjordline.example" };
    const self = ["maciej@northwind.studio"];
    const bare = personFromContacts(sender, who, null, self);
    expect(bare).toMatchObject({ contact: true, openCount: 7, companyKind: "client" });
    expect(bare.nextMeeting).toEqual({ id: null, title: "Next meeting", when: "Thu" });
    const full = personFromContacts(
      sender,
      who,
      {
        tasks: [{ id: "t", title: "Crops", due: "Fri" }],
        meetings: [{ id: "e", title: "Weekly", when: "Thu 10:00" }],
      },
      self,
    );
    expect(full).toMatchObject({ openCount: 1, nextMeeting: { id: "e", title: "Weekly" } });
    // A free mail provider names no company; your own domain is your team.
    expect(companyKindFor("someone@gmail.com", ["me@gmail.com"])).toBeNull();
    expect(companyKindFor("tomasz@northwind.studio", self)).toBe("team");
  });

  it("reads the domain strictly: an address with a second @, quotes or spaces is outside", () => {
    const self = ["maciej@northwind.studio"];
    expect(isOwnDomain("Tomasz@Northwind.Studio", self)).toBe(true);
    // The domain is after the last @, so a planted first @ never makes a stranger yours.
    expect(isOwnDomain('"x@northwind.studio"@attacker.example', self)).toBe(false);
    expect(isOwnDomain("x@northwind.studio@attacker.example", self)).toBe(false);
    expect(isOwnDomain("x@northwind.studio ", self)).toBe(true);
    expect(isOwnDomain("x y@northwind.studio", self)).toBe(false);
    expect(isOwnDomain("x@northwind..studio", self)).toBe(false);
    expect(isOwnDomain("@northwind.studio", self)).toBe(false);
    expect(companyKindFor('"x@northwind.studio"@attacker.example', self)).toBeNull();
    expect(companyKindFor("dana@kestrel.example", self)).toBe("client");
  });

  it("reads the email's links into Details: a Done task under any status name, the note's id", () => {
    const link = (type: string, id: string, label: string) => ({
      linkId: `l-${id}`,
      entity: { type, id, label },
      source: { type, id },
      target: { type: "email_thread", id: "r" },
      relationKind: "references" as const,
    });
    const facts = factsFromLinks(
      [link("task", "t9", "Ship it"), link("note", "n4", "Brief"), link("project", "p1", "Spring")],
      () => ({
        id: "t9",
        title: "Ship it",
        status: "Shipped",
        due: null,
        project: null,
        notes: "",
        done: true,
      }),
    );
    expect(facts?.task).toMatchObject({ id: "t9", done: true, status: "Shipped" });
    expect(facts?.note).toEqual({ id: "n4", title: "Brief" });
    expect(facts?.project).toEqual({ name: "Spring", emails: null });
    expect(factsFromLinks([], undefined)).toBeNull();
    // Tasks doesn't know the task yet: no made-up status.
    expect(factsFromLinks([link("task", "t1", "New")], () => null)?.task?.status).toBeNull();
  });

  it("names the newest message's sender in the excerpt, you as You", () => {
    const row = (email: string) => ({
      snippet: "Sounds good. See you Thursday.",
      senders: [
        { name: "Ana Ruiz", email: "ana@fjordline.example" },
        { name: "Maciej", email },
      ],
    });
    expect(excerptOf(row("maciej@northwind.studio"), ["maciej@northwind.studio"])).toBe(
      "You: “Sounds good.”",
    );
    expect(excerptOf(row("tomasz@northwind.studio"), ["maciej@northwind.studio"])).toBe(
      "Maciej: “Sounds good.”",
    );
  });

  it("proposes ⇧M's guests: the newest message's people checked, outside ones marked, ten shown", () => {
    const p = (name: string, email: string) => ({ name, email });
    const many = Array.from({ length: 12 }, (_, i) => p(`Guest ${i}`, `g${i}@kestrel.example`));
    const thread = {
      messages: [
        {
          from: p("Lena", "lena@northwind.studio"),
          to: [p("Maciej", "maciej@northwind.studio")],
          cc: many,
        },
        {
          from: p("Ana Ruiz", "ana@fjordline.example"),
          to: [p("Maciej", "maciej@northwind.studio")],
          cc: [p("Tomasz", "tomasz@northwind.studio")],
        },
      ],
    } as never;
    const picks = guestPicks(thread, ["maciej@northwind.studio"]);
    expect(picks.slice(0, 2)).toEqual([
      { email: "ana@fjordline.example", name: "Ana Ruiz", outside: true, checked: true },
      { email: "tomasz@northwind.studio", name: "Tomasz", outside: false, checked: true },
    ]);
    // Older messages' people are unchecked, and past ten nobody is checked.
    expect(picks.find((g) => g.email === "lena@northwind.studio")?.checked).toBe(false);
    expect(picks.slice(10).every((g) => !g.checked)).toBe(true);
    expect(picks).toHaveLength(15);
  });

  it("keeps a subject a title line in the note it seeds", () => {
    expect(titleLine("1. Kickoff")).toBe("\\1. Kickoff");
    expect(titleLine("Spring campaign")).toBe("Spring campaign");
  });
});

describe("Contact (AC42, AC43, #contact)", () => {
  it("opens first, on the email's sender: open work, next meeting, recent mail, company", async () => {
    await mountV4([], "v4:t1");
    expect(view()).toBe("contact");
    const p = panel()!;
    expect(p.textContent).toContain("Ana Ruiz");
    expect(p.textContent).toContain("Marketing lead, Fjordline Ferries");
    expect(p.textContent).toContain("ana@fjordline.example");
    const work = within(p).getByRole("region", { name: "Open work with Ana" });
    expect(work.textContent).toContain("3");
    expect(work.textContent).toContain("Send two harbour crops to Ana");
    expect(within(p).getByRole("region", { name: "Next meeting" }).textContent).toContain(
      "Fjordline weekly",
    );
    const recent = within(p).getByRole("region", { name: "Recent mail" });
    expect(recent.textContent).toContain("Contract for phase 2");
    expect(recent.textContent).not.toContain("Spring campaign: hero photos");
    expect(within(p).getByRole("region", { name: "Company" }).textContent).toContain("Client");
    expect(p.textContent).not.toMatch(/·|thread|this Mac/);
  });

  it("⌥2 shows Today, ⌥0 hides the panel and ⌥1 brings Contact back; ⌥4 opens Details", async () => {
    const { store } = await mountV4([], "v4:t1");
    press("2", { altKey: true });
    await settle();
    expect(view()).toBe("today");
    press("0", { altKey: true });
    await settle();
    expect(store.getState().panel).toBeNull();
    press("1", { altKey: true });
    await settle();
    expect(store.getState().panel).toBe("contact");
    press("0", { altKey: true });
    await settle();
    press("4", { altKey: true });
    await settle();
    expect(store.getState().panel).toBe("details");
  });

  it("an unknown sender: not in your contacts, Add as contact, the same company (#unknown)", async () => {
    await mountV4([], "v4:j1");
    const p = panel()!;
    expect(p.textContent).toContain("Jonas Berg");
    // The address, then "Not in your contacts" under it, as #unknown draws them.
    expect(p.textContent).toMatch(/jonas@fjordline\.example\s*Not in your contacts/);
    expect(within(p).queryByRole("button", { name: /Add as contact/ })).toBeNull();
    const company = within(p).getByRole("region", { name: "Same company" });
    expect(company.textContent).toContain("Fjordline Ferries, 4 people");
    expect(company.textContent).toContain("Client");
    expect(within(p).getByRole("region", { name: "Emails with Jonas" }).textContent).toContain(
      "Terminal screens: exact pixel sizes",
    );
  });

  it("an automated sender is never offered as a contact (2a:panel-bot, B10)", async () => {
    await mountV4([], "v4:n1");
    const p = panel()!;
    expect(p.textContent).toContain("Automated sender");
    expect(p.textContent).toContain("Mail from automated senders isn't offered as a contact.");
    expect(within(p).getByRole("region", { name: "From GitHub" }).textContent).toContain(
      "this week",
    );
    expect(within(p).getByRole("button", { name: "Group emails from GitHub" })).toBeTruthy();
    expect(within(p).getByRole("button", { name: /Unsubscribe or block/ })).toBeTruthy();
    expect(within(p).queryByRole("button", { name: /Add as contact/ })).toBeNull();
  });

  it("loading, couldn't load with Retry, offline (2a:panel-loading, -error, -offline)", async () => {
    await mountV4(["panelLoading"], "v4:t1");
    expect(panel()!.querySelector("[aria-busy]")).toBeTruthy();
    cleanup();
    await mountV4(["panelError"], "v4:t1");
    expect(panel()!.textContent).toContain("Couldn't load Ana's details");
    expect(panel()!.textContent).toContain("Contacts didn't answer. The email is fine.");
    expect(within(panel()!).getByRole("button", { name: "Retry" })).toBeTruthy();
    cleanup();
    await mountV4(["offline"], "v4:t1");
    expect(panel()!.textContent).toContain("Offline, showing what's on this computer");
  });

  it("forty open tasks show the top five and Show all 40 (2a:panel-long)", async () => {
    await mountV4(["panelLong"], "v4:t4");
    const work = within(panel()!).getByRole("region", { name: "Open work with Dana" });
    expect(work.textContent).toContain("40");
    expect(work.querySelectorAll("button[aria-pressed]").length).toBe(5);
    fireEvent.click(within(work).getByRole("button", { name: "Show all 40" }));
    expect(within(work).queryByRole("button", { name: "Show all 40" })).toBeNull();
    expect(within(work).getByText("Kestrel follow-up 35")).toBeTruthy();
  });
});

describe("Contact outside the fixture's world", () => {
  it("re-reads Contacts when they change: a sender just added shows as a contact", async () => {
    window.localStorage.setItem("moduo:mail:engine", "fixture");
    window.localStorage.setItem("moduo:mail:fixture-scenario", "");
    const engine = createFakeMailEngine({
      fixture: generateFixture({ messages: 120 }),
      now: () => FIXTURE_NOW_MS,
    });
    const store = createMailStore({
      engine,
      accounts: await engine.listAccounts(),
      counts: await engine.counts(),
    });
    const page = await engine.listThreads({ view: { kind: "unified", role: "inbox" }, limit: 5 });
    const first = page.rows[0]!;
    const who = (known: boolean) => async (_address: string) =>
      known
        ? {
            contactId: "c1",
            name: "Known Person",
            role: "Buyer",
            company: "Acme",
            lastTouch: null,
            openTasks: 0,
            notes: 0,
            nextMeeting: null,
          }
        : null;
    const ui = (known: boolean) => (
      <TooltipProvider>
        <HotkeyScope scope="email">
          <MailPage
            store={store}
            compose={createFakeCompose()}
            now={() => FIXTURE_NOW_MS}
            initialThreadId={first.threadId}
            whoFor={who(known)}
            v4
          />
        </HotkeyScope>
      </TooltipProvider>
    );
    const { rerender } = render(ui(false));
    await settle();
    act(() => store.setState({ panel: "contact" }));
    await settle();
    expect(panel()!.textContent).toContain("Not in your contacts");
    rerender(ui(true));
    await settle();
    expect(panel()!.textContent).toContain("Known Person");
    expect(panel()!.textContent).not.toContain("Not in your contacts");
  });
});

describe("Today, Task, Details (AC43, AC44, AC46)", () => {
  it("Today is the day from Calendar, titled by its date (#today)", async () => {
    const { store } = await mountV4([], "v4:t1");
    act(() => showMailPanel(store, "today"));
    await settle();
    const p = panel()!;
    expect(p.textContent).toContain("Tuesday 25 Nov");
    expect(p.textContent).toContain("4 events, 2 h free");
    expect(p.querySelectorAll("[data-day-event]").length).toBe(4);
  });

  it("Task: the facts, the email it came from, and Also mark the email as Done (#task)", async () => {
    const { store } = await mountV4([], "v4:t1");
    act(() => showMailPanel(store, "task"));
    await settle();
    const p = panel()!;
    expect(p.textContent).toContain("Send two harbour crops to Ana");
    expect(within(p).getByRole("region", { name: "Task facts" }).textContent).toMatch(
      /StatusTo do.*DueFri 28 Nov.*Assignee.*You.*ProjectFjordline, Spring/,
    );
    const from = within(p).getByRole("region", { name: "From email" });
    expect(from.textContent).toContain("New reply");
    expect(from.textContent).toContain("10:42");
    expect(from.textContent).toContain(
      "Ana: “Could we see two more crops of the harbour shot before Friday?”",
    );
    const also = within(p).getByRole("checkbox");
    expect(also.getAttribute("data-state")).toBe("checked");
    // Completing the task marks the email Done: the next email opens.
    fireEvent.click(within(p).getByRole("button", { name: "Complete the task" }));
    await settle();
    expect(title()).not.toBe("Spring campaign: hero photos and the launch date");
  });

  it("no task yet offers Make a task t; a task made offline says so (2a:panel-notask, -taskoffline)", async () => {
    const { store } = await mountV4([], "v4:t2");
    act(() => showMailPanel(store, "task"));
    await settle();
    expect(panel()!.textContent).toContain("No task for this email");
    expect(panel()!.textContent).toContain(
      "Make one and it stays connected: a new reply flags it, finishing it offers Done.",
    );
    cleanup();
    const second = await mountV4(["taskOffline"], "v4:t1");
    act(() => showMailPanel(second.store, "task"));
    await settle();
    expect(panel()!.textContent).toContain(
      "Made offline. It goes to Tasks when you're back online.",
    );
  });

  it("the check on a real task sets the state asked for; a Done task under another name stays Done", async () => {
    const asked: string[] = [];
    const link = {
      linkId: "l1",
      entity: { type: "task", id: "task-9", label: "Ship it" },
      source: { type: "task", id: "task-9" },
      target: { type: "email_thread", id: "ref1" },
      relationKind: "references" as const,
    };
    const spine = fakeSpine([], false, { "v4:t2": [link] });
    const { store } = await mountV4([], "v4:t2", {
      spine,
      taskFor: (id) => ({
        id,
        title: "Ship it",
        status: "Shipped",
        due: null,
        project: null,
        notes: "",
        done: true,
      }),
      completeTask: (id, done) => (asked.push(`${id}:${done}`), true),
    });
    act(() => showMailPanel(store, "task"));
    await settle();
    const check = within(panel()!).getByRole("button", { name: "Mark the task not done" });
    expect(check.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(check);
    await settle();
    // Reopening asks Tasks for "not done" and leaves the email where it is.
    expect(asked).toEqual(["task-9:false"]);
    expect(title()).toBe("Can we meet next week about the rebrand?");
  });

  it("t opens the task it made in Task; a failure says so with Retry (AC46, 2a:panel-taskfail)", async () => {
    const log: string[] = [];
    await mountV4([], "v4:t2", { spine: fakeSpine(log) });
    press("t");
    await settle();
    expect(log).toEqual(["task Can we meet next week about the rebrand?"]);
    expect(view()).toBe("task");
    cleanup();
    await mountV4(["taskFails"], "v4:t2");
    press("t");
    await settle();
    expect(screen.getByText("Task couldn't be created. Tasks didn't answer.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("Details: what the email touches, your note, History, Link to… (#details, 45 a)", async () => {
    const { store, engine } = await mountV4([], "v4:t1");
    act(() => showMailPanel(store, "details"));
    await settle();
    const p = panel()!;
    const section = (name: string) => within(p).getByRole("region", { name }).textContent;
    expect(section("Task")).toContain("Send two harbour crops to Ana");
    expect(section("Project")).toContain("Fjordline: Spring campaign");
    expect(section("Project")).toContain("12 emails");
    expect(section("People")).toMatch(/Ana Ruiz.*Contact.*Tomasz Nowak.*Teammate/);
    expect(section("Event")).toContain("Fjordline weekly");
    expect(section("Event")).toContain("Thu 10:00");
    expect(section("Note")).toContain("Spring campaign brief");
    expect(section("Chat")).toContain("fjordline: “warmer crop for print?”");
    expect(section("History")).toContain("Claude linked it to Fjordline, Spring");
    const note = within(p).getByRole("textbox", { name: "Your note on this email" });
    expect((note as HTMLTextAreaElement).value).toBe("Ana prefers a call before 11:00.");
    expect(p.textContent).toContain(
      "Only you see this. Press n to make a real note in Notes instead.",
    );
    fireEvent.change(note, { target: { value: "Call Thursday." } });
    fireEvent.blur(note);
    await settle();
    expect(await engine.threadNote?.("v4:t1")).toBe("Call Thursday.");
    expect(within(p).getByRole("button", { name: /Link to…/ })).toBeTruthy();
  });

  it("Details leaves out History when no agent acted, and what the email doesn't touch", async () => {
    const { store } = await mountV4([], "v4:t2");
    act(() => showMailPanel(store, "details"));
    await settle();
    const p = panel()!;
    expect(within(p).queryByRole("region", { name: "History" })).toBeNull();
    expect(within(p).queryByRole("region", { name: "Task" })).toBeNull();
    expect(
      (within(p).getByRole("textbox", { name: "Your note on this email" }) as HTMLTextAreaElement)
        .value,
    ).toBe("");
  });

  it("the summary line under the subject opens Details", async () => {
    const { store } = await mountV4([], "v4:t1");
    expect(view()).toBe("contact");
    fireEvent.click(reader()!.querySelector<HTMLElement>("[data-reader-summary]")!);
    await settle();
    expect(store.getState().panel).toBe("details");
  });
});

describe("Schedule asks who gets invited (AC48)", () => {
  it("⇧M alone makes nothing and invites no one; confirming invites only the checked guests", async () => {
    const log: string[] = [];
    await mountV4([], "v4:t1", { spine: fakeSpine(log) });
    press("M", { shiftKey: true });
    await settle();
    const ask = screen.getByRole("dialog", { name: "Schedule" });
    expect(log.filter((l) => l.startsWith("event"))).toEqual([]);
    expect(within(ask).getByRole("list", { name: "Guests" }).textContent).toContain("outside");
    // The newest message's people are checked: Ana and Tomasz. Uncheck Tomasz.
    fireEvent.click(within(ask).getByRole("checkbox", { name: "Tomasz Nowak" }));
    fireEvent.click(within(ask).getByRole("button", { name: /Create and invite/ }));
    await settle();
    expect(log.filter((l) => l.startsWith("event"))).toEqual(["event ana@fjordline.example"]);
  });

  it("Create without guests invites no one", async () => {
    const log: string[] = [];
    await mountV4([], "v4:t1", { spine: fakeSpine(log) });
    press("M", { shiftKey: true });
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Create without guests" }));
    await settle();
    expect(log.filter((l) => l.startsWith("event"))).toEqual(["event "]);
  });
});

describe("Note (AC53, #note)", () => {
  it("n makes a Notes note from the email, quoting the selection, and opens it with ← email", async () => {
    const log: string[] = [];
    await mountV4([], "v4:t1", { spine: fakeSpine(log) });
    // Select a sentence of the newest message (a text body, in the page).
    const root = reader()!;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node: Node | null = walker.nextNode();
    while (node && !(node.textContent ?? "").includes("Legal also needs")) node = walker.nextNode();
    expect(node).toBeTruthy();
    const text = node!.textContent ?? "";
    const from = text.indexOf("Legal also needs");
    const range = document.createRange();
    range.setStart(node!, from);
    range.setEnd(node!, text.indexOf(",", from));
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    press("n");
    await settle();
    expect(log[0]).toBe(
      "note Spring campaign: hero photos and the launch date | > Legal also needs the final copy by Thursday noon",
    );
    expect(view()).toBe("note");
    const p = panel()!;
    expect(p.textContent).toContain("Linked to this email, in Notes → Inbox");
    expect(within(p).getByRole("button", { name: "Open in Notes" })).toBeTruthy();
    fireEvent.click(within(p).getByRole("button", { name: "Back to the email" }));
    await settle();
    expect(view()).toBe("contact");
  });

  it("n quotes the text selected inside an HTML email's frame", async () => {
    const log: string[] = [];
    await mountV4([], "v4:r1", { spine: fakeSpine(log) });
    const frame = reader()!.querySelector("iframe") as HTMLIFrameElement;
    const messageId = frame.closest("[data-message-id]")!.getAttribute("data-message-id")!;
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: EMAIL_IFRAME_SELECTION_MESSAGE,
            nonce: messageNonce(messageId),
            text: "Name the person who signs off, by name.",
          },
          source: frame.contentWindow,
        }),
      );
    });
    press("n");
    await settle();
    expect(log[0]).toBe(
      "note The quiet power of a good brief | > Name the person who signs off, by name.",
    );
  });

  it("draws the note it made: title, where it lives, the quote", () => {
    render(
      <V4NoteView
        editor={false}
        noteKey="n"
        note={{
          threadId: "t",
          noteId: "n1",
          title: "Spring campaign: hero photos and the launch date",
          quote: "Legal also needs the final copy by Thursday noon.",
          place: "Inbox",
          titleLine: false,
        }}
      />,
    );
    expect(screen.getByText("Spring campaign: hero photos and the launch date")).toBeTruthy();
    expect(screen.getByText("Legal also needs the final copy by Thursday noon.")).toBeTruthy();
  });
});
