// Chat-final call 34: a note or task whose text picks a conversation with @
// writes a plain reference (references / mention), and the conversation's
// Details lists it under "Mentioned in", only for items the reader can open.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";

import type { EntityLink } from "@/lib/entity-links";

import { ReferenceStoreProvider } from "../spine/references/context";
import type { ResolveContext } from "../spine/references/resolvers";
import type { ReferencePreviewApi, TaskPreviewRow } from "../spine/references/rows";
import { ReferenceStore } from "../spine/references/store";
import { ConversationMentionedIn, conversationMentions } from "./conversation-mentioned-in";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
afterEach(cleanup);

const CH = "c0000000-0000-4000-8000-000000000001";
const SEEN = "11111111-1111-4111-8111-111111111111";
const HIDDEN = "22222222-2222-4222-8222-222222222222";

function link(over: Partial<EntityLink>): EntityLink {
  return {
    id: `l-${over.sourceId ?? "x"}`,
    workspaceId: "w1",
    sourceType: "task",
    sourceId: SEEN,
    targetType: "chat_channel",
    targetId: CH,
    relationKind: "references",
    origin: "mention",
    createdBy: "u1",
    createdAt: "2026-12-08T10:00:00Z",
    deletedAt: null,
    ...over,
  } as EntityLink;
}

describe("which links are a conversation's mentions", () => {
  it("a note's or task's @conversation reference, once each; never Chat's own lines", () => {
    const out = conversationMentions(
      [
        link({}),
        link({ id: "dup" }),
        link({ sourceType: "note", sourceId: "n1" }),
        // Chat's own "Mentioned in" the other way, and a conversation's linked item.
        link({ sourceType: "chat_channel", sourceId: CH, targetType: "task", targetId: "t9" }),
        link({ relationKind: "mentions", origin: "ref", sourceId: "t2" }),
        link({ relationKind: "conversation-of", sourceId: "t3" }),
        // A link made by hand, another conversation, or a type that has no text.
        link({ origin: "manual", sourceId: "t4" }),
        link({ targetId: "other", sourceId: "t5" }),
        link({ sourceType: "contact", sourceId: "k1" }),
      ],
      CH,
    );
    expect(out).toEqual([
      { type: "task", id: SEEN },
      { type: "note", id: "n1" },
    ]);
  });
});

function store(rows: Record<string, TaskPreviewRow>) {
  const none = rs.fn(async () => []);
  const previews = {
    tasks: rs.fn(async ({ ids }: { ids: string[] }) =>
      ids.filter((id) => rows[id]).map((id) => rows[id]),
    ),
    projects: none,
    notes: none,
    events: none,
    contacts: none,
    emails: none,
    tags: none,
    searchProjects: none,
    searchTags: none,
    resolveHandle: rs.fn(async () => null),
  } as unknown as ReferencePreviewApi;
  const context: ResolveContext = {
    workspaceId: "w1",
    previews,
    taskKey: "MOD",
    personOf: () => null,
    now: () => new Date(2026, 11, 8, 10),
  };
  return new ReferenceStore({ context: () => context, schedule: (fn) => queueMicrotask(fn) });
}

describe("Details' Mentioned in", () => {
  it("lists the items the reader can open, and leaves out one they can't", async () => {
    const listLinks = rs.fn(async () => [link({}), link({ sourceId: HIDDEN })]);
    const runtime = { spine: { listLinks } } as never;
    const s = store({
      [SEEN]: {
        id: SEEN,
        title: "Ship the deck",
        status: "todo",
        dueDate: null,
        bucketId: null,
        assigneeId: null,
        number: 7,
        deletedAt: null,
      } as TaskPreviewRow,
    });
    const { container } = render(
      createElement(
        ReferenceStoreProvider,
        { store: s },
        createElement(ConversationMentionedIn, { runtime, workspaceId: "w1", channelId: CH }),
      ),
    );
    await screen.findByText("Ship the deck");
    expect(listLinks).toHaveBeenCalledWith({
      workspaceId: "w1",
      entityType: "chat_channel",
      entityId: CH,
    });
    const section = screen.getByRole("region", { name: "Mentioned in" });
    expect(section.querySelectorAll("li")).toHaveLength(1);
    expect(container.textContent).not.toContain("Private item");
  });

  it("shows nothing when nothing mentions the conversation", async () => {
    const listLinks = rs.fn(async () => [link({ sourceId: HIDDEN })]);
    const { container } = render(
      createElement(
        ReferenceStoreProvider,
        { store: store({}) },
        createElement(ConversationMentionedIn, {
          runtime: { spine: { listLinks } } as never,
          workspaceId: "w1",
          channelId: CH,
        }),
      ),
    );
    await waitFor(() => expect(listLinks).toHaveBeenCalled());
    expect(container.querySelector('[data-slot="details-mentioned-in"]')).toBeNull();
  });
});
