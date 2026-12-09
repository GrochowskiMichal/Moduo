// "Add reaction" at a reactions row's end (chat fixes D, batch A's leftover):
// its picker's open state is the stream's, so the row stays drawn and
// selected while it's open, and a row that leaves the stream closes it.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";

import type { ChatMessage } from "../model";
import { message } from "../store/testing";
import type { StreamRow } from "./estimate";
import { useStreamOverlays } from "./overlays";
import { MessageRow } from "./rows";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
afterEach(cleanup);

const C = "00000000-0000-4000-8000-0000000000c1";
const ctx = { selfId: null, personOf: () => undefined };
const reacted: ChatMessage = message(
  "00000000-0000-4000-8000-000000000001",
  C,
  "2026-12-01T10:00:00Z",
  {
    body: "ship it",
    reactions: { "👍": ["00000000-0000-4000-8000-0000000000aa"] },
  },
);
const rowOf = (m: ChatMessage): StreamRow =>
  ({ type: "message", key: m.id, message: m, first: true }) as StreamRow;

describe("the Add reaction picker is the stream's", () => {
  it("opening it asks the stream, and the stream's state opens it", () => {
    const onReactionPickerOpenChange = rs.fn();
    const handlers = {
      onReact: rs.fn(),
      reactionPickerOpen: () => false,
      onReactionPickerOpenChange,
    };
    const { rerender } = render(
      <MessageRow message={reacted} first person={undefined} ctx={ctx} handlers={handlers} />,
      { wrapper: TooltipProvider },
    );
    fireEvent.click(screen.getByRole("button", { name: "Add reaction" }));
    expect(onReactionPickerOpenChange).toHaveBeenCalledWith(reacted, true);
    rerender(
      <MessageRow
        message={reacted}
        first
        person={undefined}
        ctx={ctx}
        handlers={{ ...handlers, reactionPickerOpen: () => true }}
      />,
    );
    expect(screen.getByRole("button", { name: "Add reaction" }).dataset.state).toBe("open");
  });

  it("an open picker keeps its row as the overlay row; a row that leaves closes it", () => {
    let rows: StreamRow[] = [rowOf(reacted)];
    const { result, rerender } = renderHook(() => useStreamOverlays(rows));
    act(() => result.current.setChip(reacted.id));
    expect(result.current.overlayKey).toBe(reacted.id);
    rows = [];
    rerender();
    expect(result.current.chip).toBeNull();
    expect(result.current.overlayKey).toBeNull();
  });
});
