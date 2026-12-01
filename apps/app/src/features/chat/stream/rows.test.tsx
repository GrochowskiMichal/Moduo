// ANW-7 · AC10: a D.I.'s typed message in the D.I. channel shows its type as
// a small tag before its words; a plain message has none.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

import type { ChatMessage } from "../model";
import { message } from "../store/testing";
import { MessageRow } from "./rows";

afterEach(cleanup);

const C = "00000000-0000-4000-8000-0000000000c1";
const DI = "00000000-0000-4000-8000-0000000000d1";
const ctx = { selfId: null, personOf: () => undefined };

function row(m: ChatMessage, first = true) {
  return render(
    <MessageRow message={m} first={first} person={undefined} ctx={ctx} handlers={{}} />,
  );
}

function diPost(id: string, extra: Partial<ChatMessage>): ChatMessage {
  return message(id, C, "2026-12-01T10:00:00Z", {
    authorKind: "api_key",
    authorLabel: "D.I. Mike",
    diId: DI,
    body: "Can we move the launch?",
    topicType: "task",
    topicId: "00000000-0000-4000-8000-0000000000e1",
    ...extra,
  });
}

const tagOf = (container: HTMLElement) => container.querySelector('[data-slot="message-act"]');

describe("MessageRow · D.I. message types (ANW-7)", () => {
  it("typed messages show their tag", () => {
    const { container } = row(diPost("00000000-0000-4000-8000-000000000001", { diAct: "ask" }));
    const tag = tagOf(container);
    expect(tag?.textContent).toBe("Ask");
    // The tag comes before the message's words.
    const body = screen.getByText("Can we move the launch?");
    expect(tag!.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a typed message under the same author's previous one keeps its tag", () => {
    const { container } = row(
      diPost("00000000-0000-4000-8000-000000000002", { diAct: "handoff" }),
      false,
    );
    expect(tagOf(container)?.textContent).toBe("Handoff");
  });

  it("a plain message has no tag", () => {
    const plain = message("00000000-0000-4000-8000-000000000003", C, "2026-12-01T10:00:00Z", {
      body: "hi",
    });
    expect(tagOf(row(plain).container)).toBeNull();
  });
});
