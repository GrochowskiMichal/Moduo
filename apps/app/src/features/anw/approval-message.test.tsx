// ANW-9 (specs/anw-v1.md AC12, AC13, AC14 for the app): in the D.I. channel a
// proposal's message shows the item, the reason and before → after per field,
// with no buttons; the person decides by Reply, so "Reply approve or reject"
// is its only hint. The message shows the outcome once decided (approved,
// rejected, stale, cancelled, failed) in the same one line, so the chat's
// virtualised row keeps its height.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen, within } from "@testing-library/react";

import type { ChatMessage } from "../chat/model";
import { message } from "../chat/store/testing";
import { MessageRow } from "../chat/stream/rows";
import { parseProposalBody } from "./approval-message";

afterEach(cleanup);

const C = "00000000-0000-4000-8000-0000000000c1";
const DI = "00000000-0000-4000-8000-0000000000d1";
const PERSON = "00000000-0000-4000-8000-0000000000a1";
const TASK = "00000000-0000-4000-8000-0000000000e1";
const PROPOSAL = "00000000-0000-4000-8000-0000000000f1";
const ctx = { selfId: PERSON, personOf: () => undefined };

// The body exactly as anw_op_propose writes it (20261201050000).
const BODY = [
  `<@${PERSON}> **D.I. Mike proposes a change to "Launch plan".**`,
  "Why: The launch moved a week",
  "• status: todo → in_progress",
  "• title: Launch plan → Launch plan v2",
  "Reply approve or reject; anything else goes back to D.I. Mike.",
].join("\n");

function proposal(state: ChatMessage["anwState"], extra: Partial<ChatMessage> = {}): ChatMessage {
  return message("00000000-0000-4000-8000-000000000001", C, "2026-12-01T10:00:00Z", {
    authorKind: "api_key",
    authorLabel: "D.I. Mike",
    diId: DI,
    diAct: "propose",
    topicType: "task",
    topicId: TASK,
    mentionedUserIds: [PERSON],
    body: BODY,
    anwRefType: "proposal",
    anwRefId: PROPOSAL,
    anwState: state,
    ...extra,
  });
}

function row(m: ChatMessage) {
  return render(<MessageRow message={m} first person={undefined} ctx={ctx} handlers={{}} />);
}

const card = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-slot="approval-message"]');

describe("ApprovalMessage (ANW-9)", () => {
  it("before and after, outcome states, no buttons", () => {
    // Pending: the item, the reason, before → after per field, one hint.
    const { container, unmount } = row(proposal("pending"));
    const el = card(container);
    expect(el).not.toBeNull();
    const c = within(el!);
    expect(c.getByText(/D\.I\. Mike proposes a change to "Launch plan"/)).toBeTruthy();
    expect(c.getByText("The launch moved a week")).toBeTruthy();
    const changes = el!.querySelectorAll('[data-slot="approval-change"]');
    expect(changes.length).toBe(2);
    expect(within(changes[0] as HTMLElement).getByText("todo")).toBeTruthy();
    expect(within(changes[0] as HTMLElement).getByText("in_progress")).toBeTruthy();
    expect(within(changes[1] as HTMLElement).getByText("Launch plan")).toBeTruthy();
    expect(within(changes[1] as HTMLElement).getByText("Launch plan v2")).toBeTruthy();
    // The only hint; the body's own long hint and the raw mention don't show.
    expect(c.getByText("Reply approve or reject")).toBeTruthy();
    expect(el!.textContent).not.toMatch(/anything else goes back/);
    expect(el!.textContent).not.toContain(PERSON);
    expect(el!.textContent).not.toContain("**");
    // No buttons: the person decides by Reply.
    expect(c.queryAllByRole("button")).toHaveLength(0);
    const pendingOutcome = el!.querySelector('[data-slot="approval-outcome"]');
    expect(pendingOutcome?.getAttribute("data-state")).toBe("pending");
    unmount();

    // Decided: the same one line says the outcome, never the hint, never a button.
    const words: Record<string, RegExp> = {
      approved: /Approved/,
      rejected: /Rejected/,
      stale: /Stale.*changed/i,
      cancelled: /Cancelled/,
      failed: /Couldn.t apply/,
    };
    for (const [state, text] of Object.entries(words)) {
      const r = row(proposal(state as ChatMessage["anwState"]));
      const done = card(r.container)!;
      expect(done).not.toBeNull();
      const outcome = done.querySelector<HTMLElement>('[data-slot="approval-outcome"]');
      expect(outcome?.getAttribute("data-state")).toBe(state);
      expect(outcome?.textContent).toMatch(text);
      expect(done.textContent).not.toMatch(/Reply approve or reject/);
      // Before → after stays readable after the decision.
      expect(done.querySelectorAll('[data-slot="approval-change"]').length).toBe(2);
      expect(within(done).queryAllByRole("button")).toHaveLength(0);
      r.unmount();
    }

    // A plain message, and the server lines in its thread, are no card.
    const plain = row(
      message("00000000-0000-4000-8000-000000000002", C, "2026-12-01T10:01:00Z", {
        body: "approve",
      }),
    );
    expect(card(plain.container)).toBeNull();
  });

  it("reads the server's body: a new task has no before; a hidden item has no fields", () => {
    const created = parseProposalBody(
      [
        `<@${PERSON}> **D.I. Mike proposes a new task in "Launch".**`,
        "• title: Write the brief",
        "Reply approve or reject; anything else goes back to D.I. Mike.",
      ].join("\n"),
    );
    expect(created.headline).toBe('D.I. Mike proposes a new task in "Launch".');
    expect(created.reason).toBeNull();
    expect(created.changes).toEqual([{ field: "title", before: null, after: "Write the brief" }]);

    const hidden = parseProposalBody(
      [
        `<@${PERSON}> **D.I. Mike proposes a change to a task not everyone here can see; open it to read the details.**`,
        "Reply approve or reject; anything else goes back to D.I. Mike.",
      ].join("\n"),
    );
    expect(hidden.changes).toEqual([]);
    expect(hidden.headline).toMatch(/not everyone here can see/);

    const shortened = parseProposalBody(
      [
        `<@${PERSON}> **D.I. Mike proposes a change to "X".**`,
        "• description: — → Long…",
        "Some values are shortened here: open the proposal for the exact change.",
        "Reply approve or reject; anything else goes back to D.I. Mike.",
      ].join("\n"),
    );
    expect(shortened.shortened).toBe(true);
    expect(shortened.changes).toEqual([{ field: "description", before: "—", after: "Long…" }]);
  });
});
