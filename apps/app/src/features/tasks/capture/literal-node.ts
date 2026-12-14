// Words in the capture title that are never read as a date (call 38 a, SN-7):
// pasted text, and a recognised part someone undid (⌫ right after it). A
// TextNode of its own type, so Lexical never merges it with the typed words
// around it, and typing at either edge starts a new, readable run. The title
// reads it as a `{ text, literal: true }` segment (capture-tokens).

import {
  $applyNodeReplacement,
  $getSelection,
  $isRangeSelection,
  type LexicalNode,
  type NodeKey,
  type SerializedTextNode,
  TextNode,
} from "lexical";

export class CaptureLiteralNode extends TextNode {
  static getType(): string {
    return "capture-literal";
  }

  static clone(node: CaptureLiteralNode): CaptureLiteralNode {
    return new CaptureLiteralNode(node.__text, node.__key);
  }

  static importJSON(json: SerializedTextNode): CaptureLiteralNode {
    return $createCaptureLiteralNode(json.text).updateFromJSON(json);
  }

  constructor(text: string, key?: NodeKey) {
    super(text, key);
  }

  exportJSON(): SerializedTextNode {
    return { ...super.exportJSON(), type: "capture-literal", version: 1 };
  }

  createDOM(config: Parameters<TextNode["createDOM"]>[0]): HTMLElement {
    const dom = super.createDOM(config);
    dom.dataset.captureLiteral = "";
    return dom;
  }

  // Lexical's splitText makes every part after the first a plain TextNode,
  // which would read as dates again (a paste or an @ pick inside the run):
  // turn them back into literal runs, keeping the caret where it was.
  splitText(...offsets: number[]): TextNode[] {
    return super.splitText(...offsets).map((part) => {
      if ($isCaptureLiteralNode(part)) return part;
      const key = part.getKey();
      const before = $getSelection();
      const held = $isRangeSelection(before)
        ? (["anchor", "focus"] as const)
            .filter((which) => before[which].key === key)
            .map((which) => [which, before[which].offset] as const)
        : [];
      const literal = $createCaptureLiteralNode(part.getTextContent());
      literal.setFormat(part.getFormat());
      literal.setStyle(part.getStyle());
      part.replace(literal);
      const after = $getSelection();
      if ($isRangeSelection(after)) {
        for (const [which, offset] of held) after[which].set(literal.getKey(), offset, "text");
      }
      return literal;
    });
  }

  // Typing right before or after it is the person's own words again.
  canInsertTextBefore(): boolean {
    return false;
  }

  canInsertTextAfter(): boolean {
    return false;
  }
}

export function $createCaptureLiteralNode(text: string): CaptureLiteralNode {
  return $applyNodeReplacement(new CaptureLiteralNode(text));
}

export function $isCaptureLiteralNode(
  node: LexicalNode | null | undefined,
): node is CaptureLiteralNode {
  return node instanceof CaptureLiteralNode;
}
