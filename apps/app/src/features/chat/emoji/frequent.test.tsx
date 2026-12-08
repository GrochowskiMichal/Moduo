// The emoji picker's "Frequently used" row (chat fixes D, CF-3): built from
// your own reactions and sends, per person, on this device.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { FrequentRow } from "../composer/emoji-picker";
import { emojiInBody, frequentEmoji, noteEmojiUse, noteSentEmoji } from "./frequent";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const ME = "00000000-0000-4000-8000-0000000000aa";
const YOU = "00000000-0000-4000-8000-0000000000bb";

describe("frequently used emoji (CF-3)", () => {
  it("counts your reactions and sends, most used first, ties to the latest", () => {
    noteEmojiUse(ME, ["👍"], 1);
    noteEmojiUse(ME, ["🎉"], 2);
    noteEmojiUse(ME, ["👍"], 3);
    noteSentEmoji(ME, "ship it 🚀 and :party-parrot: at 10:30:45 ©");
    expect(frequentEmoji(ME)).toEqual(["👍", "🚀", ":party-parrot:", "🎉"]);
  });

  it("keeps each person's own, and none for nobody", () => {
    noteEmojiUse(ME, ["👍"]);
    noteEmojiUse(YOU, ["🙏"]);
    expect(frequentEmoji(ME)).toEqual(["👍"]);
    expect(frequentEmoji(YOU)).toEqual(["🙏"]);
    noteEmojiUse(null, ["😀"]);
    expect(frequentEmoji(null)).toEqual([]);
  });

  it("finds the emoji in a message, joined sequences whole", () => {
    expect(emojiInBody("hi 👍🏽 👨‍👩‍👧 ❤️ 🇵🇱 ™ :ok_hand: 12:30:00")).toEqual([
      "👍🏽",
      "👨‍👩‍👧",
      "❤️",
      "🇵🇱",
      ":ok_hand:",
    ]);
  });

  it("leaves code and addresses out, and counts one emoji under one key", () => {
    expect(emojiInBody("use std::vector::push_back and `:wave:` at https://x.com/:id:/a")).toEqual(
      [],
    );
    expect(emojiInBody("```\n:tada:\n```")).toEqual([]);
    noteEmojiUse(ME, ["❤"], 1);
    noteEmojiUse(ME, ["❤️"], 2);
    expect(frequentEmoji(ME)).toHaveLength(1);
  });

  it("the picker shows them in one row on top, and picking one picks it", () => {
    noteEmojiUse(ME, ["🎉"], 1);
    noteEmojiUse(ME, ["👍"], 2);
    const onPick = rs.fn();
    render(<FrequentRow userId={ME} onPick={onPick} />);
    const row = screen.getByRole("region", { name: "Frequently used" });
    const buttons = Array.from(row.querySelectorAll("button")).map((b) =>
      b.getAttribute("aria-label"),
    );
    expect(buttons).toEqual(["👍", "🎉"]);
    fireEvent.click(screen.getByRole("button", { name: "🎉" }));
    expect(onPick).toHaveBeenCalledWith("🎉");
  });

  it("no row before you've used any", () => {
    const { container } = render(<FrequentRow userId={ME} onPick={() => {}} />);
    expect(container.textContent).toBe("");
  });
});
