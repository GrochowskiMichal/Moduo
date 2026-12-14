// "Forward to…" (call 10): nobody new in the target, it goes at once; people
// there who couldn't read the source, Move's audience warning comes first.

import { describe, expect, it, rs } from "@rstest/core";
import { act, renderHook } from "@testing-library/react";

import type { ChatChannel } from "../model";
import type { ChatStore } from "../store/store";
import { message } from "../store/testing";
import { useForward } from "./use-forward";

const C = "00000000-0000-4000-8000-0000000000c1";
const T = "00000000-0000-4000-8000-0000000000c2";
const M = "00000000-0000-4000-8000-0000000000a1";
const target = { id: T, kind: "channel", isPrivate: false } as ChatChannel;

function setup(newly: number) {
  const send = rs.fn();
  const store = {
    forwardAudience: rs.fn(async () => ({ ok: true as const, newly })),
    send,
  } as unknown as ChatStore;
  const hook = renderHook(() =>
    useForward({ store, conversationId: C, personOf: () => ({ name: "Maya Chen" }) as never }),
  );
  return { hook, send };
}

const m = message(M, C, "2026-12-08T10:30:00Z", { body: "the plan" });

describe("useForward", () => {
  it("nobody new there: it forwards at once, as a quote with the link back", async () => {
    const { hook, send } = setup(0);
    act(() => hook.result.current.ask?.(m));
    expect(hook.result.current.open).toBe(true);
    await act(async () => hook.result.current.pick(target, "design"));
    expect(send).toHaveBeenCalledTimes(1);
    const args = send.mock.calls[0]![0] as { channelId: string; body: string };
    expect(args.channelId).toBe(T);
    expect(args.body).toContain(`moduo://chat_message/${M}`);
    expect(args.body.startsWith("> ")).toBe(true);
    expect(hook.result.current.open).toBe(false);
  });

  it("closed while the audience was asked: nothing is sent", async () => {
    const { hook, send } = setup(0);
    act(() => hook.result.current.ask?.(m));
    await act(async () => {
      hook.result.current.pick(target, "design");
      hook.result.current.close();
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("people there couldn't read it: the warning first, then Forward sends", async () => {
    const { hook, send } = setup(2);
    act(() => hook.result.current.ask?.(m));
    await act(async () => hook.result.current.pick(target, "design"));
    expect(send).not.toHaveBeenCalled();
    expect(hook.result.current.step).toMatchObject({ step: "confirm", newly: 2 });
    act(() => hook.result.current.confirm());
    expect(send).toHaveBeenCalledTimes(1);
  });
});
