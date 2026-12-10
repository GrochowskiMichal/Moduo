// Call 164: a quiet line above a message whose sender the engine doubts (failed SPF/DKIM,
// or a display name copying a contact from another domain): "This may not be who it says
// it's from." and a short reason. Never shown when the engine says nothing.

import { afterEach, beforeAll, describe, expect, it } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import type { MailMessage, MailSenderWarning } from "@/lib/runtime.types.mail-engine";

import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { V4_LOOKALIKE_ADDRESS, V4_LOOKALIKE_THREAD } from "../testing/fake-engine-reader-v4";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { V4Conversation } from "./reader-conversation";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const message = (id: string, senderWarning?: MailSenderWarning): MailMessage =>
  ({
    id,
    messageId: `<${id}@x.test>`,
    from: { name: "Marco Bellini", email: "marco@x.test" },
    to: [{ name: "", email: "me@x.test" }],
    cc: [],
    dateMs: V4_NOW_MS - 3_600_000,
    subject: "Invoice",
    snippet: `snippet ${id}`,
    unread: false,
    bodyState: "full",
    html: null,
    text: `text of ${id}`,
    quoteOffset: null,
    trackerCount: 0,
    attachments: [],
    listUnsubscribe: null,
    hasInvite: false,
    ...(senderWarning ? { senderWarning } : {}),
  }) as MailMessage;

function mount(messages: MailMessage[]) {
  render(
    <TooltipProvider>
      <V4Conversation
        threadId="t1"
        messages={messages}
        nowMs={V4_NOW_MS}
        self={new Set(["me@x.test"])}
        images={() => ({
          policy: "block",
          senderIsContact: false,
          senderAllowed: false,
          loadedForMessage: false,
        })}
        trackerBlocking
        offline={false}
        darkSurface={false}
        newsletter={false}
        proxied={false}
        files={{}}
      />
    </TooltipProvider>,
  );
}

const line = () => document.querySelector<HTMLElement>("[data-reader-sender-warning]");

describe("the sender warning line (call 164)", () => {
  it("failed sender checks: one line above the message, not a banner", () => {
    mount([message("m1", { kind: "auth" })]);
    expect(line()?.textContent).toBe(
      "This may not be who it says it's from. It failed the sender checks.",
    );
    expect(line()?.getAttribute("role")).toBeNull();
    expect(document.querySelector("[data-reader-banner]")).toBeNull();
    // Above the message it is about.
    const article = document.querySelector("article[data-message-id='m1']")!;
    expect(line()!.compareDocumentPosition(article) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("a name copying a contact names the contact", () => {
    mount([message("m1", { kind: "lookalike", contact: "Ana Ruiz" })]);
    expect(line()?.textContent).toBe(
      "This may not be who it says it's from. The name matches your contact Ana Ruiz, but the address is different.",
    );
  });

  it("a lookalike with no contact named still says why", () => {
    mount([message("m1", { kind: "lookalike" })]);
    expect(line()?.textContent).toBe(
      "This may not be who it says it's from. The name matches one of your contacts, but the address is different.",
    );
  });

  it("says nothing when the engine doesn't flag the sender", () => {
    mount([message("m1"), message("m2")]);
    expect(line()).toBeNull();
    expect(document.body.textContent).not.toContain("may not be who");
  });
});

describe("the fixture's senderWarning scenario (call 164)", () => {
  it("Marco's invoice comes from a lookalike address, flagged as copying his name", async () => {
    const engine = createFakeMailEngine({
      scenario: ["v4", "senderWarning"],
      now: () => V4_NOW_MS,
    });
    const thread = await engine.getThread(V4_LOOKALIKE_THREAD);
    const newest = thread!.messages.at(-1)!;
    expect(newest.from.email).toBe(V4_LOOKALIKE_ADDRESS);
    expect(newest.senderWarning).toEqual({ kind: "lookalike", contact: "Marco Bellini" });
    expect(thread!.row.pinned).toBe(true);
  });

  it("without the scenario no message carries a warning", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"], now: () => V4_NOW_MS });
    const thread = await engine.getThread(V4_LOOKALIKE_THREAD);
    expect(thread!.messages.some((m) => "senderWarning" in m)).toBe(false);
    expect(thread!.messages.at(-1)!.from.email).toBe("marco@bellini.photo");
  });
});

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

/** Mail v4 on the fixture world, opened on Marco's invoice. */
async function mountMail(extra: MailFixtureScenario[]) {
  const scenario: MailFixtureScenario[] = ["v4", ...extra];
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  Object.defineProperty(window, "innerWidth", { configurable: true, get: () => 1440 });
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  render(
    <TooltipProvider>
      <HotkeyScope scope="email">
        <MailPage
          store={store}
          compose={createFakeCompose()}
          now={() => V4_NOW_MS}
          initialThreadId={V4_LOOKALIKE_THREAD}
          v4
        />
      </HotkeyScope>
    </TooltipProvider>,
  );
  for (let i = 0; i < 10; i++) await tick();
}

describe("the reader on the fixture (call 164)", () => {
  it("opening Marco's lookalike invoice shows the line above it", async () => {
    await mountMail(["senderWarning"]);
    expect(document.querySelector("[data-reader-v4]")).toBeTruthy();
    expect(line()?.textContent).toBe(
      "This may not be who it says it's from. The name matches your contact Marco Bellini, but the address is different.",
    );
  });

  it("the same invoice without the scenario shows no line", async () => {
    await mountMail([]);
    expect(document.querySelector("[data-reader-v4]")).toBeTruthy();
    expect(document.querySelector("article[data-message-id]")).toBeTruthy();
    expect(line()).toBeNull();
  });
});
