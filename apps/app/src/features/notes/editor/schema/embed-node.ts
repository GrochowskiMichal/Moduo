/**
 * EmbedNode: a legacy block embed from before NR-4 (the old tasks model's task
 * embeds). Kept registered only so notes that still hold one load: Lexical
 * throws on a node type it doesn't know. It draws nothing, takes no input from
 * markdown and exports nothing to it. Never create one.
 */

import { DecoratorNode, type NodeKey, type SerializedLexicalNode, type Spread } from "lexical";

export type SerializedEmbedNode = Spread<{ kind: string; itemId: string }, SerializedLexicalNode>;

export class EmbedNode extends DecoratorNode<null> {
  __kind: string;
  __itemId: string;

  static getType(): string {
    return "embed";
  }

  static clone(node: EmbedNode): EmbedNode {
    return new EmbedNode(node.__kind, node.__itemId, node.__key);
  }

  constructor(kind: string, itemId: string, key?: NodeKey) {
    super(key);
    this.__kind = kind;
    this.__itemId = itemId;
  }

  createDOM(): HTMLElement {
    const div = document.createElement("div");
    // contentEditable=false so the caret skips over it.
    div.contentEditable = "false";
    return div;
  }

  updateDOM(): boolean {
    return false;
  }

  isInline(): boolean {
    return false;
  }

  static importJSON(serializedNode: SerializedEmbedNode): EmbedNode {
    return new EmbedNode(serializedNode.kind, serializedNode.itemId);
  }

  exportJSON(): SerializedEmbedNode {
    return { type: "embed", version: 1, kind: this.__kind, itemId: this.__itemId };
  }

  decorate(): null {
    return null;
  }
}
