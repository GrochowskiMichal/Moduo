// The Mail v4 composer's body (specs/mail-v4.md §4, 13 a, ratified: rich text on the
// Notes editor). A standalone Lexical editor with the rich-text nodes Notes registers
// (headings, quote, lists, links), Notes' markdown shortcuts for those nodes and its
// selection toolbar (bold, italic, link, lists, quote, heading), plus the composer's
// own: inline resizable images, template blanks with Tab between them, the `;;`
// snippet offer under the caret and `/book`. It reports its HTML (the email's HTML
// part) and a plain-text part written from the same tree; the signature stays
// outside it, under the body, as the frame draws it.

import { $generateHtmlFromNodes, $generateNodesFromDOM } from "@lexical/html";
import { $isLinkNode, $toggleLink, LinkNode } from "@lexical/link";
import { $isListItemNode, $isListNode, ListItemNode, ListNode } from "@lexical/list";
import { CHECK_LIST, type Transformer } from "@lexical/markdown";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { LinkPlugin } from "@lexical/react/LexicalLinkPlugin";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { MarkdownShortcutPlugin } from "@lexical/react/LexicalMarkdownShortcutPlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import {
  $isHeadingNode,
  $isQuoteNode,
  DRAG_DROP_PASTE,
  HeadingNode,
  QuoteNode,
} from "@lexical/rich-text";
import { $insertNodeToNearestRoot, mergeRegister } from "@lexical/utils";
import {
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $insertNodes,
  $isDecoratorNode,
  $isElementNode,
  $isLineBreakNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_HIGH,
  type ElementNode,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_UP_COMMAND,
  KEY_DOWN_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_ESCAPE_COMMAND,
  KEY_MODIFIER_COMMAND,
  KEY_TAB_COMMAND,
  type Klass,
  type LexicalEditor,
  type LexicalNode,
  type RangeSelection,
} from "lexical";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { FLOATING_SURFACE } from "@/components/ui/surface";
import { cn } from "@/lib/utils";

import { NOTES_TRANSFORMERS } from "../../notes/editor/markdown";
import { FormatToolbarPlugin } from "../../notes/editor/plugins/format-toolbar-plugin";
import { OPEN_LINK_DIALOG_COMMAND } from "../../notes/editor/plugins/link-dialog-plugin";
import { NOTE_EDITOR_NODES } from "../../notes/editor/schema/nodes";
import {
  fillPlaceholders,
  findSnippetTrigger,
  type MailSnippet,
  matchSnippets,
  type SnippetContext,
  snippetMissLine,
  snippetPreview,
} from "../compose/snippets";
import {
  $createBookingLinkNode,
  $createMailImageNode,
  $createTemplateBlankNode,
  $isBookingLinkNode,
  $isMailImageNode,
  $isTemplateBlankNode,
  BookingLinkNode,
  MailImageNode,
  rememberImagePreview,
  TemplateBlankNode,
} from "./composer-nodes";
import type { TemplateSegment } from "./templates";

// ---------------------------------------------------------------------------
// Schema: the Notes nodes an email can hold, plus the composer's own
// ---------------------------------------------------------------------------

/** The rich-text nodes the composer shares with the Notes editor (no tables yet,
 *  no task lines, page rows, embeds, code blocks or comment marks). */
const SHARED: ReadonlyArray<Klass<LexicalNode>> = [
  HeadingNode,
  QuoteNode,
  ListNode,
  ListItemNode,
  LinkNode,
];

export const MAIL_COMPOSER_NODES: ReadonlyArray<Klass<LexicalNode>> = [
  ...NOTE_EDITOR_NODES.filter((n) => SHARED.includes(n)),
  MailImageNode,
  TemplateBlankNode,
  BookingLinkNode,
];

/** Notes' markdown shortcuts for the nodes the composer has (a checkbox list and the
 *  stored-text export don't belong in an email). */
export const MAIL_TRANSFORMERS: Transformer[] = NOTES_TRANSFORMERS.filter(
  (t) =>
    t !== CHECK_LIST &&
    !("regExp" in t && String(t.regExp) === "/(?!)/") &&
    ("dependencies" in t ? t.dependencies : []).every((d: Klass<LexicalNode>) =>
      MAIL_COMPOSER_NODES.includes(d),
    ),
);

const THEME = {
  paragraph: "",
  heading: { h1: "text-lg font-semibold", h2: "text-md font-semibold", h3: "font-semibold" },
  quote: "border-s-2 border-hairline ps-3 text-muted-foreground",
  list: {
    ul: "list-disc ps-6",
    ol: "list-decimal ps-6",
    listitem: "",
    nested: { listitem: "list-none" },
  },
  link: "text-primary underline underline-offset-2",
  text: {
    // Notes' bold (its weight token), so bold reads the same in both editors.
    bold: "notes-text-bold",
    italic: "italic",
    underline: "underline",
    strikethrough: "line-through",
    underlineStrikethrough: "underline line-through",
    code: "rounded-sm bg-muted px-1 font-mono text-sm",
  },
};

/** Tags the update that loads stored text: it isn't a change to save. */
const SEED = "moduo-seed";

// ---------------------------------------------------------------------------
// HTML in and out, and the plain-text part
// ---------------------------------------------------------------------------

function $seed(editor: LexicalEditor, html: string) {
  const root = $getRoot();
  root.clear();
  if (!html.trim()) {
    root.append($createParagraphNode());
    return;
  }
  const dom = new DOMParser().parseFromString(html, "text/html");
  const nodes = $generateNodesFromDOM(editor, dom);
  let inline: LexicalNode[] = [];
  const flush = () => {
    if (inline.length === 0) return;
    const p = $createParagraphNode();
    p.append(...inline);
    root.append(p);
    inline = [];
  };
  for (const node of nodes) {
    const block =
      ($isElementNode(node) && !node.isInline()) || ($isDecoratorNode(node) && !node.isInline());
    if (block) {
      flush();
      root.append(node);
    } else inline.push(node);
  }
  flush();
  if (root.getChildrenSize() === 0) root.append($createParagraphNode());
}

/** The email's HTML part: the tree's HTML without the editor's classes. */
function $mailHtml(editor: LexicalEditor): string {
  const empty = $getRoot().getTextContent().trim() === "" && $images().length === 0;
  if (empty && !$getRoot().getChildren().some($isBookingLinkNode)) return "";
  // Only inside tags: text never holds a raw "<" (innerHTML escapes it), so what you
  // typed, `class="x"` included, stays as written.
  return $generateHtmlFromNodes(editor, null)
    .replace(/<[^>]+>/g, (tag) => tag.replace(/\s(class|dir)="[^"]*"/g, ""))
    .replace(/<span>([^<]*)<\/span>/g, "$1");
}

function inlineText(el: ElementNode): string {
  let out = "";
  for (const child of el.getChildren()) {
    if ($isLineBreakNode(child)) out += "\n";
    else if ($isMailImageNode(child)) out += `[${child.getAlt() || "image"}]`;
    else if ($isLinkNode(child)) {
      const text = child.getTextContent();
      const url = child.getURL();
      out += text && text !== url && !url.endsWith(text) ? `${text} (${url})` : url;
    } else if ($isElementNode(child)) out += inlineText(child);
    else out += child.getTextContent();
  }
  return out;
}

function listLines(list: ListNode, depth: number): string[] {
  const lines: string[] = [];
  let n = list.getStart();
  for (const item of list.getChildren()) {
    if (!$isListItemNode(item)) continue;
    const nested = item.getChildren().find($isListNode);
    if (nested) {
      lines.push(...listLines(nested, depth + 1));
      continue;
    }
    const mark = list.getListType() === "number" ? `${n++}. ` : "- ";
    lines.push(`${"  ".repeat(depth)}${mark}${inlineText(item)}`);
  }
  return lines;
}

/** The plain-text part, written from the same tree as the HTML (AC28). */
export function $mailPlainText(): string {
  const lines: string[] = [];
  for (const block of $getRoot().getChildren()) {
    if ($isListNode(block)) lines.push(...listLines(block, 0));
    else if ($isQuoteNode(block))
      lines.push(
        ...inlineText(block)
          .split("\n")
          .map((l) => `> ${l}`),
      );
    else if ($isBookingLinkNode(block))
      lines.push(block.getTextContent().replace(/^[^,]+/, block.getUrl()));
    else if ($isHeadingNode(block) || $isElementNode(block)) lines.push(inlineText(block));
    else lines.push(block.getTextContent());
  }
  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function $images(): MailImageNode[] {
  const out: MailImageNode[] = [];
  const walk = (node: LexicalNode) => {
    if ($isMailImageNode(node)) out.push(node);
    else if ($isElementNode(node)) node.getChildren().forEach(walk);
  };
  walk($getRoot());
  return out;
}

function $blanks(): TemplateBlankNode[] {
  return $getRoot().getAllTextNodes().filter($isTemplateBlankNode);
}

export type ComposerBodyChange = {
  html: string;
  text: string;
  /** Content ids of the inline images still in the body. */
  images: string[];
  /** Template blanks nobody has typed over yet. */
  openBlanks: number;
};

// ---------------------------------------------------------------------------
// The imperative handle the composer drives
// ---------------------------------------------------------------------------

export type ComposerEditorApi = {
  focus(): void;
  /** A template's body: replaces an empty body, else goes in at the caret. */
  insertTemplate(lines: TemplateSegment[][]): void;
  insertImage(image: { contentId: string; alt: string; previewUrl: string }): void;
  /** Plain text at the end of the body (a shared link). */
  appendText(text: string): void;
  /** Selects the first blank nobody filled (Send's question). */
  selectOpenBlank(): void;
  isEmpty(): boolean;
};

function ApiPlugin({ apiRef }: { apiRef: RefObject<ComposerEditorApi | null> }) {
  const [editor] = useLexicalComposerContext();
  useImperativeHandle(
    apiRef,
    () => ({
      focus: () => editor.focus(),
      insertTemplate: (lines) => {
        editor.update(() => {
          const root = $getRoot();
          const paragraphs = lines.map((line) => {
            const p = $createParagraphNode();
            for (const seg of line)
              p.append(
                seg.kind === "text"
                  ? $createTextNode(seg.text)
                  : $createTemplateBlankNode(seg.text, seg.state),
              );
            return p;
          });
          const empty = root.getTextContent().trim() === "" && $images().length === 0;
          if (empty) {
            root.clear();
            root.append(...paragraphs);
          } else {
            const sel = $getSelection();
            if (!$isRangeSelection(sel)) root.selectEnd();
            $insertNodes(paragraphs);
          }
          const blanks = $blanks();
          const first = blanks.find((b) => b.getBlank() === "open") ?? null;
          if (first) first.select(0, first.getTextContentSize());
          else root.selectEnd();
        });
        editor.focus();
      },
      insertImage: ({ contentId, alt, previewUrl }) => {
        rememberImagePreview(contentId, previewUrl);
        editor.update(() => {
          const sel = $getSelection();
          if (!$isRangeSelection(sel)) $getRoot().selectEnd();
          $insertNodes([$createMailImageNode(contentId, alt)]);
        });
      },
      appendText: (text) => {
        editor.update(() => {
          const p = $createParagraphNode();
          p.append($createTextNode(text));
          $getRoot().append(p);
        });
      },
      selectOpenBlank: () => {
        editor.update(() => {
          const open = $blanks().find((b) => b.getBlank() === "open");
          if (open) open.select(0, open.getTextContentSize());
        });
        editor.focus();
      },
      isEmpty: () =>
        editor
          .getEditorState()
          .read(() => $getRoot().getTextContent().trim() === "" && $images().length === 0),
    }),
    [editor],
  );
  return null;
}

// ---------------------------------------------------------------------------
// Plugins
// ---------------------------------------------------------------------------

function SeedPlugin({ html }: { html: string }) {
  const [editor] = useLexicalComposerContext();
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    editor.update(() => $seed(editor, html), { tag: SEED, discrete: true });
  }, [editor, html]);
  return null;
}

function ChangePlugin({
  onChange,
  onTyped,
}: {
  onChange: (c: ComposerBodyChange) => void;
  /** After a change has been drawn (the composer keeps the caret above its Send row). */
  onTyped?: () => void;
}) {
  const [editor] = useLexicalComposerContext();
  const live = useRef(onChange);
  const typed = useRef(onTyped);
  useEffect(() => {
    live.current = onChange;
    typed.current = onTyped;
  });
  useEffect(() => {
    // An update that leaves the mail as it was (Lexical settling the seeded text) is no
    // change: opening a draft saves nothing, so a failed send keeps its reason (MV4-6).
    let last = editor.read(() => $mailHtml(editor));
    return editor.registerUpdateListener(({ editorState, dirtyElements, dirtyLeaves, tags }) => {
      if (tags.has(SEED)) {
        last = editorState.read(() => $mailHtml(editor));
        return;
      }
      if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
      editorState.read(() => {
        const html = $mailHtml(editor);
        if (html === last) return;
        last = html;
        live.current({
          html,
          text: $mailPlainText(),
          images: $images().map((i) => i.getContentId()),
          openBlanks: $blanks().filter((b) => b.getBlank() === "open").length,
        });
      });
      if (typed.current) requestAnimationFrame(() => typed.current?.());
    });
  }, [editor]);
  return null;
}

/** A blank someone typed over becomes ordinary text; Tab and ⇧Tab walk the blanks. */
function BlanksPlugin() {
  const [editor] = useLexicalComposerContext();
  useEffect(
    () =>
      mergeRegister(
        editor.registerNodeTransform(TemplateBlankNode, (node) => {
          if (node.isUntouched()) return;
          const plain = $createTextNode(node.getTextContent());
          plain.setFormat(node.getFormat());
          plain.setStyle(node.getStyle());
          node.replace(plain);
        }),
        editor.registerCommand(
          KEY_TAB_COMMAND,
          (event: KeyboardEvent) => {
            const sel = $getSelection();
            const blanks = $blanks();
            if (!$isRangeSelection(sel) || blanks.length === 0) return false;
            const at = sel.isBackward() ? sel.focus : sel.anchor;
            const here = at.getNode();
            const pick = event.shiftKey
              ? [...blanks].reverse().find((b) => b.isBefore(here) && !b.is(here))
              : blanks.find((b) => !b.is(here) && here.isBefore(b));
            if (!pick) return false;
            event.preventDefault();
            pick.select(0, pick.getTextContentSize());
            return true;
          },
          COMMAND_PRIORITY_HIGH,
        ),
      ),
    [editor],
  );
  return null;
}

/** The composer's chords belong to the composer: Lexical mustn't act on them
 *  (⌘↵ would insert a line). They bubble on to the composer's own handler. */
function ChordsPlugin() {
  const [editor] = useLexicalComposerContext();
  useEffect(
    () =>
      editor.registerCommand(
        KEY_DOWN_COMMAND,
        (event: KeyboardEvent) => {
          const mod = event.metaKey || event.ctrlKey;
          if (!mod) return false;
          const key = event.key.toLowerCase();
          return key === "enter" || key === ";" || (event.shiftKey && (key === "l" || key === "d"));
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
    [editor],
  );
  return null;
}

/** Pasted or dropped files: images go inline, the rest attach. */
function FilesPlugin({ onFiles }: { onFiles: (images: File[], others: File[]) => void }) {
  const [editor] = useLexicalComposerContext();
  const live = useRef(onFiles);
  useEffect(() => {
    live.current = onFiles;
  });
  useEffect(
    () =>
      editor.registerCommand(
        DRAG_DROP_PASTE,
        (files: File[]) => {
          const images = files.filter((f) => f.type.startsWith("image/"));
          const others = files.filter((f) => !f.type.startsWith("image/"));
          live.current(images, others);
          return true;
        },
        COMMAND_PRIORITY_HIGH,
      ),
    [editor],
  );
  return null;
}

/** ⌘K or the toolbar's Link on a selection: a small field for the address. */
function LinkPromptPlugin() {
  const [editor] = useLexicalComposerContext();
  const [open, setOpen] = useState<{ selection: RangeSelection; top: number; left: number } | null>(
    null,
  );
  const [url, setUrl] = useState("");
  useEffect(() => {
    const show = () => {
      const sel = $getSelection();
      if (!$isRangeSelection(sel) || sel.isCollapsed()) return false;
      const rect = caretRect();
      const node = sel.anchor.getNode();
      const link = $isLinkNode(node.getParent()) ? (node.getParent() as LinkNode) : null;
      setUrl(link?.getURL() ?? "");
      setOpen({ selection: sel.clone(), top: (rect?.bottom ?? 0) + 6, left: rect?.left ?? 0 });
      return true;
    };
    return mergeRegister(
      editor.registerCommand(OPEN_LINK_DIALOG_COMMAND, show, COMMAND_PRIORITY_HIGH),
      editor.registerCommand(
        KEY_MODIFIER_COMMAND,
        (event: KeyboardEvent) => {
          if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return false;
          if (!show()) return false;
          event.preventDefault();
          return true;
        },
        COMMAND_PRIORITY_HIGH,
      ),
    );
  }, [editor]);
  if (!open) return null;
  const apply = (value: string | null) => {
    const saved = open.selection;
    setOpen(null);
    editor.update(() => {
      $setSelection(saved.clone());
      const href = value?.trim();
      $toggleLink(href ? (/^[a-z]+:/i.test(href) ? href : `https://${href}`) : null);
    });
    editor.focus();
  };
  return createPortal(
    <form
      role="dialog"
      aria-label="Link"
      className={cn(
        FLOATING_SURFACE,
        "fixed z-(--z-popover) flex w-80 items-center gap-1.5 p-1.5 shadow-lg",
      )}
      style={{ top: open.top, left: open.left }}
      onSubmit={(e) => {
        e.preventDefault();
        apply(url);
      }}
    >
      <Input
        size="sm"
        autoFocus
        aria-label="Link address"
        placeholder="Paste or type a link"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setOpen(null);
            editor.focus();
          }
        }}
        className="flex-1"
      />
      <Button type="submit" size="sm">
        Link
      </Button>
      {url ? (
        <Button type="button" size="sm" variant="ghost" onClick={() => apply(null)}>
          Remove
        </Button>
      ) : null}
    </form>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// Offers under the caret: `;;` snippets and `/book`
// ---------------------------------------------------------------------------

export type BookingLink = { id: string; name: string; url: string; detail: string };

type Offer = {
  kind: "snippet" | "book";
  nodeKey: string;
  start: number;
  end: number;
  query: string;
  top: number;
  left: number;
};

/** The caret's box on screen, or null where there is none (jsdom has no layout). */
export function caretRect(): DOMRect | null {
  try {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    return typeof range.getBoundingClientRect === "function" ? range.getBoundingClientRect() : null;
  } catch {
    return null;
  }
}

const BOOK_TRIGGER = /(?:^|\s)(\/b(?:o(?:o(?:k)?)?)?)$/;

/** The trigger right before a collapsed caret, if any. */
function $readOffer(): Omit<Offer, "top" | "left"> | null {
  const sel = $getSelection();
  if (!$isRangeSelection(sel) || !sel.isCollapsed()) return null;
  const node = sel.anchor.getNode();
  if (!$isTextNode(node) || $isTemplateBlankNode(node)) return null;
  const before = node.getTextContent().slice(0, sel.anchor.offset);
  const snip = findSnippetTrigger(before, before.length);
  if (snip)
    return {
      kind: "snippet",
      nodeKey: node.getKey(),
      start: snip.start,
      end: before.length,
      query: snip.query,
    };
  const book = BOOK_TRIGGER.exec(before);
  if (book)
    return {
      kind: "book",
      nodeKey: node.getKey(),
      start: before.length - book[1]!.length,
      end: before.length,
      query: book[1]!,
    };
  return null;
}

type OfferRow = { id: string; label: string; detail: string };

function OfferMenu(props: {
  offer: Offer;
  rows: readonly OfferRow[];
  active: number;
  empty: ReactNode;
  label: string;
  onPick: (index: number) => void;
}) {
  return createPortal(
    <div
      role="listbox"
      aria-label={props.label}
      className={cn(FLOATING_SURFACE, "fixed z-(--z-popover) flex w-80 flex-col p-1 shadow-lg")}
      style={{ top: props.offer.top, left: props.offer.left }}
    >
      {props.rows.length === 0
        ? props.empty
        : props.rows.map((r, i) => (
            <div
              key={r.id}
              role="option"
              aria-selected={i === props.active}
              className={cn(
                "flex h-(--ctrl-h) cursor-default items-center gap-2 rounded-md px-2 text-sm",
                i === props.active && "bg-state-active",
              )}
              onMouseDown={(e) => {
                e.preventDefault();
                props.onPick(i);
              }}
            >
              <span className="flex min-w-0 flex-1 items-baseline gap-2">
                <span className="shrink-0 text-foreground">{r.label}</span>
                <span className="min-w-0 truncate text-subtle-foreground">{r.detail}</span>
              </span>
              {i === props.active ? <Kbd>↵</Kbd> : null}
            </div>
          ))}
    </div>,
    document.body,
  );
}

function OffersPlugin(props: {
  snippets: readonly MailSnippet[];
  snippetCtx: SnippetContext;
  bookingLinks: readonly BookingLink[] | null;
  onOpenCalendar?: () => void;
}) {
  const [editor] = useLexicalComposerContext();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [active, setActive] = useState(0);
  const dismissed = useRef<string | null>(null);

  const snippetHits = useMemo(
    () => (offer?.kind === "snippet" ? matchSnippets([...props.snippets], offer.query) : []),
    [offer, props.snippets],
  );
  const bookRows = offer?.kind === "book" ? (props.bookingLinks ?? []) : [];
  const rows: OfferRow[] =
    offer?.kind === "snippet"
      ? snippetHits.map((s) => ({
          id: s.id,
          label: `;;${s.name}`,
          detail: snippetPreview(s, props.snippetCtx),
        }))
      : bookRows.map((l) => ({ id: l.id, label: l.name, detail: l.detail }));

  // Refreshed every render so the key handlers see the current offer.
  const live = useRef({ offer, rows, active, snippetHits, bookRows, ctx: props.snippetCtx });
  useEffect(() => {
    live.current = { offer, rows, active, snippetHits, bookRows, ctx: props.snippetCtx };
  });

  useEffect(
    () =>
      editor.registerUpdateListener(({ editorState }) => {
        const next = editorState.read($readOffer);
        if (!next) {
          dismissed.current = null;
          setOffer(null);
          return;
        }
        const id = `${next.nodeKey}:${next.start}`;
        if (dismissed.current === id) return;
        const rect = caretRect();
        setOffer((prev) => {
          if (
            prev &&
            prev.nodeKey === next.nodeKey &&
            prev.start === next.start &&
            prev.query === next.query
          )
            return prev;
          return { ...next, top: (rect?.bottom ?? 0) + 4, left: rect?.left ?? 0 };
        });
        setActive(0);
      }),
    [editor],
  );

  /** The `$` work of a pick; runs inside an update (a command or `editor.update`). */
  const $pick = (index: number): boolean => {
    const { offer: o, snippetHits: hits, bookRows: links, ctx } = live.current;
    if (!o) return false;
    const node = $getNodeByKey(o.nodeKey);
    if (!$isTextNode(node)) return false;
    if (o.kind === "snippet") {
      const s = hits[index];
      if (!s) return false;
      node.select(o.start, o.end);
      const sel = $getSelection();
      if ($isRangeSelection(sel)) sel.insertRawText(fillPlaceholders(s.body, ctx));
    } else {
      const link = links[index];
      if (!link) return false;
      node.select(o.start, o.end);
      const sel = $getSelection();
      if ($isRangeSelection(sel)) sel.removeText();
      $insertNodeToNearestRoot($createBookingLinkNode(link.url, link.detail));
    }
    setOffer(null);
    return true;
  };
  const pickRef = useRef($pick);
  useEffect(() => {
    pickRef.current = $pick;
  });

  useEffect(() => {
    const on = () => live.current.offer !== null;
    const move = (step: number) => (event: KeyboardEvent) => {
      const n = live.current.rows.length;
      if (!on() || n === 0) return false;
      event.preventDefault();
      setActive((a) => (a + step + n) % n);
      return true;
    };
    const take = (event: KeyboardEvent | null) => {
      if (!on() || live.current.rows.length === 0) return false;
      event?.preventDefault();
      return pickRef.current(live.current.active);
    };
    return mergeRegister(
      editor.registerCommand(KEY_ARROW_DOWN_COMMAND, move(1), COMMAND_PRIORITY_HIGH),
      editor.registerCommand(KEY_ARROW_UP_COMMAND, move(-1), COMMAND_PRIORITY_HIGH),
      editor.registerCommand(KEY_ENTER_COMMAND, take, COMMAND_PRIORITY_HIGH),
      editor.registerCommand(KEY_TAB_COMMAND, take, COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(
        KEY_ESCAPE_COMMAND,
        (event: KeyboardEvent) => {
          const o = live.current.offer;
          if (!o) return false;
          // The offer claims this Esc; the composer stays open.
          event.preventDefault();
          dismissed.current = `${o.nodeKey}:${o.start}`;
          setOffer(null);
          return true;
        },
        COMMAND_PRIORITY_HIGH,
      ),
    );
  }, [editor]);

  if (!offer) return null;
  if (offer.kind === "snippet" && rows.length === 0 && offer.query === "") return null;
  const empty =
    offer.kind === "snippet" ? (
      <p className="px-2 py-1.5 text-xs text-muted-foreground">{snippetMissLine(offer.query)}</p>
    ) : (
      <div className="flex items-center gap-2 px-2 py-1">
        <span className="flex-1 text-sm text-muted-foreground">No booking link yet</span>
        {props.onOpenCalendar ? (
          <Button
            size="sm"
            variant="secondary"
            onMouseDown={(e) => e.preventDefault()}
            onClick={props.onOpenCalendar}
          >
            Open Calendar
          </Button>
        ) : null}
      </div>
    );
  if (offer.kind === "book" && props.bookingLinks === null) return null;
  return (
    <OfferMenu
      offer={offer}
      rows={rows}
      active={active}
      empty={empty}
      label={offer.kind === "snippet" ? "Snippets" : "Booking links"}
      onPick={(i) => editor.update(() => void pickRef.current(i))}
    />
  );
}

// ---------------------------------------------------------------------------
// The editor
// ---------------------------------------------------------------------------

export type ComposerEditorProps = {
  initialHtml: string;
  placeholder: string;
  autoFocus: boolean;
  spellCheck?: boolean;
  label: string;
  onChange: (change: ComposerBodyChange) => void;
  /** Runs after each change is drawn. */
  onTyped?: () => void;
  onFiles: (images: File[], others: File[]) => void;
  snippets: readonly MailSnippet[];
  snippetCtx: SnippetContext;
  /** The person's booking links for `/book`; null while unknown (no offer). */
  bookingLinks: readonly BookingLink[] | null;
  onOpenCalendar?: () => void;
  apiRef: RefObject<ComposerEditorApi | null>;
  className?: string;
  /** Set aside's reply box (MV4-6): the card's small text, no minimum height. */
  compact?: boolean;
};

function AutoFocus({ on }: { on: boolean }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    if (!on) return;
    // After the seed: the caret goes to the end of what is there.
    const id = requestAnimationFrame(() =>
      editor.focus(() => undefined, { defaultSelection: "rootEnd" }),
    );
    return () => cancelAnimationFrame(id);
  }, [editor, on]);
  return null;
}

export function ComposerEditor(p: ComposerEditorProps) {
  const initialConfig = useMemo(
    () => ({
      namespace: "moduo-mail-composer",
      nodes: [...MAIL_COMPOSER_NODES],
      theme: THEME,
      onError: (error: Error) => console.warn("[mail] composer:", error),
    }),
    [],
  );
  return (
    <LexicalComposer initialConfig={initialConfig}>
      <div className={cn("relative", p.className)}>
        <RichTextPlugin
          contentEditable={
            <ContentEditable
              aria-label={p.label}
              aria-multiline
              spellCheck={p.spellCheck ?? true}
              data-composer-body
              className={cn(
                "leading-relaxed text-foreground outline-none [&_li]:my-0.5",
                p.compact ? "text-sm" : "min-h-18 text-base",
              )}
            />
          }
          placeholder={
            <div
              className={cn(
                "pointer-events-none absolute top-0 left-0 leading-relaxed text-subtle-foreground",
                p.compact ? "text-sm" : "text-base",
              )}
            >
              {p.placeholder}
            </div>
          }
          ErrorBoundary={LexicalErrorBoundary}
        />
      </div>
      <SeedPlugin html={p.initialHtml} />
      <HistoryPlugin />
      <ListPlugin />
      <LinkPlugin />
      <MarkdownShortcutPlugin transformers={MAIL_TRANSFORMERS} />
      <FormatToolbarPlugin
        editable
        link
        titleLine={false}
        formats={["bold", "italic"]}
        blocks
        skip={(sel) => sel.getNodes().every($isTemplateBlankNode)}
      />
      <LinkPromptPlugin />
      <ChordsPlugin />
      <BlanksPlugin />
      <FilesPlugin onFiles={p.onFiles} />
      <OffersPlugin
        snippets={p.snippets}
        snippetCtx={p.snippetCtx}
        bookingLinks={p.bookingLinks}
        onOpenCalendar={p.onOpenCalendar}
      />
      <ChangePlugin onChange={p.onChange} onTyped={p.onTyped} />
      <ApiPlugin apiRef={p.apiRef} />
      <AutoFocus on={p.autoFocus} />
    </LexicalComposer>
  );
}
