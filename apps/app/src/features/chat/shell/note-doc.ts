// "Make a note" from messages (chat-final CF-11, call 22; Notes' N19): the
// note's content, built straight from the messages' trees into a Notes doc
// (no Markdown in between, so nothing needs escaping):
//
//   From #acme                        (a live chip of the conversation)
//   **Sofia Lind** Dec 8, 10:30 AM
//   > what she wrote, with its chips  (each message, in order)
//   2 files                           (a message's files aren't copied)
//
// References to things stay references with no title stored (RF-1): a
// reader who can't open one sees "Private item". People, teams and D.I.s
// read as "@Name" text, as a Notes mention does (Notes has no person chip).
// A date chip (Notes has none either) reads as its date. Loaded on demand:
// it pulls in the Notes editor's node set.

import { $createCodeNode } from "@lexical/code";
import { $createLinkNode } from "@lexical/link";
import { $createListItemNode, $createListNode } from "@lexical/list";
import { $createQuoteNode } from "@lexical/rich-text";
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTabNode,
  $createTextNode,
  $getRoot,
  type ElementNode,
  type LexicalNode,
} from "lexical";

import { formatDate, formatStamp } from "@/lib/time-format";

import { buildDocState, type MaterializedDoc } from "../../notes/editor/materialize";
import { $createReferenceNode } from "../../spine/editor/entity-ref-schema";
import { tokenText, urlHref } from "../markup-v2/tokens";
import type { Block, Inline } from "../markup-v2/types";

/** Lexical's text format bits: bold, italic, and code (ours equal theirs for the first three). */
const IS_BOLD = 1;
const IS_ITALIC = 2;
const IS_CODE = 16;

export type NoteMessage = {
  /** The author as the stream names them. */
  author: string;
  /** When it was sent (ISO). */
  at: string;
  /** Its parsed stored form. */
  blocks: readonly Block[];
  fileCount: number;
};

export type NoteSource = {
  channelId: string;
  /** In the order they were sent. */
  messages: readonly NoteMessage[];
  /** A mention's words ("@Sofia Lind"), or null to keep the reference as a chip. */
  mentionText: (type: string, id: string) => string | null;
};

/** Text carrying a format, tabs as tab nodes (as the composer makes them). */
function textNodes(v: string, format: number): LexicalNode[] {
  const out: LexicalNode[] = [];
  for (const part of v.split(/(\t)/)) {
    if (!part) continue;
    out.push((part === "\t" ? $createTabNode() : $createTextNode(part)).setFormat(format));
  }
  return out;
}

/** "2026-12-08" as the reader's date ("Dec 8"). */
function dayText(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m || !d) return day;
  return formatDate(new Date(y, m - 1, d));
}

type MentionText = NoteSource["mentionText"];

function inlineNodes(leaves: readonly Inline[], mentionText: MentionText): LexicalNode[] {
  const out: LexicalNode[] = [];
  for (const leaf of leaves) {
    switch (leaf.t) {
      case "text":
        out.push(...textNodes(leaf.v, leaf.m));
        break;
      case "channel":
      case "emoji":
        out.push(...textNodes(tokenText(leaf), leaf.m));
        break;
      case "url":
        out.push($createLinkNode(urlHref(leaf.v)).append(...textNodes(leaf.v, leaf.m)));
        break;
      case "code":
        out.push(...textNodes(leaf.v, leaf.m | IS_CODE));
        break;
      case "ref": {
        const words = mentionText(leaf.type, leaf.id);
        // No title: the chip shows what the reader may see.
        out.push(
          words === null
            ? $createReferenceNode({ entityType: leaf.type, entityId: leaf.id })
            : $createTextNode(words),
        );
        break;
      }
      case "date":
        out.push($createTextNode(dayText(leaf.day)));
        break;
      case "link": {
        const link = $createLinkNode(leaf.href);
        for (const part of leaf.c) {
          link.append(...textNodes(part.v, part.m | (part.t === "code" ? IS_CODE : 0)));
        }
        out.push(link);
        break;
      }
      case "br":
        out.push($createLineBreakNode());
        break;
    }
  }
  return out;
}

/** One block of a message, quoted: text and quotes as quotes, lists and code as they are. */
function blockNode(block: Block, mentionText: MentionText): ElementNode {
  if (block.t === "p" || block.t === "quote")
    return $createQuoteNode().append(...inlineNodes(block.c, mentionText));
  if (block.t === "pre") {
    const code = $createCodeNode(block.lang);
    block.v.split("\n").forEach((line, i) => {
      if (i > 0) code.append($createLineBreakNode());
      code.append(...textNodes(line, 0));
    });
    return code;
  }
  const list = $createListNode(block.ordered ? "number" : "bullet", block.start);
  for (const item of block.items)
    list.append($createListItemNode().append(...inlineNodes(item, mentionText)));
  return list;
}

/** "1 file", "3 files". */
export function filesLine(n: number): string {
  return n === 1 ? "1 file" : `${n} files`;
}

/** The note's content, written into the root (inside a Notes editor update). */
export function $fillMessagesNote(source: NoteSource): void {
  const root = $getRoot();
  root.clear();
  root.append(
    $createParagraphNode().append(
      $createTextNode("From "),
      $createReferenceNode({ entityType: "chat_channel", entityId: source.channelId }),
    ),
  );
  for (const m of source.messages) {
    root.append(
      $createParagraphNode().append(
        $createTextNode(m.author).setFormat(IS_BOLD),
        $createTextNode(` ${formatStamp(m.at)}`),
      ),
    );
    for (const block of m.blocks) root.append(blockNode(block, source.mentionText));
    if (m.fileCount > 0) {
      root.append(
        $createParagraphNode().append($createTextNode(filesLine(m.fileCount)).setFormat(IS_ITALIC)),
      );
    }
  }
}

/** The note's doc, text and markdown for `notes_op_capture_from_chat`. */
export function buildMessagesNote(noteId: string, source: NoteSource): MaterializedDoc | null {
  return buildDocState(noteId, () => $fillMessagesNote(source));
}
