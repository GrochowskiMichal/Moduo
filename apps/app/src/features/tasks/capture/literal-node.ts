// Words in the capture title that are never read as a date (call 38 a, SN-7):
// pasted text, and a recognised part someone undid (⌫ right after it). A
// TextNode of its own type, so Lexical never merges it with the typed words
// around it, and typing at either edge starts a new, readable run. The title
// reads it as a `{ text, literal: true }` segment (capture-tokens).

import {
  $applyNodeReplacement,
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
