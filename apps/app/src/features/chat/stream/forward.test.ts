// Call 10: Copy text copies the words as drawn; Forward's body is one quote
// (author, time, words) ending in a link back to the message.

import { afterEach, describe, expect, it } from "@rstest/core";

import { mentionsOf, parseStored } from "../markup-v2";
import { message } from "../store/testing";
import { forwardBody, visibleText } from "./forward";

const C = "00000000-0000-4000-8000-0000000000c1";
const M = "00000000-0000-4000-8000-0000000000a1";
const TASK = "00000000-0000-4000-8000-0000000000b2";

afterEach(() => {
  document.body.replaceChildren();
});

describe("forwardBody", () => {
  const body = forwardBody({
    messageId: M,
    author: "Maya Chen",
    at: "2026-12-08T10:30:00Z",
    text: `Two logo options *by* Thursday\nsee moduo://task/${TASK}`,
  });

  it("is one quote: the author in bold, the time, the words, then 'from' the message", () => {
    const blocks = parseStored(body);
    expect(blocks).toHaveLength(1);
    const quote = blocks[0]!;
    expect(quote.t).toBe("quote");
    if (quote.t !== "quote") return;
    expect(quote.c[0]).toMatchObject({ t: "text", v: "Maya Chen", m: 1 });
    expect(quote.c.at(-1)).toEqual({ t: "ref", type: "chat_message", id: M });
    expect(body).not.toContain("·");
  });

  it("the words stay words: no formatting, and no reference but the link back", () => {
    const refs = mentionsOf(parseStored(body)).refs;
    expect(refs).toEqual([{ type: "chat_message", id: M }]);
    const quote = parseStored(body)[0]!;
    if (quote.t !== "quote") return;
    const words = quote.c.filter((l) => l.t === "text").map((l) => (l.t === "text" ? l.v : ""));
    expect(words.join("|")).toContain("Two logo options *by* Thursday");
  });
});

describe("forwardBody and everyone mentions", () => {
  it("a quoted @channel doesn't ping the target conversation", () => {
    const body = forwardBody({
      messageId: M,
      author: "Maya Chen",
      at: "2026-12-08T10:30:00Z",
      text: "@channel the deploy is at 4",
    });
    expect(mentionsOf(parseStored(body)).channel).toBe(false);
    expect(body).toContain("channel the deploy is at 4");
  });
});

describe("visibleText", () => {
  it("reads the drawn body, not the stored form", () => {
    const m = message(M, C, "2026-12-08T10:30:00Z", { body: `hi moduo://person/${TASK}` });
    const row = document.createElement("div");
    row.dataset.messageId = M;
    const drawn = document.createElement("div");
    drawn.dataset.slot = "message-body";
    drawn.textContent = "hi @Sofia Reyes";
    row.append(drawn);
    document.body.append(row);
    expect(visibleText(m)).toBe("hi @Sofia Reyes");
  });

  it("falls back to the plain text when the message isn't drawn", () => {
    const m = message(M, C, "2026-12-08T10:30:00Z", { body: "**bold** words" });
    expect(visibleText(m)).toBe("bold words");
  });
});
