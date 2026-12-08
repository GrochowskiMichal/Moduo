import { describe, expect, it } from "@rstest/core";

import { streamText, stripControls } from "./stream-text";

const CSI = String.fromCharCode(0x9b);
const BEL = String.fromCharCode(0x07);
const ESC = String.fromCharCode(0x1b);
const DEL = String.fromCharCode(0x7f);
const BS = String.fromCharCode(0x08);
/** The panel's own colour codes (ESC [ … m), the only escapes it writes. */
const OWN_SGR = new RegExp(`${ESC}\\[[0-9;]*m`, "g");

/** Control characters left once the panel's own colour codes are taken out. */
function strayControls(text: string): number[] {
  return [...text.replaceAll(OWN_SGR, "")]
    .map((ch) => ch.charCodeAt(0))
    .filter(
      (c) => (c < 0x20 && c !== 0x0a && c !== 0x0d && c !== 0x09) || (c >= 0x7f && c <= 0x9f),
    );
}

describe("Watch's stream text (ANW-17)", () => {
  it("strips C0, DEL and C1 controls from every stream value written to the terminal", () => {
    const line = JSON.stringify({
      type: "assistant",
      message: {
        content: [
          { type: "text", text: `hi${CSI}2J${BEL}${ESC}]0;x${BEL} there${BS}${DEL}` },
          { type: "tool_use", name: `evil${CSI}31m${BEL}tool`, input: { q: `a${CSI}2J${BEL}b` } },
          { type: "tool_use", name: `mcp__moduo__tasks_get`, input: { ref: `X${CSI}` } },
        ],
      },
    });
    const out = streamText(line) ?? "";
    expect(strayControls(out)).toEqual([]);
    expect(out).toContain("hi2J]0;x there");
    expect(out).toContain("evil31mtool");
    // JSON spells BEL out as printable text; the raw C1 byte is gone.
    expect(out).toContain('{"q":"a2J');
    // A line that isn't JSON is cleaned too.
    expect(strayControls(streamText(`raw${CSI}H${BEL}`) ?? "")).toEqual([]);
  });

  it("keeps newlines and tabs", () => {
    expect(stripControls("a\tb\nc\rd")).toBe("a\tb\ncd");
  });
});
