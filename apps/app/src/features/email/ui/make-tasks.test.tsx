// `t` on several selected emails (P16): one task per email, skipping an email that
// already has a task linked, and the toast says so.

import { afterEach, describe, expect, it, rstest } from "@rstest/core";
import { act, cleanup, render, screen } from "@testing-library/react";
import { toast } from "sonner";

import { Toaster } from "@/components/ui/sonner";
import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import type { MailThreadLink } from "../commands/spine";
import { row } from "../testing/reader-kit";
import { makeTasks } from "./make-tasks";

afterEach(() => {
  act(() => void toast.dismiss());
  cleanup();
});

const taskLink = (id: string): MailThreadLink => ({
  linkId: `l-${id}`,
  entity: { type: "task", id },
  source: { type: "email_thread", id: "x" },
  target: { type: "task", id },
  relationKind: "references",
});

function spine(linked: Record<string, MailThreadLink[]>) {
  return {
    convert: rstest.fn(async (_row: MailThreadRow) => ({ undo: async () => {} }) as never),
    linksFor: rstest.fn(async (id: string) => linked[id] ?? []),
  };
}

const rowOf = async (id: string) => row({ threadId: id });

async function run(s: ReturnType<typeof spine>, ids: string[]) {
  render(<Toaster />);
  await act(async () => {
    await makeTasks(s, ids, rowOf);
  });
}

describe("makeTasks", () => {
  it("skips an email that already has a task and says so", async () => {
    const s = spine({ b: [taskLink("task-1")] });
    await run(s, ["a", "b", "c"]);
    expect(s.convert.mock.calls.map(([r]) => r.threadId)).toEqual(["a", "c"]);
    expect(await screen.findByText("2 tasks created. 1 already has a task")).toBeTruthy();
  });

  it("a note link isn't a task: that email gets one", async () => {
    const s = spine({
      b: [{ ...taskLink("n1"), entity: { type: "note", id: "n1" } }],
    });
    await run(s, ["a", "b"]);
    expect(s.convert).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("2 tasks created")).toBeTruthy();
  });

  it("makes none when every email already has a task", async () => {
    const s = spine({ a: [taskLink("t1")], b: [taskLink("t2")] });
    await run(s, ["a", "b"]);
    expect(s.convert).not.toHaveBeenCalled();
    expect(await screen.findByText("2 already have a task")).toBeTruthy();
  });

  it("a links read that fails counts as no links", async () => {
    const s = spine({});
    s.linksFor.mockImplementation(async () => {
      throw new Error("offline");
    });
    await run(s, ["a", "b"]);
    expect(s.convert).toHaveBeenCalledTimes(2);
  });
});
