// MV4-13: Mail v4 on the web (specs/mail-v4.md §15, §11, AC66; #web): the linked
// conversations with their link flags, Task on the right, the bar's Search and Quick
// capture only, and nothing read but what the links carry.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { NewButton, SearchButton } from "@/components/app/top-bar-right";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { MailEngine } from "@/lib/runtime.types.mail-engine";

import { mailStore } from "../store/mail-store";
import { v4WebWorld } from "../testing/v4-web-world";
import { linkedRefs, MailV4Web, type WebMailSource } from "./web-page";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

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
});
afterEach(() => {
  cleanup();
  mailStore.setState({ engine: null });
});

function source(over: Partial<WebMailSource> = {}): WebMailSource {
  const world = v4WebWorld();
  const unlinked = { ...world.refs[0]!, id: "web:plain", subject: "Not linked to anything" };
  return {
    refs: [...world.refs, unlinked],
    links: world.links,
    loading: false,
    taskFor: (id) => world.tasks[id] ?? null,
    ...over,
  };
}

async function mount(src = source(), highlighted: string | null = null) {
  const opened: string[] = [];
  render(
    <TooltipProvider>
      <MailV4Web
        source={src}
        nowMs={v4WebWorld().nowMs}
        highlightedRefId={highlighted}
        onOpenEntity={(e) => opened.push(`${e.kind}:${e.id}`)}
      />
      <nav aria-label="Top bar">
        <NewButton />
        <SearchButton />
      </nav>
    </TooltipProvider>,
  );
  await tick();
  return { opened };
}

const rows = () => [...document.querySelectorAll<HTMLElement>("[data-web-row]")];

describe("Mail v4 on the web (#web, AC66)", () => {
  it("lists the linked conversations, each with its link flag; one place in the left panel", async () => {
    await mount();
    const places = screen.getByRole("navigation", { name: "Mail places" });
    expect(
      within(places)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Linked conversations, 3"]);
    const list = document.querySelector<HTMLElement>("[data-mail-web]")!;
    expect(list.textContent).toContain(
      "Your mail lives on your computer. Here: the conversations linked to your tasks, notes and contacts.",
    );
    within(list).getByRole("heading", { name: "Mail" });
    expect(rows().map((r) => r.dataset.threadRefId)).toEqual(["web:ana", "web:sam", "web:dana"]);
    expect(rows().map((r) => r.querySelector("[data-row-flags]")?.textContent)).toEqual([
      "Task: Send two harbour crops to Ana",
      "Note: Rebrand call prep",
      "Contact: Dana Whitfield",
    ]);
    // A conversation linked to nothing isn't here.
    expect(list.textContent).not.toContain("Not linked to anything");
  });

  it("the top bar has Search, not New (Live capsules moved both there)", async () => {
    await mount();
    const bar = screen.getByRole("navigation", { name: "Top bar" });
    expect(within(bar).getByRole("button", { name: /^Search/ })).toBeTruthy();
    expect(within(bar).queryByRole("button", { name: /^Create new|^New email/ })).toBeNull();
  });

  it("the right card is Task: the selected conversation's task, from the email it came from", async () => {
    await mount();
    const panel = document.querySelector<HTMLElement>('[data-mail-panel="task"]')!;
    within(panel).getByRole("heading", { name: "Send two harbour crops to Ana" });
    expect(panel.textContent).toContain("Spring campaign: hero photos and the launch date");
    expect(panel.textContent).toContain("Fjordline, Spring");
    // Sam's conversation has a note, not a task.
    fireEvent.click(rows()[1]!);
    await tick();
    expect(panel.textContent).toContain("No task for this email");
    expect(within(panel).queryByRole("button", { name: /Make a task/ })).toBeNull();
  });

  it("shows each conversation's subject and sender only, never the stored preview (call 125 b)", async () => {
    const src = source();
    await mount(src);
    const panel = document.querySelector<HTMLElement>('[data-mail-panel="task"]')!;
    for (const r of rows()) {
      const ref = src.refs.find((x) => x.id === r.dataset.threadRefId)!;
      expect(ref.snippet.length).toBeGreaterThan(0);
      expect(r.textContent).not.toContain(ref.snippet);
      expect(r.getAttribute("aria-label")).not.toContain(ref.snippet);
    }
    expect(panel.textContent).not.toContain("Could we see two more crops");
    expect(panel.textContent).toContain("Spring campaign: hero photos and the launch date");
  });

  it('hides "Also mark the email as Done" on the web: there is no mail here (call 126 b)', async () => {
    await mount();
    const panel = document.querySelector<HTMLElement>('[data-mail-panel="task"]')!;
    within(panel).getByRole("heading", { name: "Send two harbour crops to Ana" });
    expect(panel.textContent).not.toContain("Also mark the email as Done");
    expect(panel.textContent).not.toContain("When you complete this task");
    expect(within(panel).queryByRole("checkbox")).toBeNull();
  });

  it("drops Re: and Fwd: from subjects, as every other Mail v4 list does", async () => {
    await mount();
    const dana = rows().find((r) => r.dataset.threadRefId === "web:dana")!;
    expect(dana.textContent).toContain("Proposal for Q1 retainer");
    expect(dana.textContent).not.toContain("Re: Proposal");
  });

  it("a link flag opens what it links to", async () => {
    const { opened } = await mount();
    fireEvent.click(within(rows()[1]!).getByRole("button", { name: "Note: Rebrand call prep" }));
    expect(opened).toEqual(["note:web-note:rebrand"]);
  });

  it("a row with many links shows the first three, then +N; its name still reads them all", async () => {
    const world = v4WebWorld();
    const many = Array.from({ length: 7 }, (_, i) => ({
      kind: "note" as const,
      id: `n${i}`,
      title: `Note ${i + 1}`,
    }));
    await mount(source({ links: { ...world.links, "web:ana": many } }));
    const ana = rows().find((r) => r.dataset.threadRefId === "web:ana")!;
    expect(ana.querySelectorAll("button[data-flag]")).toHaveLength(3);
    expect(ana.querySelector("[data-flag-more]")?.textContent).toBe("+4");
    expect(ana.getAttribute("aria-label")).toContain("Note: Note 7");
    // +4 shows the rest, each one opening what it links to.
    fireEvent.click(within(ana).getByRole("button", { name: "Show 4 more links" }));
    await tick();
    expect(ana.querySelectorAll("button[data-flag]")).toHaveLength(7);
    expect(ana.querySelector("[data-flag-more]")).toBeNull();
  });

  it("a ?thread= deep link selects its conversation", async () => {
    await mount(source(), "web:dana");
    expect(
      rows()
        .find((r) => r.dataset.threadRefId === "web:dana")
        ?.getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("j and k walk the list", async () => {
    await mount();
    const list = screen.getByRole("listbox", { name: "Linked conversations" });
    fireEvent.keyDown(list, { key: "j" });
    await tick();
    expect(rows()[1]!.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(list, { key: "k" });
    await tick();
    expect(rows()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  it("loading shows skeleton rows, not the empty line", async () => {
    await mount(source({ refs: [], links: undefined, loading: true }));
    screen.getByRole("status", { name: "Loading linked conversations" });
    expect(screen.queryByText("No linked conversations yet")).toBeNull();
  });

  it("reads nothing but the refs and their links: no mail engine, no body", async () => {
    const touched: string[] = [];
    const engine = new Proxy({} as MailEngine, {
      get: (_, key) => {
        touched.push(String(key));
        return () => Promise.reject(new Error("no mail on the web"));
      },
    });
    mailStore.setState({ engine });
    await mount();
    expect(rows()).toHaveLength(3);
    expect(touched).toEqual([]);
  });
});

// S7, S18: a ref whose links weren't read still shows; a failed read says it couldn't load.
describe("Mail v4 on the web when a read fails (S7, S18)", () => {
  it("after a failed links read, a ref whose links weren't read is kept, not hidden", () => {
    const src = source();
    const unread = { ...src.refs[0]!, id: "web:unread", subject: "Links not read" };
    const links = { ...src.links, "web:plain": [] };
    const ids = linkedRefs({ ...src, links, refs: [...src.refs, unread], failed: "links" }).map(
      (r) => r.id,
    );
    expect(ids).toContain("web:unread");
    expect(ids).not.toContain("web:plain");
  });

  it("the refs couldn't be read: says so, never 'No linked conversations yet'", async () => {
    await mount(source({ refs: [], links: undefined, failed: "refs" }));
    screen.getByText("Couldn't load your linked conversations. Try again in a moment.");
    expect(screen.queryByText("No linked conversations yet")).toBeNull();
  });

  it("the links couldn't be read: every conversation shows, under a line that says so", async () => {
    await mount(source({ links: undefined, failed: "links" }));
    screen.getByText("Couldn't load what these conversations are linked to.");
    expect(rows()).toHaveLength(4);
  });
});
