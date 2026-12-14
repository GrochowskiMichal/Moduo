import { describe, expect, it } from "@rstest/core";

import { message } from "../store/testing";
import { wordsOf, wordsOfMany } from "./task-words";

const C = "00000000-0000-4000-8000-0000000000c1";
const at = "2026-12-01T10:00:00Z";

describe("a task's words from messages", () => {
  it("joins several messages with commas, never a middle dot", () => {
    const ms = [
      message("00000000-0000-4000-8000-000000000001", C, at, { body: "Ship the deck" }),
      message("00000000-0000-4000-8000-000000000002", C, at, { body: "" }),
      message("00000000-0000-4000-8000-000000000003", C, at, { body: "then  email\nthe client" }),
    ];
    const words = wordsOfMany(ms);
    expect(words).toBe("Ship the deck, then email the client");
    expect(words).not.toContain("·");
  });

  it("puts one message's words on one line", () => {
    expect(
      wordsOf(message("00000000-0000-4000-8000-000000000004", C, at, { body: "a\n\nb" })),
    ).toBe("a b");
  });
});
