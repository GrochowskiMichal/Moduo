// Call 157: "Remind me if no reply" back in the v4 composer: its ⋯ (and ⌘⇧H) asks when
// with w's picker, a note in the Send row says it's set (×), and the send sets it on
// the conversation through the engine's follow-up. Replies only.

import { afterEach, beforeAll, describe, expect, it, rstest } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";

import { createComposeSession } from "../compose/session";
import { createFakeCompose } from "../testing/fake-compose";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailComposerV4 } from "./mail-composer-v4";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async (n = 10) => {
  for (let i = 0; i < n; i++) await tick();
};

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

async function mount(o: { fresh?: boolean; followUps?: boolean; before?: number | null } = {}) {
  const port = createFakeCompose({ now: () => V4_NOW_MS });
  const setFollowUp = rstest.fn(async (_id: string, _due: number | null) => undefined);
  const undo: { sent?: () => void; scheduled?: () => void } = {};
  const session = createComposeSession({
    port,
    settings: () => ({ undoSeconds: 10, doneOnSend: false }),
    markDone: async () => undefined,
    ...(o.followUps === false ? {} : { setFollowUp }),
    ...(o.before === undefined ? {} : { followUpOf: async () => o.before ?? null }),
    showSent: (_h, actions) => {
      undo.sent = actions.undo;
    },
    showScheduled: (_h, actions) => {
      undo.scheduled = actions.undo;
    },
  });
  await session.open({
    kind: o.fresh ? "new" : "reply",
    accountId: "acc-northwind",
    threadId: o.fresh ? null : "v4:t1",
    fromAddr: "maciej@northwind.studio",
    fromName: "Maciej",
    to: "Ana Ruiz <ana@fjordline.example>",
    cc: "",
    bcc: "",
    subject: o.fresh ? "Hello" : "Re: Spring campaign",
    bodyHtml: "<p>Hi Ana,</p>",
    inReplyTo: null,
    references: [],
    attachments: [],
    fromInbox: !o.fresh,
  });
  render(
    <TooltipProvider>
      <MailComposerV4
        session={session}
        mode={o.fresh ? "column" : "inline"}
        port={port}
        aliases={[]}
        accounts={[{ id: "acc-northwind", label: "Northwind Studio", hue: "blue" }]}
        snippets={[]}
        templates={[]}
        contacts={[]}
        groups={[]}
        sizeLimit={null}
        provider="google_workspace"
        offline={false}
        spellCheck
        now={() => V4_NOW_MS}
      />
    </TooltipProvider>,
  );
  await settle();
  return { session, setFollowUp, undo };
}

const composer = () => screen.getByRole("region", { name: /Reply|New email/ });

describe("Remind me if no reply in the composer (call 157)", () => {
  it("⋯ asks when with w's picker, the Send row says so, and the send sets it", async () => {
    const { session, setFollowUp } = await mount();
    fireEvent.keyDown(within(composer()).getByRole("button", { name: "More" }), { key: "Enter" });
    await settle();
    fireEvent.click(screen.getByRole("menuitem", { name: /Remind me if no reply/ }));
    await settle();
    const picker = screen.getByRole("dialog", { name: "Remind me if no reply" });
    fireEvent.click(within(picker).getByRole("button", { name: /Tomorrow/ }));
    await settle();
    const due = session.active?.followUp;
    expect(typeof due).toBe("number");
    const note = composer().querySelector("[data-composer-remind]");
    expect(note?.textContent).toMatch(/^Remind me \w+ if no reply$/);

    // × takes it off; ⌘⇧H asks again.
    fireEvent.click(within(composer()).getByRole("button", { name: "Don't remind me" }));
    await settle();
    expect(session.active?.followUp).toBeNull();
    expect(composer().querySelector("[data-composer-remind]")).toBeNull();
    fireEvent.keyDown(composer(), { key: "H", metaKey: true, shiftKey: true });
    await settle();
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Remind me if no reply" })).getByRole("button", {
        name: /Tomorrow/,
      }),
    );
    await settle();
    expect(session.active?.followUp).toBe(due);

    fireEvent.click(within(composer()).getByRole("button", { name: /^Send(?! &| later)/ }));
    await settle();
    expect(setFollowUp).toHaveBeenCalledWith("v4:t1", due);
  });

  it("Send later keeps a reminder due after it goes, and drops one due before", async () => {
    const DAY = 86_400_000;
    const { session, setFollowUp } = await mount();
    await act(async () => await session.update({ followUp: V4_NOW_MS + DAY }));
    expect((await act(async () => await session.schedule(V4_NOW_MS + 3 * DAY))).ok).toBe(true);
    expect(setFollowUp).not.toHaveBeenCalled();
    cleanup();
    const later = await mount();
    await act(async () => await later.session.update({ followUp: V4_NOW_MS + 5 * DAY }));
    await act(async () => await later.session.schedule(V4_NOW_MS + 3 * DAY));
    expect(later.setFollowUp).toHaveBeenCalledWith("v4:t1", V4_NOW_MS + 5 * DAY);
  });

  it("Send, then Undo and Discard: no reminder is left for an email that never went", async () => {
    const DAY = 86_400_000;
    const { session, setFollowUp, undo } = await mount({ before: null });
    await act(async () => await session.update({ followUp: V4_NOW_MS + 2 * DAY }));
    await act(async () => void (await session.send()));
    expect(setFollowUp).toHaveBeenLastCalledWith("v4:t1", V4_NOW_MS + 2 * DAY);
    await act(async () => undo.sent?.());
    await settle();
    expect(setFollowUp).toHaveBeenLastCalledWith("v4:t1", null);
    expect(session.active?.followUp).toBe(V4_NOW_MS + 2 * DAY);
    await act(async () => void (await session.discard()));
    await settle();
    expect(setFollowUp).toHaveBeenCalledTimes(2);
  });

  it("Send later, then Undo: the conversation's earlier reminder comes back", async () => {
    const DAY = 86_400_000;
    const earlier = V4_NOW_MS + 7 * DAY;
    const { session, setFollowUp, undo } = await mount({ before: earlier });
    await act(async () => await session.update({ followUp: V4_NOW_MS + 5 * DAY }));
    await act(async () => void (await session.schedule(V4_NOW_MS + 3 * DAY)));
    expect(setFollowUp).toHaveBeenLastCalledWith("v4:t1", V4_NOW_MS + 5 * DAY);
    await act(async () => undo.scheduled?.());
    await settle();
    expect(setFollowUp).toHaveBeenLastCalledWith("v4:t1", earlier);
    // × on the note after Undo, then Discard: nothing more is set.
    await act(async () => await session.update({ followUp: null }));
    await act(async () => void (await session.discard()));
    await settle();
    expect(setFollowUp).toHaveBeenCalledTimes(2);
  });

  it("isn't offered on a new email, nor where the engine keeps no follow-ups", async () => {
    await mount({ fresh: true });
    expect(within(composer()).queryByRole("button", { name: "More" })).toBeNull();
    cleanup();
    await mount({ followUps: false });
    expect(within(composer()).queryByRole("button", { name: "More" })).toBeNull();
  });
});
