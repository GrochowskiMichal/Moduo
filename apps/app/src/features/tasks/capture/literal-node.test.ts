// SN-7 · a split literal run stays literal: Lexical's own splitText makes the
// parts after the first plain text, which would be read as dates again.

import { describe, expect, it } from "@rstest/core";
import {
  $createParagraphNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  createEditor,
  type TextNode,
} from "lexical";

import {
  $createCaptureLiteralNode,
  $isCaptureLiteralNode,
  CaptureLiteralNode,
} from "./literal-node";

function editor() {
  return createEditor({
    nodes: [CaptureLiteralNode],
    onError: (e) => {
      throw e;
    },
  });
}

describe("CaptureLiteralNode", () => {
  it("every part of a split stays literal, and the caret stays where it was", () => {
    const ed = editor();
    let parts: TextNode[] = [];
    let types: boolean[] = [];
    let caret: [string, number] | null = null;
    ed.update(
      () => {
        const literal = $createCaptureLiteralNode("Spotkajmy się jutro o 15");
        $getRoot().append($createParagraphNode().append(literal));
        literal.select(16, 16);
        parts = literal.splitText(9, 13);
        types = parts.map((p) => $isCaptureLiteralNode(p));
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          caret = [selection.anchor.getNode().getTextContent(), selection.anchor.offset];
        }
      },
      { discrete: true },
    );
    expect(types).toEqual([true, true, true]);
    ed.read(() => {
      const kids = (
        $getRoot().getFirstChildOrThrow() as import("lexical").ElementNode
      ).getChildren();
      expect(kids.map((k) => [k.getTextContent(), $isCaptureLiteralNode(k)])).toEqual([
        ["Spotkajmy", true],
        [" się", true],
        [" jutro o 15", true],
      ]);
    });
    expect(caret).toEqual([" jutro o 15", 3]);
  });
});
