// Bare `www.` addresses (chat fixes D, CF-1): a link, its text as typed, read
// over https; the stored form never changes for it.

import { describe, expect, it } from "@rstest/core";

import { canonicalBlocks } from "./canonical";
import { parseInline, parseStored } from "./parse";
import { serializeBlocks } from "./serialize";
import { urlHref } from "./tokens";

describe("bare www. addresses", () => {
  it("become links, as typed, with trailing punctuation left out", () => {
    expect(parseInline("see www.moduo.app/docs.")).toEqual([
      { t: "text", v: "see ", m: 0 },
      { t: "url", v: "www.moduo.app/docs", m: 0 },
      { t: "text", v: ".", m: 0 },
    ]);
    expect(parseInline("(www.example.co.uk)")).toEqual([
      { t: "text", v: "(", m: 0 },
      { t: "url", v: "www.example.co.uk", m: 0 },
      { t: "text", v: ")", m: 0 },
    ]);
  });

  it("are read over https", () => {
    expect(urlHref("www.moduo.app")).toBe("https://www.moduo.app");
    expect(urlHref("http://x.com")).toBe("http://x.com");
  });

  it("stay words where they aren't an address", () => {
    for (const text of ["www.", "www.x", "awww.moduo.app", "me@www.moduo.app", "x/www.moduo.app"]) {
      expect(parseInline(text).some((l) => l.t === "url")).toBe(false);
    }
  });

  it("an address inside an https link stays one link", () => {
    expect(parseInline("https://www.moduo.app")).toEqual([
      { t: "url", v: "https://www.moduo.app", m: 0 },
    ]);
  });

  it("round-trips: the stored form is unchanged", () => {
    const stored = "Go to www.moduo.app, then **www.example.com**";
    expect(serializeBlocks(canonicalBlocks(parseStored(stored)))).toBe(stored);
  });
});
