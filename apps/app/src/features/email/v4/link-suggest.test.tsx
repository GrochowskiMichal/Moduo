// Call 169: "Link to {project}" for mail from a domain already tied to a project, once and
// quietly; `l` then ↵ links it through the link picker, never on its own; never for a free
// mail provider's domain; the most recent of several projects only.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { Toaster } from "sonner";

import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";

import { createMailSpineCommands, type MailSpinePort } from "../commands/spine";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { type MailLinkPickerArgs, MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import {
  noteRefSender,
  type ProjectFacts,
  type ProjectSources,
  publishLinkedProjects,
  resetLinkedProjectsForTest,
  suggestProject,
  useLinkSuggestion,
  useProjectSuggest,
  withSuggested,
} from "./link-suggest";
import { resetSearchTabsForTest } from "./saved-tabs";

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
  resetLinkedProjectsForTest();
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const project = (label: string, atMs: number, extra: Partial<{ open: boolean }> = {}) => ({
  label,
  atMs,
  open: true,
  ...extra,
});

describe("call 169: which project is offered", () => {
  const sources: ProjectSources = {
    linked: [
      { from: "ana@fjordline.example", projects: [{ id: "p-spring", atMs: 10 }] },
      { from: "ana@fjordline.example", projects: [{ id: "p-old", atMs: 5 }] },
      { from: "friend@gmail.com", projects: [{ id: "p-spring", atMs: 20 }] },
      { from: "dana@kestrel.example", projects: [{ id: "p-closed", atMs: 30 }] },
    ],
    projects: new Map<string, ProjectFacts>([
      ["p-spring", project("Fjordline, Spring", 1)],
      ["p-old", project("Fjordline, Winter", 1)],
      ["p-closed", project("Kestrel, Q4", 1, { open: false })],
      ["p-harbour", { ...project("Harbour Bank rebrand", 40), clientCompanyId: "co-harbour" }],
    ]),
    contacts: [{ id: "c-sam", emails: ["sam@harbourbank.example"], companyId: "co-harbour" }],
  };

  it("offers the most recent project linked from the same domain", () => {
    expect(suggestProject("jonas@fjordline.example", sources)).toEqual({
      id: "p-spring",
      label: "Fjordline, Spring",
    });
  });

  it("offers the project whose client is a contact's company at that domain", () => {
    expect(suggestProject("new.person@harbourbank.example", sources)?.label).toBe(
      "Harbour Bank rebrand",
    );
  });

  it("never for a free mail provider's domain, a closed project or an unknown domain", () => {
    expect(suggestProject("someone@gmail.com", sources)).toBeNull();
    expect(suggestProject("oskar@kestrel.example", sources)).toBeNull();
    expect(suggestProject("x@elsewhere.example", sources)).toBeNull();
    expect(suggestProject("not-an-address", sources)).toBeNull();
  });

  it("never on your own domain, an automated sender or an email that has a project", () => {
    const hint = { id: "p", label: "Team offsite" };
    const at = (over: Partial<Parameters<typeof useLinkSuggestion>[0]>) =>
      renderHook(() =>
        useLinkSuggestion({
          userId: null,
          workspaceId: "w",
          threadId: "t",
          email: "ana@fjordline.example",
          automated: false,
          self: ["maciej@northwind.studio"],
          linked: false,
          suggest: () => hint,
          ...over,
        }),
      ).result.current.hint;
    expect(at({})).toEqual(hint);
    expect(at({ email: "tomasz@northwind.studio" })).toBeNull();
    expect(at({ automated: true })).toBeNull();
    expect(at({ linked: true })).toBeNull();
    expect(at({ threadId: null })).toBeNull();
  });

  it("feeds a link made this session and read by the row flags", () => {
    noteRefSender("w", "th-ana", "Ana@Fjordline.example");
    act(() => publishLinkedProjects("w", ["th-ana"], { "th-ana": [{ id: "p1", atMs: 5 }] }));
    const { result } = renderHook(() =>
      useProjectSuggest("w", {
        refs: [],
        projects: [
          { id: "p1", name: "Spring", isSystem: false, updatedAt: "2025-11-20T10:00:00Z" },
          { id: "inbox", name: "Inbox", isSystem: true, updatedAt: "2025-11-20T10:00:00Z" },
        ],
        contacts: [],
      }),
    );
    expect(result.current("jonas@fjordline.example")).toEqual({ id: "p1", label: "Spring" });
    expect(result.current("someone@gmail.com")).toBeNull();
  });

  it("puts the suggestion first in the link picker, once", () => {
    const list = withSuggested(
      [
        { kind: "entity", ref: { type: "task", id: "t1" }, label: "Crops", icon: null },
        { kind: "entity", ref: { type: "project", id: "p-spring" }, label: "Spring", icon: null },
      ],
      { type: "project", id: "p-spring", label: "Fjordline, Spring" },
    );
    expect(list.map((c) => (c.kind === "entity" ? c.ref.id : ""))).toEqual(["p-spring", "t1"]);
    expect(withSuggested([], null)).toEqual([]);
  });
});

async function mountV4(
  log: string[],
  picker: { args: MailLinkPickerArgs | null },
  initialThreadId?: string,
) {
  const scenario: MailFixtureScenario[] = ["v4"];
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  let n = 0;
  const port: MailSpinePort = {
    linksFor: async () => [],
    upsertRef: async () => ({ id: "ref1", created: true }),
    removeRef: async () => {},
    createTask: async () => ({ id: "task1" }),
    deleteTask: async () => {},
    createNote: async () => ({ id: "note1" }),
    deleteNote: async () => {},
    createEvent: async () => ({ id: "ev1" }),
    deleteEvent: async () => {},
    isLinked: async () => false,
    createLink: async (i) => (log.push(`link ${i.target.type} ${i.target.id}`), { id: `l${++n}` }),
    deleteLink: async () => {},
    resolveContactId: () => null,
  };
  render(
    <TooltipProvider>
      <HotkeyScope scope="email">
        <MailPage
          store={store}
          compose={createFakeCompose()}
          now={() => V4_NOW_MS}
          initialThreadId={initialThreadId}
          spine={createMailSpineCommands(port)}
          renderLinkPicker={(args) => {
            picker.args = args;
            // ↵ in the picker takes its first row: the suggestion.
            const first = withSuggested([], args.suggested)[0];
            return (
              <button
                type="button"
                data-test-picker
                onClick={() =>
                  first?.kind === "entity" &&
                  args.onPick({ type: first.ref.type, id: first.ref.id, label: first.label })
                }
              >
                Pick
              </button>
            );
          }}
          v4
        />
      </HotkeyScope>
      <Toaster />
    </TooltipProvider>,
  );
  await settle();
}

const suggestion = () => document.querySelector<HTMLElement>("[data-link-suggestion]");
const open = async (threadId: string) => {
  fireEvent.click(document.querySelector(`[data-thread-id="${threadId}"]`)!);
  await settle();
};

describe("call 169: in the panel", () => {
  it("Jonas at fjordline.example is offered Ana's project; l then ↵ links it", async () => {
    const log: string[] = [];
    const picker = { args: null as MailLinkPickerArgs | null };
    await mountV4(log, picker, "v4:j1");
    expect(suggestion()?.textContent).toContain("Link to Fjordline: Spring campaign");
    // Nothing was linked by showing it.
    expect(log).toEqual([]);
    fireEvent.keyDown(document.body, { key: "l" });
    await settle();
    // A project's registry type, as the picker's own project rows carry it.
    expect(picker.args?.suggested).toMatchObject({
      type: "bucket",
      label: "Fjordline: Spring campaign",
    });
    fireEvent.click(document.querySelector("[data-test-picker]")!);
    await settle(20);
    expect(log).toEqual(["link bucket fixture:project:Fjordline: Spring campaign"]);
  });

  it("by hand: the Fjordline tab's other mail from fjordline.example offers it", async () => {
    await mountV4([], { args: null });
    const tab = [...document.querySelectorAll<HTMLButtonElement>("button[data-tab]")].find(
      (t) => !t.closest('[aria-hidden="true"]') && t.textContent?.startsWith("Fjordline"),
    )!;
    fireEvent.click(tab);
    await settle();
    const ids = [...document.querySelectorAll<HTMLElement>("[data-thread-id]")]
      .map((r) => r.getAttribute("data-thread-id"))
      .filter((id): id is string => !!id && id !== "v4:t1");
    expect(ids.length).toBeGreaterThan(0);
    await open(ids[0]!);
    expect(suggestion()?.textContent).toContain("Link to Fjordline: Spring campaign");
  });

  it("not on the email that is itself linked; Not now puts it away for the domain", async () => {
    await mountV4([], { args: null });
    // Ana's own email links the project: nothing to offer there.
    await open("v4:t1");
    expect(document.querySelector('[data-panel-view="contact"]')?.textContent).toContain(
      "Ana Ruiz",
    );
    expect(suggestion()).toBeNull();
    cleanup();
    await mountV4([], { args: null }, "v4:j1");
    expect(suggestion()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await settle();
    expect(suggestion()).toBeNull();
    // Not again for fjordline.example this session.
    cleanup();
    await mountV4([], { args: null }, "v4:j1");
    expect(suggestion()).toBeNull();
  });
});
