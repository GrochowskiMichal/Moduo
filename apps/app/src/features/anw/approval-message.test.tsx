// ANW-9 (specs/anw-v1.md AC12, AC13, AC14 for the app): in the D.I. channel a
// proposal's message shows the item, the reason and before → after per field,
// with no buttons; the person decides by Reply, so "Reply approve or reject"
// is its only hint. The message shows the outcome once decided (approved,
// rejected, stale, cancelled, failed) in the same one line, so the chat's
// virtualised row keeps its height.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";

import { ENTITY_OPEN_EVENT } from "../../lib/entity-open";
import type { ChatMessage } from "../chat/model";
import { message } from "../chat/store/testing";
import { MessageRow } from "../chat/stream/rows";
import { ReferenceStoreProvider } from "../spine/references/context";
import type { ReferenceStore } from "../spine/references/store";
import type { ReferenceState } from "../spine/references/types";
import { parseProposalBody } from "./approval-message";

afterEach(cleanup);

const C = "00000000-0000-4000-8000-0000000000c1";
const DI = "00000000-0000-4000-8000-0000000000d1";
const PERSON = "00000000-0000-4000-8000-0000000000a1";
const TASK = "00000000-0000-4000-8000-0000000000e1";
const PROPOSAL = "00000000-0000-4000-8000-0000000000f1";
const OLD_PROJECT = "00000000-0000-4000-8000-0000000000b1";
const NEW_PROJECT = "00000000-0000-4000-8000-0000000000b2";
const ctx = {
  selfId: PERSON,
  personOf: (id: string) =>
    id === PERSON ? { id: PERSON, name: "Mike", avatarUrl: null } : undefined,
} as unknown as Parameters<typeof MessageRow>[0]["ctx"];

const PRIVATE: ReferenceState = { status: "private" };

/** The app's reference store as a card reads it: what each item shows this reader. */
function refs(states: Record<string, ReferenceState>): ReferenceStore {
  return {
    subscribe: () => () => {},
    getSnapshot: () => 0,
    // One object per answer, as the real store hands back.
    read: (ref: { id: string }) => states[ref.id] ?? PRIVATE,
    want: () => () => {},
  } as unknown as ReferenceStore;
}

const READY_TASK: ReferenceState = {
  status: "ready",
  facts: { kind: "task", title: "Launch plan", lead: null, fact: null, card: null },
} as unknown as ReferenceState;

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

function row(m: ChatMessage, store: ReferenceStore = refs({ [TASK]: READY_TASK })) {
  const wrap = (children: ReactNode) => (
    <ReferenceStoreProvider store={store}>{children}</ReferenceStoreProvider>
  );
  return render(wrap(<MessageRow message={m} first person={undefined} ctx={ctx} handlers={{}} />));
}

const card = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-slot="approval-message"]');

describe("ApprovalMessage (ANW-9)", () => {
  it("before and after, outcome states, no buttons", async () => {
    // Pending: the item, the reason, before → after per field, one hint. The
    // card's code loads on first use (`./lazy.tsx`), so the first row waits for it.
    const { container, unmount } = row(proposal("pending"));
    const el = await waitFor(() => {
      const found = card(container);
      expect(found).not.toBeNull();
      return found;
    });
    const c = within(el!);
    expect(c.getByText(/D\.I\. Mike proposes a change to "Launch plan"/)).toBeTruthy();
    expect(c.getByText("The launch moved a week")).toBeTruthy();
    const changes = el!.querySelectorAll('[data-slot="approval-change"]');
    expect(changes.length).toBe(2);
    expect(within(changes[0] as HTMLElement).getByText("todo")).toBeTruthy();
    expect(within(changes[0] as HTMLElement).getByText("in_progress")).toBeTruthy();
    expect(within(changes[1] as HTMLElement).getByText("Launch plan")).toBeTruthy();
    expect(within(changes[1] as HTMLElement).getByText("Launch plan v2")).toBeTruthy();
    // The only hint; the body's own long hint doesn't show. The mention stays
    // visible, by name (never the raw id).
    expect(c.getByText("Reply approve or reject")).toBeTruthy();
    expect(el!.textContent).not.toMatch(/anything else goes back/);
    expect(c.getByText("@Mike")).toBeTruthy();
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

  it("an item hidden from some members: a link opens it for those who can see it, none for the others", () => {
    const HIDDEN = [
      `<@${PERSON}> **D.I. Mike proposes a change to a task not everyone here can see; open it to read the details.**`,
      "Reply approve or reject; anything else goes back to D.I. Mike.",
    ].join("\n");
    const opened: unknown[] = [];
    const listen = (e: Event) => opened.push((e as CustomEvent).detail);
    window.addEventListener(ENTITY_OPEN_EVENT, listen);
    try {
      // Can see the task: a link (not a button) that opens it.
      const seen = row(proposal("pending", { body: HIDDEN }));
      const el = card(seen.container)!;
      const link = within(el).getByRole("link", { name: /Open the task/ });
      expect(within(el).queryAllByRole("button")).toHaveLength(0);
      // The link sits in the one outcome line: the row's height doesn't move with it.
      expect(el.querySelector('[data-slot="approval-outcome"]')?.contains(link)).toBe(true);
      fireEvent.click(link);
      expect(opened).toEqual([expect.objectContaining({ type: "task", id: TASK })]);
      seen.unmount();

      // Can't see it: no link, nothing that names it.
      const blind = row(proposal("pending", { body: HIDDEN }), refs({}));
      const b = card(blind.container)!;
      expect(within(b).queryAllByRole("link")).toHaveLength(0);
      expect(b.textContent).not.toContain("Launch plan");
      blind.unmount();
    } finally {
      window.removeEventListener(ENTITY_OPEN_EVENT, listen);
    }
  });

  it("a deleted item reads deleted, not changed; a project shows by name", () => {
    const gone = row(proposal("stale"), refs({ [TASK]: { status: "deleted", kind: "task" } }));
    const outcome = card(gone.container)!.querySelector('[data-slot="approval-outcome"]')!;
    expect(outcome.textContent).toMatch(/Stale.*deleted/);
    expect(outcome.textContent).not.toMatch(/changed/);
    expect(within(card(gone.container)!).queryAllByRole("link")).toHaveLength(0);
    gone.unmount();

    const moved = row(
      proposal("pending", {
        body: [
          `<@${PERSON}> **D.I. Mike proposes a change to "Launch plan".**`,
          `• bucket_id: ${OLD_PROJECT} → ${NEW_PROJECT}`,
          "Reply approve or reject; anything else goes back to D.I. Mike.",
        ].join("\n"),
      }),
      refs({
        [TASK]: READY_TASK,
        [OLD_PROJECT]: {
          status: "ready",
          facts: { kind: "project", title: "Launch", lead: null, fact: null, card: null },
        } as unknown as ReferenceState,
      }),
    );
    const change = card(moved.container)!.querySelector<HTMLElement>(
      '[data-slot="approval-change"]',
    )!;
    expect(within(change).getByText("Project")).toBeTruthy();
    expect(within(change).getByText("Launch")).toBeTruthy();
    // A project this reader can't see is named only as a project.
    expect(within(change).getByText("a project")).toBeTruthy();
    expect(change.textContent).not.toContain(OLD_PROJECT);
    expect(change.textContent).not.toContain(NEW_PROJECT);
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
    expect(created.mention).toBe(PERSON);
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
