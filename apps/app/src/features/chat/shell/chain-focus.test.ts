// A chain opened from a link's message (`m`) opens at that reply; opened later
// from "N replies ›" it opens at its newest reply, though `m` is still in the
// link (chat fixes D, batch A's leftover).

import { describe, expect, it } from "@rstest/core";
import { act, renderHook } from "@testing-library/react";

import { useChainFocus } from "./chain-focus";

const ROOT = "00000000-0000-4000-8000-0000000000r1";
const OLD_REPLY = "00000000-0000-4000-8000-0000000000a1";

describe("which reply a chain opens at", () => {
  it("the reply a link named, then none once opened from N replies", () => {
    const { result } = renderHook(() => useChainFocus());
    // The link lands on a reply in a chain: the chain opens at it.
    act(() => result.current.note(ROOT, OLD_REPLY));
    expect(result.current.focusFor(ROOT)).toBe(OLD_REPLY);
    // Later, "N replies ›" opens the same chain for no reply: its newest.
    act(() => result.current.note(ROOT));
    expect(result.current.focusFor(ROOT)).toBeNull();
  });

  it("a focus belongs to its own chain only", () => {
    const { result } = renderHook(() => useChainFocus());
    act(() => result.current.note(ROOT, OLD_REPLY));
    expect(result.current.focusFor("00000000-0000-4000-8000-0000000000r2")).toBeNull();
  });
});
