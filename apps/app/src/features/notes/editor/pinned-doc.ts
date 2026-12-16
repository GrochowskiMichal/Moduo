/**
 * HW-53 — a pinned note's document, read and ticked outside the editor.
 *
 * Read: the note's Yjs doc goes through `readNoteDoc` (the live editor's node
 * set and v2 binding, on a clone), and the editor state is walked into Home's
 * plain blocks (`features/notes/pinned.ts`). Only text leaves this file: no
 * HTML, no markdown, links as their URL for `openExternalHttpUrl` to vet.
 *
 * Tick: a checklist item is found again in the freshly pulled doc by its place
 * among the note's checklist items and its text, set through a headless editor
 * bound with the same binding, and only the edit's own Yjs update comes back,
 * with the bodies derived from the edited doc, as the MCP connector's writes
 * do (`agent-write.ts`). A task line is a live task: it is never ticked here.
 *
 * Loaded on demand (the Pinned note source and its tick), never at first load;
 * free of React and the DOM.
 */

import { $isCodeNode } from "@lexical/code";
import { $isLinkNode } from "@lexical/link";
import { $isListItemNode, $isListNode, type ListItemNode } from "@lexical/list";
import { $convertFromMarkdownString } from "@lexical/markdown";
import { $isHeadingNode, $isQuoteNode } from "@lexical/rich-text";
import {
  createBindingV2__EXPERIMENTAL,
  syncLexicalUpdateToYjsV2__EXPERIMENTAL,
  syncYjsStateToLexicalV2__EXPERIMENTAL,
} from "@lexical/yjs";
import {
  $getRoot,
  $isElementNode,
  $isLineBreakNode,
  $isParagraphNode,
  $isTextNode,
  type ElementNode,
  type LexicalNode,
} from "lexical";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

import type { PinnedBlock, PinnedSpan } from "../pinned";
import { decodeBase64ToUint8 } from "../utils/base64";
import {
  $noteMarkdown,
  $noteText,
  createNotesHeadlessEditor,
  NOTES_DOC_ROOT,
  readNoteDoc,
} from "./doc-markdown";
import { NOTES_TRANSFORMERS } from "./markdown";
import { $isTaskLineNode } from "./schema/task-line-node";

// ── The walk ────────────────────────────────────────────────────────────────

function pushSpan(spans: PinnedSpan[], text: string, href?: string): void {
  if (!text) return;
  const last = spans[spans.length - 1];
  if (!href && last && !last.href) last.text += text;
  else spans.push(href ? { text, href } : { text });
}

/** An element's inline content as runs of text and links (nested lists left out). */
function $spansOf(element: ElementNode): PinnedSpan[] {
  const spans: PinnedSpan[] = [];
  const visit = (node: LexicalNode) => {
    if ($isListNode(node)) return;
    if ($isLinkNode(node)) {
      pushSpan(spans, node.getTextContent(), node.getURL());
      return;
    }
    if ($isLineBreakNode(node)) {
      pushSpan(spans, "\n");
      return;
    }
    if ($isTextNode(node)) {
      pushSpan(spans, node.getTextContent());
      return;
    }
    if ($isElementNode(node)) {
      for (const child of node.getChildren()) visit(child);
      return;
    }
    // A chip or another decorator: its label.
    pushSpan(spans, node.getTextContent());
  };
  for (const child of element.getChildren()) visit(child);
  return spans;
}

/** A list item's own text (its nested list left out): how a tick finds it again. */
export function $checkItemText(item: ListItemNode): string {
  return $spansOf(item)
    .map((s) => s.text)
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** Whether a list item holds text of its own (not only a nested list). */
const hasOwnContent = (item: ListItemNode) => item.getChildren().some((c) => !$isListNode(c));

/**
 * Every checklist item in the note's lists, in the order `$pinnedBlocks` numbers
 * them (the note's top-level lists and the lists nested in them).
 */
function $checkItems(): ListItemNode[] {
  const out: ListItemNode[] = [];
  const list = (node: LexicalNode) => {
    if (!$isListNode(node)) return;
    const check = node.getListType() === "check";
    for (const item of node.getChildren()) {
      if (!$isListItemNode(item)) continue;
      if (check && hasOwnContent(item)) out.push(item);
      for (const child of item.getChildren()) list(child);
    }
  };
  for (const node of $getRoot().getChildren()) list(node);
  return out;
}

/** One list item as a block: a checklist item (numbered as `$checkItems`) or a list item. */
function $listItemBlock(
  item: ListItemNode,
  type: string,
  depth: number,
  nextCheck: () => number,
): PinnedBlock {
  const spans = $spansOf(item);
  if (type === "check") {
    return { kind: "check", depth, index: nextCheck(), checked: item.getChecked() === true, spans };
  }
  const marker = type === "number" ? `${item.getValue()}.` : null;
  return { kind: "li", depth, marker, spans };
}

/** A top-level block that isn't a list; null when it says nothing. */
function $topBlock(node: LexicalNode): PinnedBlock | null {
  if ($isTaskLineNode(node)) {
    return { kind: "task", depth: 0, done: node.getDone(), spans: $spansOf(node) };
  }
  if ($isHeadingNode(node)) return { kind: "h", spans: $spansOf(node) };
  if ($isQuoteNode(node)) return { kind: "quote", spans: $spansOf(node) };
  if ($isCodeNode(node)) return { kind: "code", text: node.getTextContent() };
  if ($isParagraphNode(node)) return { kind: "p", spans: $spansOf(node) };
  // A table, an embed, a page row, a rule: whatever text it has, quiet.
  const text = node.getTextContent().replace(/\s+/g, " ").trim();
  return text ? { kind: "other", text } : null;
}

/** The note as Home's blocks (call inside a read or update). */
export function $pinnedBlocks(): PinnedBlock[] {
  const blocks: PinnedBlock[] = [];
  let checkIndex = 0;
  const nextCheck = () => checkIndex++;

  const list = (node: LexicalNode, depth: number) => {
    if (!$isListNode(node)) return;
    const type = node.getListType();
    for (const item of node.getChildren()) {
      if (!$isListItemNode(item)) continue;
      if (hasOwnContent(item)) blocks.push($listItemBlock(item, type, depth, nextCheck));
      for (const child of item.getChildren()) list(child, depth + 1);
    }
  };

  for (const node of $getRoot().getChildren()) {
    if ($isListNode(node)) {
      list(node, 0);
      continue;
    }
    const block = $topBlock(node);
    if (block) blocks.push(block);
  }
  return blocks;
}

// ── Docs from the server ────────────────────────────────────────────────────

/** A note's doc from its snapshot and update log; a row Yjs can't read is skipped. */
export function docFromPull(snapshotB64: string | null, updatesB64: readonly string[]): Y.Doc {
  const doc = new Y.Doc();
  doc.get(NOTES_DOC_ROOT, Y.XmlElement);
  for (const b64 of snapshotB64 ? [snapshotB64, ...updatesB64] : updatesB64) {
    try {
      Y.applyUpdate(doc, decodeBase64ToUint8(b64));
    } catch {
      // One poison row must not hide the note (the app's pull skips it too).
    }
  }
  return doc;
}

/** Whether a doc holds anything yet (a note made with a body only has none). */
export function docHasContent(doc: Y.Doc): boolean {
  return doc.getXmlElement(NOTES_DOC_ROOT).length > 0;
}

/** The note's blocks from its doc. Throws when Lexical can't load the doc. */
export function readPinnedBlocks(doc: Y.Doc): PinnedBlock[] {
  if (!docHasContent(doc)) return [];
  return readNoteDoc(doc, $pinnedBlocks);
}

/** The blocks of a note that has a body but no doc yet, read from its markdown. */
export function pinnedBlocksFromMarkdown(markdown: string): PinnedBlock[] {
  if (!markdown.trim()) return [];
  const { editor, takeError } = createNotesHeadlessEditor("moduo-note-pinned-md");
  editor.update(() => $convertFromMarkdownString(markdown, NOTES_TRANSFORMERS), {
    discrete: true,
  });
  const error = takeError();
  if (error) throw error;
  return editor.getEditorState().read($pinnedBlocks);
}

// ── The tick ────────────────────────────────────────────────────────────────

export interface CheckTick {
  /** The item's place among the note's checklist items, as read. */
  index: number;
  /** Its text as read: the tick refuses an item that says something else now. */
  text: string;
  checked: boolean;
}

export interface TickResult {
  /** The edit's own Yjs update; null when nothing changed (already so). */
  update: Uint8Array | null;
  bodyMd: string;
  bodyText: string;
  /** False when the item isn't there any more (moved, edited, removed). */
  found: boolean;
}

/** The item a tick means: the same place and text, else the one item with that text. */
function $findItem(tick: CheckTick): ListItemNode | null {
  const items = $checkItems();
  const want = tick.text.replace(/\s+/g, " ").trim();
  const atPlace = items[tick.index];
  if (atPlace && $checkItemText(atPlace) === want) return atPlace;
  const same = items.filter((item) => $checkItemText(item) === want);
  return same.length === 1 ? (same[0] as ListItemNode) : null;
}

/**
 * Set one checklist item in `doc` (in place) and return the Yjs update it made
 * plus the bodies derived from the edited doc. Throws when Lexical can't load
 * the doc.
 */
export function tickInDoc(doc: Y.Doc, tick: CheckTick): TickResult {
  doc.get(NOTES_DOC_ROOT, Y.XmlElement);
  const own: Uint8Array[] = [];
  const onUpdate = (update: Uint8Array) => {
    own.push(update);
  };
  const { editor, takeError } = createNotesHeadlessEditor("moduo-note-pinned-tick");
  const awareness = new Awareness(doc);
  const provider = {
    awareness,
    connect() {},
    disconnect() {},
    on() {},
    off() {},
  } as any;
  const binding = createBindingV2__EXPERIMENTAL(editor, "home", doc, new Map([["home", doc]]));
  let unregister: () => void = () => {};
  let found = false;
  try {
    // Load the doc first, then mirror edits back: the load itself is never written.
    syncYjsStateToLexicalV2__EXPERIMENTAL(binding, provider);
    const loadError = takeError();
    if (loadError) throw loadError;
    unregister = editor.registerUpdateListener(
      ({ prevEditorState, editorState, dirtyElements, dirtyLeaves, normalizedNodes, tags }) => {
        syncLexicalUpdateToYjsV2__EXPERIMENTAL(
          binding,
          provider,
          prevEditorState,
          editorState,
          dirtyElements,
          dirtyLeaves,
          normalizedNodes,
          tags,
        );
      },
    );
    doc.on("update", onUpdate);
    editor.update(
      () => {
        const item = $findItem(tick);
        if (!item) return;
        found = true;
        if ((item.getChecked() === true) !== tick.checked) item.setChecked(tick.checked);
      },
      { discrete: true },
    );
    const error = takeError();
    if (error) throw error;
    const body = editor.getEditorState().read(() => ({ md: $noteMarkdown(), text: $noteText() }));
    return {
      update: own.length > 0 ? Y.mergeUpdates(own) : null,
      bodyMd: body.md,
      bodyText: body.text,
      found,
    };
  } finally {
    doc.off("update", onUpdate);
    unregister();
    awareness.destroy();
  }
}
