// L14: the failed-action toast names what couldn't happen (Done, Delete, Snooze, Spam),
// not "Couldn't move" for every one; several kinds together still read "move".
import { describe, expect, it } from "@rstest/core";

import type { MailOpRecord } from "@/lib/runtime.types.mail-engine";

import { opFailedText } from "./op-failed-toast";

const op = (kind: MailOpRecord["kind"], threadIds: string[]): MailOpRecord => ({
  opId: `${kind}-${threadIds.join()}`,
  kind,
  threadIds,
  state: "failed",
  attempts: 1,
  lastError: null,
  createdAtMs: 0,
});

describe("opFailedText (L14)", () => {
  it("says each verb", () => {
    expect(opFailedText([op("done", ["a", "b", "c"])], "Google")).toBe(
      "Couldn't mark 3 conversations done. Google didn't answer.",
    );
    expect(opFailedText([op("delete", ["a"])], "Google")).toBe(
      "Couldn't delete 1 conversation. Google didn't answer.",
    );
    expect(opFailedText([op("snooze", ["a", "b"])], "Google")).toBe(
      "Couldn't snooze 2 conversations. Google didn't answer.",
    );
    expect(opFailedText([op("spam", ["a"])], "Google")).toBe(
      "Couldn't mark 1 conversation as spam. Google didn't answer.",
    );
    expect(opFailedText([op("mark_read", ["a"])], "Google")).toBe(
      "Couldn't mark 1 conversation as read. Google didn't answer.",
    );
  });

  it("a move, or several kinds together, reads move", () => {
    expect(opFailedText([op("move", ["a"])], "Google")).toBe(
      "Couldn't move 1 conversation. Google didn't answer.",
    );
    expect(opFailedText([op("done", ["a"]), op("delete", ["b"])], "Google")).toBe(
      "Couldn't move 2 conversations. Google didn't answer.",
    );
  });
});
