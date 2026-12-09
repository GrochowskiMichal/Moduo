// Chat fixes D, CF-1 craft: the row being edited has its own tint, a quote's
// bar is the stronger quote-bar token, and spaces and indents stay as typed.
// (The pixels are measured in e2e/tests/chat-fixes-d.spec.ts.)

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render } from "@testing-library/react";

import type { ChatMessage } from "../model";
import { message } from "../store/testing";
import { MessageBody } from "./message-body";
import { MessageRow } from "./rows";

afterEach(cleanup);

const C = "00000000-0000-4000-8000-0000000000c1";
const ctx = { selfId: null, personOf: () => undefined };
const at = "2026-12-01T10:00:00Z";

function body(text: string) {
  const m = message("00000000-0000-4000-8000-000000000001", C, at, { body: text });
  return render(<MessageBody message={m} ctx={ctx} />).container;
}

describe("the message row's craft (CF-1)", () => {
  it("the row being edited carries its own tint, apart from hover", () => {
    const m: ChatMessage = message("00000000-0000-4000-8000-000000000002", C, at, { body: "hi" });
    const { container } = render(
      <MessageRow
        message={m}
        first
        person={undefined}
        ctx={ctx}
        handlers={{}}
        editor={<div>editing</div>}
      />,
    );
    const article = container.querySelector("[data-message-id]") as HTMLElement;
    expect(article.hasAttribute("data-editing")).toBe(true);
    expect(article.className).toContain("data-[editing]:bg-feed-editing");
    expect(article.className).toContain("data-[editing]:hover:bg-feed-editing");
  });

  it("a row not being edited has no editing mark", () => {
    const m = message("00000000-0000-4000-8000-000000000003", C, at, { body: "hi" });
    const { container } = render(
      <MessageRow message={m} first person={undefined} ctx={ctx} handlers={{}} />,
    );
    expect(container.querySelector("[data-editing]")).toBeNull();
  });

  it("a quote's bar is the quote-bar token, not a hairline", () => {
    const quote = body("> quoted words").querySelector("blockquote") as HTMLElement;
    expect(quote.className).toContain("border-feed-quote-bar");
    expect(quote.className).not.toContain("border-hairline");
  });

  it("repeated spaces and indents are kept", () => {
    const p = body("a    b\n    indented").querySelector("p") as HTMLElement;
    expect(p.className).toContain("whitespace-pre-wrap");
    expect(p.textContent).toBe("a    b    indented");
  });
});
