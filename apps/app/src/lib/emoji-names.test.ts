import { describe, expect, it } from "@rstest/core";

import { buildEmojiNames, emojiName, loadEmojiNames } from "./emoji-names";

describe("emoji names", () => {
  it("names an emoji, its skin tones, and its form without a variation selector", () => {
    const names = buildEmojiNames([
      {
        emoji: "👍",
        label: "thumbs up",
        skins: [{ emoji: "👍🏽", label: "thumbs up: medium skin tone" }],
      },
      { emoji: "❤️", label: "red heart" },
    ]);
    expect(names.get("👍")).toBe("Thumbs up");
    expect(names.get("👍🏽")).toBe("Thumbs up: medium skin tone");
    expect(names.get("❤")).toBe("Red heart");
  });

  it("loads every emoji's name from the picker's data", async () => {
    expect(emojiName("🦷")).toBeUndefined();
    await loadEmojiNames();
    expect(emojiName("🦷")).toBe("Tooth");
    expect(emojiName("🎉")).toBe("Party popper");
    expect(emojiName("❤️")).toBe("Red heart");
    expect(emojiName(":parrot:")).toBeUndefined();
  });
});
