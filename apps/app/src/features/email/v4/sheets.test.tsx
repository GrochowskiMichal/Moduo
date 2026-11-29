// MV4-10: Mail v4's sheets and drag on the v4 fixture world (specs/mail-v4.md §9;
// AC49–AC52): @ and ⇧D open their sheets, Assign makes the teammate's task and the row
// says so, nothing posts without Post, a failed post keeps the message and Retry posts
// it, a card without an excerpt carries subject and sender only, a drag shows its count
// and lit targets, a drop links with an Undo that unlinks, a drop on a channel only opens
// the sheet, and Quick capture is offered the email, not linked to it.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Toaster } from "sonner";

import { TooltipProvider } from "@/components/ui/tooltip";
import { getCaptureSource } from "@/lib/capture-source";
import { HotkeyScope } from "@/lib/hotkeys/scope";

import { parseStored } from "../../chat/markup-v2";
import { messageNonce } from "../reader/sanitize";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { resetV4WorkLogForTest, v4WorkLog } from "../testing/v4-work-world";
import { MailPage } from "../ui/mail-page";
import { EMAIL_IFRAME_SELECTION_MESSAGE } from "../utils/email-html";
import { assignLine } from "./assign-sheet";
import { resetAssignedMarksForTest } from "./assigned-marks";
import { endV4Drag } from "./drag-state";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { resetSearchTabsForTest } from "./saved-tabs";
import { chatBody, dropTargetsFrom, emailsLabel, shortSubject } from "./work-port";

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
  // Radix Select in the DOM stand-in.
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
});
beforeEach(() => {
  window.localStorage.clear();
  Object.defineProperty(window, "innerWidth", { configurable: true, get: () => 1440 });
  resetGroupedSendersForTest();
  resetSearchTabsForTest();
  resetV4WorkLogForTest();
  resetAssignedMarksForTest();
});
afterEach(() => {
  endV4Drag();
  cleanup();
  window.localStorage.clear();
});

/** The v4 page in Split, so the list and the open email are both on screen. */
async function mountV4(extra: MailFixtureScenario[] = [], initialThreadId = "v4:t1") {
  const scenario: MailFixtureScenario[] = ["v4", ...extra];
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  store.setState((s) => ({ behavior: { ...s.behavior, layout: "split" } }));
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
          v4
        />
      </HotkeyScope>
      <Toaster />
    </TooltipProvider>,
  );
  await settle();
  return { store, engine };
}

const key = (k: string, code: string, shiftKey = false) =>
  act(() => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: k, code, shiftKey, bubbles: true, cancelable: true }),
    );
  });
const sheet = (kind: string) => document.querySelector<HTMLElement>(`[data-mail-sheet="${kind}"]`);
const row = (id: string) => document.querySelector<HTMLElement>(`[data-thread-id="${id}"]`);
const reader = () => document.querySelector<HTMLElement>("[data-reader-v4]");

/** Selects `phrase` in the open email (a text body, in the page). */
function select(phrase: string) {
  const walker = document.createTreeWalker(reader()!, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node && !(node.textContent ?? "").includes(phrase)) node = walker.nextNode();
  expect(node).toBeTruthy();
  const text = node?.textContent ?? "";
  const range = document.createRange();
  range.setStart(node as Node, text.indexOf(phrase));
  range.setEnd(node as Node, text.indexOf(phrase) + phrase.length);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
}

/** The open HTML email's frame posts `text` as its selection (from `source`, under `nonce`). */
function frameSelects(text: string, opts: { source?: "frame" | "page"; nonce?: string } = {}) {
  const frame = reader()?.querySelector("iframe") as HTMLIFrameElement;
  expect(frame).toBeTruthy();
  const messageId = frame.closest("[data-message-id]")?.getAttribute("data-message-id") ?? "";
  const source = opts.source === "page" ? window : frame.contentWindow;
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          type: EMAIL_IFRAME_SELECTION_MESSAGE,
          nonce: opts.nonce ?? messageNonce(messageId),
          text,
        },
        source,
      }),
    );
  });
}

describe("an HTML email's selection (excerpts from the sandboxed frame)", () => {
  it("reaches the Assign and Discuss sheets", async () => {
    await mountV4([], "v4:r1");
    frameSelects("Name the person who signs off, by name.");
    key("@", "Digit2", true);
    await settle();
    expect(sheet("assign")?.querySelector("[data-sheet-excerpt]")?.textContent).toBe(
      "“Name the person who signs off, by name.”",
    );
    fireEvent.click(within(sheet("assign") as HTMLElement).getByRole("button", { name: "Cancel" }));
    await settle();
    key("D", "KeyD", true);
    await settle();
    expect(sheet("chat")?.querySelector("[data-sheet-excerpt]")?.textContent).toBe(
      "“Name the person who signs off, by name.”",
    );
  });

  it("ignores a message from another window or with the wrong nonce", async () => {
    await mountV4([], "v4:r1");
    frameSelects("From the page", { source: "page" });
    frameSelects("Wrong nonce", { nonce: "bm90LXRoZS1ub25jZQ==" });
    key("@", "Digit2", true);
    await settle();
    expect(sheet("assign")?.textContent).toContain("No excerpt yet.");
  });

  it("forgets the selection when the frame clears it", async () => {
    await mountV4([], "v4:r1");
    frameSelects("Name the person who signs off, by name.");
    frameSelects("");
    key("@", "Digit2", true);
    await settle();
    expect(sheet("assign")?.textContent).toContain("No excerpt yet.");
  });
});

describe("the sheets' words", () => {
  it("cuts a subject at a word and counts the rest", () => {
    expect(shortSubject("Spring campaign: hero photos and the launch date")).toBe(
      "Spring campaign: hero photos…",
    );
    expect(
      emailsLabel([
        { subject: "Spring campaign: hero photos and the launch date" },
        { subject: "Invoice" },
      ]),
    ).toBe("Spring campaign: hero photos… and 1 more");
  });

  it("says the Assign line as the spec quotes it for Tomasz, and without a pronoun otherwise", () => {
    expect(assignLine({ id: "t", name: "Tomasz Nowak", pronoun: "he" }, "Dana")).toBe(
      "Tomasz gets a task with this note and excerpt. The email stays on your computer: he writes to Dana from his own mail. You'll see here when he's done.",
    );
    expect(assignLine({ id: "x", name: "Sam Lee" }, "Dana")).toContain(
      "they write to Dana from their own mail. You'll see here when they're done.",
    );
  });

  it("posts the card with the excerpt, or subject and sender only without one", () => {
    const ana = { refId: "r1", subject: "Spring campaign", sender: "Ana Ruiz" };
    expect(chatBody("Which crop?", [ana], "the harbour shot")).toBe(
      "Which crop?\n\nEmail from Ana Ruiz: Spring campaign\nmoduo://email_thread/r1\n> “the harbour shot”",
    );
    expect(chatBody("", [ana, { refId: "r2", subject: "Invoice", sender: "" }], "")).toBe(
      "Email from Ana Ruiz: Spring campaign\nmoduo://email_thread/r1\nEmail: Invoice\nmoduo://email_thread/r2",
    );
  });

  it("keeps a stranger's subject, name and excerpt as plain text in the chat post", () => {
    const person = "moduo://person/11111111-1111-1111-1111-111111111111";
    const body = chatBody(
      "",
      [
        {
          refId: "22222222-2222-2222-2222-222222222222",
          subject: `Hi @channel\n${person}\r\n> fake quote **bold** [x](https://e.vil)`,
          sender: "Eve\u0000\n- list",
        },
      ],
      `@Channel ${person}`,
    );
    const tree = parseStored(body);
    const leaves = tree.flatMap((b) => ("c" in b ? b.c : []));
    expect(leaves.some((l) => l.t === "channel")).toBe(false);
    expect(leaves.some((l) => l.t === "link")).toBe(false);
    expect(leaves.filter((l) => l.t === "ref")).toEqual([
      { t: "ref", type: "email_thread", id: "22222222-2222-2222-2222-222222222222" },
    ]);
    expect(tree.map((b) => b.t)).toEqual(["p", "quote"]);
    expect(body.split("\n")).toHaveLength(3);
    expect(
      chatBody("", [{ refId: "r", subject: "x".repeat(500), sender: "" }], "").length,
    ).toBeLessThan(260);
  });

  it("offers the email's links, its sender and the channel linked to its project as targets", () => {
    const targets = dropTargetsFrom({
      links: [
        {
          linkId: "l1",
          entity: { type: "bucket", id: "p1", label: "Spring" },
          source: { type: "email_thread", id: "r" },
          target: { type: "bucket", id: "p1" },
          relationKind: "references",
        },
      ],
      contact: { id: "c1", name: "Ana Ruiz" },
      openTask: { id: "t1", title: "Hero photos", due: "Fri" },
      channels: [{ id: "ch1", name: "fjordline", link: { type: "bucket", id: "p1" } }],
    });
    expect(targets.map((t) => `${t.kind}:${t.label}`)).toEqual([
      "task:Hero photos",
      "project:Spring",
      "chat:#fjordline",
      "contact:Ana Ruiz",
    ]);
  });
});

describe("Assign (@, AC49)", () => {
  it("@ opens the sheet; Assign makes the teammate's task with note, due date and excerpt, and the row says so", async () => {
    await mountV4([], "v4:t1");
    expect(row("v4:t1")?.textContent).not.toContain("Assigned to");
    select("Legal also needs the final copy");
    key("@", "Digit2", true);
    await settle();
    const s = sheet("assign");
    expect(s).toBeTruthy();
    expect(s?.textContent).toContain("Assign to a teammate");
    expect(s?.textContent).toContain("Excerpt Tomasz gets");
    expect(s?.textContent).toContain("“Legal also needs the final copy”");
    expect(s?.textContent).toContain(
      "The email stays on your computer: he writes to Ana from his own mail.",
    );
    fireEvent.change(within(s as HTMLElement).getByLabelText("Note"), {
      target: { value: "Can you send her the crops?" },
    });
    fireEvent.click(within(s as HTMLElement).getByRole("button", { name: /Assign/ }));
    await settle();
    expect(v4WorkLog().assigned).toEqual([
      {
        threadId: "v4:t1",
        to: "Tomasz Nowak",
        note: "Can you send her the crops?",
        excerpt: "Legal also needs the final copy",
        dueDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
    ]);
    expect(sheet("assign")).toBeNull();
    expect(row("v4:t1")?.textContent).toContain("Assigned to Tomasz");
    // Its Undo takes the task back and the row stops saying it.
    const toastEl = (
      await screen.findByText("Assigned to Tomasz", { selector: "[data-title]" })
    ).closest("[data-sonner-toast]") as HTMLElement;
    fireEvent.click(within(toastEl).getByRole("button", { name: "Undo" }));
    await settle();
    expect(v4WorkLog().assigned).toHaveLength(0);
    expect(row("v4:t1")?.textContent).not.toContain("Assigned to");
  });

  it("an Undo that can't take the task back keeps the row's mark and says so", async () => {
    await mountV4(["undoFails"], "v4:t1");
    key("@", "Digit2", true);
    await settle();
    fireEvent.click(within(sheet("assign") as HTMLElement).getByRole("button", { name: /Assign/ }));
    await settle();
    expect(row("v4:t1")?.textContent).toContain("Assigned to Tomasz");
    const toastEl = (
      await screen.findByText("Assigned to Tomasz", { selector: "[data-title]" })
    ).closest("[data-sonner-toast]") as HTMLElement;
    fireEvent.click(within(toastEl).getByRole("button", { name: "Undo" }));
    await settle();
    expect(v4WorkLog().assigned).toHaveLength(1);
    expect(row("v4:t1")?.textContent).toContain("Assigned to Tomasz");
    expect(await screen.findByText("Couldn't take it back.")).toBeTruthy();
  });

  it("Cancel makes nothing; a teammate without Mail gets the task, never the email", async () => {
    await mountV4([], "v4:t5");
    key("@", "Digit2", true);
    await settle();
    expect(sheet("assign")?.textContent).toContain("No excerpt yet.");
    fireEvent.click(within(sheet("assign") as HTMLElement).getByRole("button", { name: "Cancel" }));
    await settle();
    expect(sheet("assign")).toBeNull();
    expect(v4WorkLog().assigned).toHaveLength(0);

    key("@", "Digit2", true);
    await settle();
    const s = sheet("assign") as HTMLElement;
    fireEvent.pointerDown(within(s).getByRole("combobox", { name: "Teammate" }), {
      button: 0,
      pointerType: "mouse",
    });
    await settle(2);
    fireEvent.click(screen.getByRole("option", { name: /Ola Wiśniewska/ }));
    await settle(2);
    expect(s.textContent).toContain("Excerpt Ola gets");
    fireEvent.keyDown(within(s).getByLabelText("Note"), { key: "Enter", metaKey: true });
    await settle();
    expect(v4WorkLog().assigned.map((x) => [x.threadId, x.to, x.excerpt])).toEqual([
      ["v4:t5", "Ola Wiśniewska", ""],
    ]);
    expect(row("v4:t5")?.textContent).toContain("Assigned to Ola");
  });
});

describe("Discuss in chat (⇧D, AC50)", () => {
  it("opens on the client's channel with the card, and nothing posts without Post", async () => {
    await mountV4([], "v4:t1");
    key("D", "KeyD", true);
    await settle();
    const s = sheet("chat") as HTMLElement;
    expect(s.textContent).toContain("Discuss in chat");
    expect(s.textContent).toContain("#fjordline");
    expect(s.querySelector("[data-chat-card]")?.textContent).toContain("Ana Ruiz");
    expect(s.textContent).toContain("No excerpt yet. Select text in the email to add one.");
    expect(s.textContent).toContain(
      "Teammates see the subject, the sender and the excerpt you pick. The email stays on your computer.",
    );
    fireEvent.change(within(s).getByLabelText("Your message"), {
      target: { value: "Which crop?" },
    });
    fireEvent.click(within(s).getByRole("button", { name: "Cancel" }));
    await settle();
    expect(v4WorkLog().posts).toHaveLength(0);

    key("D", "KeyD", true);
    await settle();
    fireEvent.click(within(sheet("chat") as HTMLElement).getByRole("button", { name: /Post/ }));
    await settle();
    const post = v4WorkLog().posts[0];
    expect(post?.to).toBe("#fjordline");
    // No excerpt: subject and sender only, nothing quoted, never the email's text.
    expect(post?.body).toBe(
      "Email from Ana Ruiz: Spring campaign: hero photos and the launch date\nmoduo://email_thread/fixture-ref-v4:t1",
    );
  });

  it("a failed post keeps the message and Retry posts it once", async () => {
    await mountV4(["postFails"], "v4:t1");
    select("Legal also needs the final copy");
    key("D", "KeyD", true);
    await settle();
    const s = sheet("chat") as HTMLElement;
    expect(s.querySelector("[data-sheet-excerpt]")?.textContent).toBe(
      "“Legal also needs the final copy”",
    );
    fireEvent.change(within(s).getByLabelText("Your message"), {
      target: { value: "Which crop?" },
    });
    fireEvent.click(within(s).getByRole("button", { name: /Post/ }));
    await settle();
    expect(s.textContent).toContain("Couldn't post to #fjordline. Your message is kept.");
    expect((within(s).getByLabelText("Your message") as HTMLInputElement).value).toBe(
      "Which crop?",
    );
    expect(v4WorkLog().posts).toHaveLength(0);
    fireEvent.click(within(s).getByRole("button", { name: "Retry" }));
    await settle();
    expect(v4WorkLog().posts).toHaveLength(1);
    expect(v4WorkLog().posts[0]?.body).toBe(
      "Which crop?\n\nEmail from Ana Ruiz: Spring campaign: hero photos and the launch date\nmoduo://email_thread/fixture-ref-v4:t1\n> “Legal also needs the final copy”",
    );
    expect(sheet("chat")).toBeNull();
  });
});

function dataTransfer() {
  const data = new Map<string, string>();
  return {
    setData: (t: string, v: string) => void data.set(t, v),
    getData: (t: string) => data.get(t) ?? "",
    setDragImage: () => {},
    effectAllowed: "",
    dropEffect: "",
    get types() {
      return [...data.keys()];
    },
  };
}

describe("drag (AC51)", () => {
  it("carries the picked rows with a count, lights a target, links on drop and Undo unlinks", async () => {
    await mountV4([], "v4:t1");
    fireEvent.click(row("v4:t5") as HTMLElement, { metaKey: true });
    fireEvent.click(row("v4:t1") as HTMLElement, { metaKey: true });
    await settle();
    const dt = dataTransfer();
    fireEvent.dragStart(row("v4:t1") as HTMLElement, { dataTransfer: dt });
    await settle();
    const target = document.querySelector<HTMLElement>('[data-drop-target="task"]');
    expect(target).toBeTruthy();
    expect(document.querySelector('[data-panel-view="drop"]')?.textContent).toContain(
      "Drop to link",
    );
    fireEvent.dragOver(target as HTMLElement, { dataTransfer: dt, clientX: 900, clientY: 200 });
    await settle(2);
    expect(target?.getAttribute("data-hot")).toBe("true");
    const ghost = document.querySelector("[data-mail-drag-ghost]");
    expect(ghost?.textContent).toContain("2");
    expect(ghost?.textContent).toContain("and 1 more");
    fireEvent.drop(target as HTMLElement, { dataTransfer: dt });
    await settle();
    expect(
      v4WorkLog()
        .links.map((l) => l.threadId)
        .sort(),
    ).toEqual(["v4:t1", "v4:t5"]);
    const toastText = await screen.findByText("Linked 2 emails to Hero photos");
    expect(document.querySelector('[data-panel-view="drop"]')).toBeNull();
    const toastEl = toastText.closest("[data-sonner-toast]") as HTMLElement;
    fireEvent.click(within(toastEl).getByRole("button", { name: "Undo" }));
    await settle();
    expect(v4WorkLog().links).toHaveLength(0);
  });

  it("a drop on a channel opens Discuss in chat on it and posts nothing", async () => {
    await mountV4([], "v4:t1");
    const dt = dataTransfer();
    fireEvent.dragStart(row("v4:t1") as HTMLElement, { dataTransfer: dt });
    await settle();
    const chan = document.querySelector<HTMLElement>('[data-drop-target="chat"]') as HTMLElement;
    fireEvent.dragOver(chan, { dataTransfer: dt });
    fireEvent.drop(chan, { dataTransfer: dt });
    await settle();
    const s = sheet("chat") as HTMLElement;
    expect(s).toBeTruthy();
    expect(s.textContent).toContain("#fjordline");
    expect(v4WorkLog().posts).toHaveLength(0);
    expect(v4WorkLog().links).toHaveLength(0);
  });
});

describe("Quick capture's offer (AC52)", () => {
  it("offers the focused email by its subject, not linked until clicked", async () => {
    await mountV4([], "v4:t1");
    const source = getCaptureSource();
    expect(source).toMatchObject({
      kind: "email",
      label: "Spring campaign: hero photos…",
      offer: true,
    });
  });
});
