// Mail v4 final pass, the right panel and its links (builder P): the note's editor takes
// the keyboard only right after `n` (P6), Details reads a project linked as Tasks'
// bucket (P7), Contact says so when no one else is on the email (P11), Assign with no
// teammates says so (P12), a drag leaves the remembered view alone and ends even when
// its row went away (P13, E15), Discuss's Retry to a new place is a new message (P15),
// `t` on an email that has a task opens it (P16), the Task view's check (P17), the
// refusal copy (P20) and ⇧C's time (P3).

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Toaster } from "sonner";

import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import {
  createMailSpineCommands,
  type MailSpinePort,
  type MailThreadLink,
} from "../commands/spine";
import { mailPanelComeback, showMailPanel, toggleMailPanel } from "../panels/side-panel";
import type { MailTaskDetail } from "../panels/task-view";
import { createMailStore, type MailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine } from "../testing/fake-engine";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { nextEventSlot } from "../ui/mail-page-wiring";
import { V4AssignSheet } from "./assign-sheet";
import { V4DiscussSheet } from "./discuss-sheet";
import { currentV4Drag, endV4Drag, startV4Drag } from "./drag-state";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { type ContactInputs, contactState, senderOf } from "./panel-card";
import { factsFromLinks, isPermissionRefusal } from "./panel-model";
import { resetSearchTabsForTest } from "./saved-tabs";
import { V4ScheduleConfirm } from "./schedule-confirm";
import { teammatesFrom, useDragWatch } from "./use-v4-work";

// Notes' editor stands in as a probe: what it was mounted with.
const editorMounts = rs.hoisted(() => [] as { noteId: string; autoFocus: boolean }[]);
rs.mock("./panel-note-editor", () => ({
  default: (p: { noteId: string; takeFocus?: boolean }) => {
    editorMounts.push({ noteId: p.noteId, autoFocus: !!p.takeFocus });
    return <div data-note-editor={p.noteId} />;
  },
}));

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
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
});
beforeEach(() => {
  window.localStorage.clear();
  Object.defineProperty(window, "innerWidth", { configurable: true, get: () => 1440 });
  resetGroupedSendersForTest();
  resetSearchTabsForTest();
  editorMounts.length = 0;
});
afterEach(() => {
  endV4Drag();
  cleanup();
  window.localStorage.clear();
});

/** A spine whose writes only log; `links` answers each email's links. */
function fakeSpine(log: string[], links: Record<string, MailThreadLink[]> = {}) {
  let n = 0;
  const port: MailSpinePort = {
    linksFor: async (threadId) => links[threadId] ?? [],
    upsertRef: async () => ({ id: "ref1", created: true }),
    removeRef: async () => {},
    createTask: async (i) => {
      log.push(`task ${i.title}`);
      return { id: `task${++n}` };
    },
    deleteTask: async () => {},
    createNote: async (i) => (log.push(`note ${i.title}`), { id: `note${++n}` }),
    deleteNote: async () => {},
    createEvent: async () => ({ id: "ev1" }),
    deleteEvent: async () => {},
    isLinked: async () => false,
    createLink: async () => ({ id: `l${++n}` }),
    deleteLink: async () => {},
    resolveContactId: () => null,
  };
  return createMailSpineCommands(port);
}

const taskLink = (id: string): MailThreadLink => ({
  linkId: `l-${id}`,
  entity: { type: "task", id, label: "Ship it" },
  source: { type: "task", id },
  target: { type: "email_thread", id: "ref1" },
  relationKind: "spawned-from",
});

async function mountV4(
  initialThreadId: string,
  opts: {
    spine?: ReturnType<typeof fakeSpine>;
    taskFor?: (taskId: string) => MailTaskDetail | null;
    completeTask?: (taskId: string, done: boolean) => boolean;
  } = {},
) {
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", "v4");
  const engine = createFakeMailEngine({ scenario: ["v4"], now: () => V4_NOW_MS });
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
const reader = () => document.querySelector<HTMLElement>("[data-reader-v4]");
const title = () => reader()?.querySelector("[data-reader-title]")?.textContent;
const press = (key: string, init: KeyboardEventInit = {}) => {
  const code = /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : key;
  act(() => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ...init }),
    );
  });
};

const row = (senders: MailThreadRow["senders"], to?: MailThreadRow["to"]): MailThreadRow => ({
  threadId: "d1",
  accountId: "acc",
  subject: "Draft",
  snippet: "",
  senders,
  ...(to ? { to } : {}),
  lastDateMs: 1,
  messageCount: 1,
  unread: false,
  pinned: false,
  hasAttachments: false,
  hasInvite: false,
  tab: "personal",
  priority: false,
  muted: false,
  snoozedUntilMs: null,
});

describe("P6: the note's editor takes the keyboard only right after n", () => {
  it("n focuses the note it made; coming back to the email later doesn't", async () => {
    await mountV4("v4:t1", { spine: fakeSpine([]) });
    press("n");
    await settle();
    expect(view()).toBe("note");
    expect(editorMounts.at(-1)).toMatchObject({ autoFocus: true });
    const first = title();
    press("j");
    await settle();
    expect(title()).not.toBe(first);
    press("k");
    await settle();
    expect(title()).toBe(first);
    // The note is on show again, but moving through the list never lands in it.
    expect(document.querySelector("[data-note-editor]")).toBeTruthy();
    expect(editorMounts.at(-1)).toMatchObject({ autoFocus: false });
  });
});

describe("P7: Details reads a project linked as Tasks' bucket", () => {
  it("names the project whichever way it was linked", () => {
    const link = (type: string) => ({
      linkId: "l1",
      entity: { type, id: "p1", label: "Spring" },
      source: { type: "email_thread", id: "r" },
      target: { type, id: "p1" },
      relationKind: "references" as const,
    });
    expect(factsFromLinks([link("bucket")], undefined)?.project).toEqual({
      name: "Spring",
      emails: null,
    });
    expect(factsFromLinks([link("project")], undefined)?.project?.name).toBe("Spring");
  });
});

describe("P11: Contact when no one else is on the email", () => {
  const world = { panel: { fixture: false, contactState: null } } as ContactInputs["world"];
  const idle = { state: "idle", value: null } as const;
  const inputs = (r: MailThreadRow | null, rowRead: boolean): ContactInputs => ({
    threadId: "d1",
    sender: senderOf(r, ["me@x.com"]),
    row: r,
    rowRead,
    world,
    who: idle,
    detail: idle,
    mail: [],
    self: ["me@x.com"],
  });

  it("a draft to no one never offers you as a contact, and says no one else is on it", () => {
    const draft = row([{ name: "Me", email: "me@x.com" }], []);
    expect(senderOf(draft, ["me@x.com"])).toBeNull();
    expect(contactState(inputs(draft, true))).toEqual({ kind: "nobody" });
  });

  it("an email it couldn't read isn't a skeleton forever; one not read yet is", () => {
    expect(contactState(inputs(null, true))).toEqual({ kind: "nobody" });
    expect(contactState(inputs(null, false))).toEqual({ kind: "loading" });
  });

  it("mail only you wrote names the person it went to", () => {
    const sent = row([{ name: "Me", email: "me@x.com" }], [{ name: "Ana", email: "ana@x.org" }]);
    expect(senderOf(sent, ["me@x.com"])?.email).toBe("ana@x.org");
  });
});

describe("P12: Assign with no one to assign to", () => {
  it("says so instead of an empty sheet", () => {
    render(
      <V4AssignSheet
        teammates={[]}
        sender="Dana"
        excerpt=""
        today={new Date(V4_NOW_MS)}
        onAssign={async () => {}}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText("No teammates in this workspace yet.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Assign/ }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("combobox", { name: "Teammate" })).toBeNull();
  });

  it("offers only the people who can work in Tasks", () => {
    const m = (userId: string, perms: string[]) => ({
      userId,
      displayName: userId,
      isActive: true,
      removedAt: null,
      perms: perms as never,
    });
    expect(
      teammatesFrom(
        [
          m("me", ["tasks.edit"]),
          m("tom", ["tasks.edit"]),
          m("viewer", ["tasks.view"]),
          m("new", []),
        ],
        "me",
      ).map((t) => t.id),
    ).toEqual(["new", "tom"]);
  });
});

describe("P20: a refusal is about you, not the other module", () => {
  it("Assign refused for access says you can't add tasks here, without Retry", async () => {
    render(
      <V4AssignSheet
        teammates={[{ id: "tom", name: "Tomasz Nowak" }]}
        sender="Dana"
        excerpt=""
        today={new Date(V4_NOW_MS)}
        onAssign={async () => {
          throw { code: "42501", message: "new row violates row-level security policy" };
        }}
        onClose={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Assign/ }));
    await settle();
    expect(screen.getByRole("alert").textContent).toContain(
      "You can't add tasks in this workspace.",
    );
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("tells a permission refusal from a module that didn't answer", () => {
    // As Tasks' ops word them (supabase/migrations, tasks_op_create / tasks_op_assign).
    expect(
      isPermissionRefusal(new Error("You don't have edit access to Tasks in this workspace.")),
    ).toBe(true);
    expect(isPermissionRefusal(new Error("You don't have access to this task."))).toBe(true);
    // About the teammate, not you: it stays "Couldn't assign to Tomasz".
    expect(
      isPermissionRefusal({ code: "42501", message: "Viewers can't be assigned tasks." }),
    ).toBe(false);
    expect(isPermissionRefusal(new Error("Failed to fetch"))).toBe(false);
    expect(isPermissionRefusal(undefined)).toBe(false);
  });
});

describe("P15: Discuss's Retry after switching the place", () => {
  it("posts under a new id to the new place, and the same id again to the first", async () => {
    const ids: string[] = [];
    render(
      <V4DiscussSheet
        places={[
          { id: "c1", name: "#kestrel", kind: "channel" },
          { id: "c2", name: "#design", kind: "channel" },
        ]}
        place="c1"
        card={{ sender: "Dana", when: "9:12", title: "Proposal" }}
        excerpt=""
        onClose={() => {}}
        onPost={async (input) => {
          ids.push(`${input.to.id}:${input.messageId}`);
          throw new Error("refused");
        }}
      />,
    );
    const post = () => fireEvent.click(screen.getByRole("button", { name: /Post/ }));
    post();
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await settle();
    const [a, b] = ids;
    expect(a).toBe(b);
    // Switch to #design.
    fireEvent.click(screen.getByRole("combobox", { name: "Channel or person" }));
    fireEvent.click(await screen.findByRole("option", { name: "#design" }));
    post();
    await settle();
    const c = ids[2] ?? "";
    expect(c.startsWith("c2:")).toBe(true);
    expect(c.split(":")[1]).not.toBe(a?.split(":")[1]);
  });
});

describe("P16: t on an email that already has a task", () => {
  it("opens its task instead of making a second, and a quick double t makes one", async () => {
    const log: string[] = [];
    await mountV4("v4:t2", { spine: fakeSpine(log, { "v4:t3": [taskLink("task-9")] }) });
    press("t");
    press("t");
    await settle();
    expect(log).toEqual(["task Can we meet next week about the rebrand?"]);
    expect(view()).toBe("task");
    cleanup();
    const again: string[] = [];
    await mountV4("v4:t2", { spine: fakeSpine(again, { "v4:t2": [taskLink("task-9")] }) });
    press("t");
    await settle();
    expect(again).toEqual([]);
    expect(view()).toBe("task");
  });
});

describe("P17: the Task view's check", () => {
  const detail = (over: Partial<MailTaskDetail> = {}): MailTaskDetail => ({
    id: "task-9",
    title: "Ship it",
    status: "To do",
    due: null,
    project: null,
    notes: "",
    done: false,
    ...over,
  });

  it("shows a teammate's task as theirs and never ticks it for them", async () => {
    const asked: string[] = [];
    const { store } = await mountV4("v4:t2", {
      spine: fakeSpine([], { "v4:t2": [taskLink("task-9")] }),
      taskFor: () => detail({ assignee: { name: "Tomasz Nowak", you: false } }),
      completeTask: (id, done) => (asked.push(`${id}:${done}`), true),
    });
    act(() => showMailPanel(store, "task"));
    await settle();
    const facts = within(panel()!).getByRole("region", { name: "Task facts" });
    expect(facts.textContent).toMatch(/Assignee.*Tomasz Nowak/);
    const check = within(panel()!).getByRole("button", { name: "Complete the task" });
    fireEvent.click(check);
    await settle();
    expect(asked).toEqual([]);
  });

  it("a check Tasks refused clears, and the email stays where it is", async () => {
    const { store } = await mountV4("v4:t2", {
      spine: fakeSpine([], { "v4:t2": [taskLink("task-9")] }),
      taskFor: () => detail({ assignee: { name: "You", you: true } }),
      completeTask: () => false,
    });
    act(() => showMailPanel(store, "task"));
    await settle();
    const before = title();
    fireEvent.click(within(panel()!).getByRole("button", { name: "Complete the task" }));
    await settle();
    expect(title()).toBe(before);
    expect(
      within(panel()!)
        .getByRole("button", { name: "Complete the task" })
        .getAttribute("aria-pressed"),
    ).not.toBe("true");
  });
});

describe("P13 + E15: a drag and the panel", () => {
  function Watch({ store, on }: { store: MailStore; on: boolean }) {
    useDragWatch(store, on);
    return null;
  }

  it("shows the targets with the panel hidden without changing the view it remembers", () => {
    const store = createMailStore({});
    showMailPanel(store, "contact");
    toggleMailPanel(store);
    const asked = store.getState().panelAsked;
    const { rerender } = render(<Watch store={store} on />);
    expect(store.getState().panel).toBe("details");
    rerender(<Watch store={store} on={false} />);
    expect(store.getState().panel).toBeNull();
    expect(store.getState().panelAsked).toBe(asked);
    expect(mailPanelComeback(store)).toBe("contact");
  });

  it("ends a drag whose row went away: Esc, a pointer release, the window losing focus", async () => {
    const store = createMailStore({});
    for (const end of [
      () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
      () => window.dispatchEvent(new Event("pointerup")),
      () => window.dispatchEvent(new Event("blur")),
    ]) {
      startV4Drag(["a"], "A");
      const r = render(<Watch store={store} on />);
      act(end);
      await settle(2);
      expect(currentV4Drag()).toBeNull();
      r.unmount();
    }
  });
});

describe("P3: ⇧C shows when, before anything is sent", () => {
  it("starts at the next half hour for 30 minutes; the length you pick goes with it", async () => {
    const made: { guests: number; startMs: number; endMs: number }[] = [];
    render(
      <TooltipProvider>
        <V4ScheduleConfirm
          subject="Kickoff"
          picks={[{ email: "ana@x.org", name: "Ana", outside: true, checked: true }]}
          nowMs={V4_NOW_MS}
          onClose={() => {}}
          onCreate={(guests, at) => made.push({ guests: guests.length, ...at })}
        />
      </TooltipProvider>,
    );
    const slot = nextEventSlot(V4_NOW_MS);
    const dialog = screen.getByRole("dialog", { name: "Schedule" });
    expect(within(dialog).getByRole("button", { name: "Starts" })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Length" }));
    fireEvent.click(await screen.findByRole("option", { name: "45 min" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /Create and invite/ }));
    expect(made).toEqual([{ guests: 1, startMs: slot.startMs, endMs: slot.startMs + 45 * 60_000 }]);
  });

  it("Enter in a field of the time is the field's, never Create and invite", () => {
    const made: unknown[] = [];
    render(
      <V4ScheduleConfirm
        subject="Kickoff"
        picks={[]}
        nowMs={V4_NOW_MS}
        onClose={() => {}}
        onCreate={(g, at) => made.push([g, at])}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "Schedule" });
    const input = document.createElement("input");
    dialog.appendChild(input);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(made).toEqual([]);
  });
});
