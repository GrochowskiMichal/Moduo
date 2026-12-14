// Mail v4 audit W16: offline, a send waits in the Outbox, so the toast says so with
// Undo instead of counting down to a send that won't happen.

import { afterEach, describe, expect, it, rstest } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";

import { Toaster } from "@/components/ui/sonner";

import { useUndoSendToast } from "./undo-send-toast";

afterEach(() => {
  act(() => void toast.dismiss());
  cleanup();
});

const NOW = 1_000_000;

function Harness(p: {
  offline: boolean;
  onReady: (api: ReturnType<typeof useUndoSendToast>) => void;
}) {
  const api = useUndoSendToast({
    now: () => NOW,
    nameFor: () => null,
    v4: true,
    offline: () => p.offline,
  });
  p.onReady(api);
  return <Toaster />;
}

async function send(offline: boolean) {
  let api: ReturnType<typeof useUndoSendToast> | null = null;
  render(<Harness offline={offline} onReady={(a) => (api = a)} />);
  const undo = rstest.fn();
  await act(async () => {
    api!.sent.current?.(
      { outboxId: "o1", draftId: "d1", sendAtMs: NOW + 5_000 },
      { undo, edit: undo },
      {
        kind: "reply",
        to: "Ana Ruiz <ana@x.test>",
        threadId: "t1",
        markedDone: false,
        followUpMs: null,
        accountId: "acc",
      },
    );
  });
  await act(async () => await new Promise((r) => setTimeout(r, 0)));
  return { undo, api: api! };
}

describe("the undo-send toast offline (W16)", () => {
  it("says it's in the Outbox until you're back online, with Undo", async () => {
    const { undo } = await send(true);
    expect(screen.getByText("In Outbox. Sends when you're back online.")).toBeTruthy();
    expect(screen.queryByText(/^Sending to Ana Ruiz in/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Undo/ }));
    expect(undo).toHaveBeenCalled();
  });

  it("online it counts down as before", async () => {
    await send(false);
    expect(screen.getByText(/^Sending to Ana Ruiz in 5 s/)).toBeTruthy();
  });
});
