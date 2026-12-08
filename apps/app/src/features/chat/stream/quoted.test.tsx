// Reply quotes for older originals (chat fixes D, U17): while the message a
// reply answers isn't loaded, the stream draws a stub of the quote's height;
// every missing original is asked for in one batch, and the quote fills in.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";

const fake = rs.hoisted(() => {
  const calls: string[][] = [];
  const held = new Map<string, unknown>();
  const chat = {
    messages: (ids: readonly string[]) => {
      calls.push([...ids]);
      return Promise.resolve({
        data: ids.flatMap((id) => (held.has(id) ? [held.get(id)] : [])),
        error: null,
      });
    },
  };
  return { calls, held, chat };
});

rs.mock("@/lib/runtime", () => ({ getRuntime: () => ({ chat: fake.chat }) }));

import { createIdentityGate, sessionResources } from "@/lib/resource-cache";

import type { ChatMessage, ChatRuntime } from "../model";
import { message } from "../store/testing";
import { ReplyQuote } from "./quote-line";
import { fetchQuoted, useQuoted } from "./quoted";

const C = "00000000-0000-4000-8000-0000000000c1";
const at = "2026-12-01T10:00:00Z";
const OLD_A = "00000000-0000-4000-8000-0000000000a1";
const OLD_B = "00000000-0000-4000-8000-0000000000b1";
const GONE = "00000000-0000-4000-8000-0000000000d1";

afterEach(() => {
  cleanup();
  fake.calls.length = 0;
  fake.held.clear();
  sessionResources.clear();
});

const reply = (id: string, replyToId: string): ChatMessage =>
  message(id, C, at, { body: `re ${replyToId}`, replyToId });

describe("reply quotes for older originals (U17)", () => {
  it("a reply whose original isn't here draws a stub of the quote's height", () => {
    render(<ReplyQuote message={{ replyToId: OLD_A }} quoted={undefined} name={undefined} stub />);
    const stub = screen.getByText("Replying to an earlier message").closest("p") as HTMLElement;
    expect(stub.dataset.slot).toBe("reply-quote-stub");
    expect(stub.className).toContain("h-5");
  });

  it("no stub outside the stream (the chain panel quotes only replies to replies)", () => {
    const { container } = render(
      <ReplyQuote message={{ replyToId: OLD_A }} quoted={undefined} name={undefined} />,
    );
    expect(container.textContent).toBe("");
  });

  it("asks for every missing original in one batch, then the quote fills in", async () => {
    fake.held.set(OLD_A, message(OLD_A, C, at, { body: "the plan" }));
    fake.held.set(OLD_B, message(OLD_B, C, at, { body: "the budget" }));
    const rows = [
      reply("00000000-0000-4000-8000-000000000001", OLD_A),
      reply("00000000-0000-4000-8000-000000000002", OLD_B),
      reply("00000000-0000-4000-8000-000000000003", OLD_A),
    ];
    const { result } = renderHook(() => useQuoted(rows, () => undefined));
    expect(result.current(OLD_A)).toBeUndefined();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(fake.calls).toEqual([[OLD_A, OLD_B].sort()]);
    expect(result.current(OLD_A)?.body).toBe("the plan");
    expect(result.current(OLD_B)?.body).toBe("the budget");
  });

  it("an original that can't be read stays a stub and isn't asked for again", async () => {
    const chat = fake.chat as unknown as ChatRuntime;
    await fetchQuoted(chat, [GONE]);
    await fetchQuoted(chat, [GONE]);
    expect(fake.calls).toEqual([[GONE]]);
  });

  it("fetched originals go when the person changes; a batch on its way then doesn't land", async () => {
    const chat = fake.chat as unknown as ChatRuntime;
    const gate = createIdentityGate(sessionResources);
    gate("SIGNED_IN", "user-1");
    fake.held.set(OLD_A, message(OLD_A, C, at, { body: "one person's words" }));
    const rows = [reply("00000000-0000-4000-8000-000000000005", OLD_A)];
    const { result } = renderHook(() => useQuoted(rows, () => undefined));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(result.current(OLD_A)?.body).toBe("one person's words");
    // Another person signs in: what was fetched is gone.
    act(() => gate("SIGNED_IN", "user-2"));
    expect(result.current(OLD_A)).toBeUndefined();

    // A batch that started before a change of person is dropped when it answers.
    let answer!: (v: { data: ChatMessage[]; error: null }) => void;
    const slow = {
      messages: () =>
        new Promise<{ data: ChatMessage[]; error: null }>((resolve) => {
          answer = resolve;
        }),
    } as unknown as ChatRuntime;
    const landing = fetchQuoted(slow, [OLD_B]);
    gate("SIGNED_OUT", null);
    answer({ data: [message(OLD_B, C, at, { body: "the last person's" })], error: null });
    await landing;
    expect(result.current(OLD_B)).toBeUndefined();
  });

  it("a held row needs no request", () => {
    const held = message(OLD_A, C, at, { body: "here" });
    const rows = [reply("00000000-0000-4000-8000-000000000004", OLD_A)];
    const { result } = renderHook(() => useQuoted(rows, (id) => (id === OLD_A ? held : undefined)));
    expect(result.current(OLD_A)).toBe(held);
    expect(fake.calls).toEqual([]);
  });
});
