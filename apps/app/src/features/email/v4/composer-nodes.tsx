// The Mail v4 composer's own Lexical nodes (specs/mail-v4.md §4, 13 a, 14 a, 30 b),
// beside the rich-text nodes it shares with the Notes editor:
// - MailImageNode: a pasted or dropped image, inline and resizable. The HTML names
//   it `cid:{contentId}` (an inline part of the sent email); the composer shows it
//   from a local preview.
// - TemplateBlankNode: a template's blank, highlighted until you type over it
//   ("filled": Moduo filled it, check it; "open": drawn dashed as "blank: status").
// - BookingLinkNode: a booking link inserted by `/book`, a block with the link and
//   its length and range.
// Each sends clean HTML (`exportDOM`): an <img>, plain text, a real <a>.

import {
  $applyNodeReplacement,
  $getNodeByKey,
  DecoratorNode,
  type DOMConversionMap,
  type DOMExportOutput,
  type EditorConfig,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  type SerializedLexicalNode,
  type SerializedTextNode,
  type Spread,
  TextNode,
} from "lexical";
import { CalendarDays, ImageOff } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, type ReactNode, useRef, useState } from "react";

import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Inline image
// ---------------------------------------------------------------------------

/** Local previews of staged images, by content id, for this session. */
const previews = new Map<string, string>();

export function rememberImagePreview(contentId: string, url: string): void {
  previews.set(contentId, url);
}

/** The narrowest an image can be dragged to, and the widest (the body's measure). */
const MIN_WIDTH = 48;
const MAX_WIDTH = 720;

export type SerializedMailImageNode = Spread<
  { contentId: string; alt: string; width: number | null },
  SerializedLexicalNode
>;

function MailImageView(props: {
  editor: LexicalEditor;
  nodeKey: NodeKey;
  contentId: string;
  alt: string;
  width: number | null;
}) {
  const src = previews.get(props.contentId) ?? null;
  const box = useRef<HTMLSpanElement>(null);
  const [dragW, setDragW] = useState<number | null>(null);
  const width = dragW ?? props.width;
  const start = (e: ReactPointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const from = e.clientX;
    const base = box.current?.getBoundingClientRect().width ?? props.width ?? 240;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let last = base;
    const move = (ev: PointerEvent) => {
      last = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, base + ev.clientX - from)));
      setDragW(last);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      setDragW(null);
      props.editor.update(() => {
        const node = $getNodeByKey(props.nodeKey);
        if ($isMailImageNode(node)) node.setWidth(last);
      });
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };
  return (
    <span
      ref={box}
      data-mail-image={props.contentId}
      className="group/img relative inline-block max-w-full align-bottom"
      // A user-sized image: its width is the content's geometry, not a design value.
      style={width ? { width } : undefined}
    >
      {src ? (
        <img
          src={src}
          alt={props.alt}
          draggable={false}
          className="block h-auto w-full rounded-sm"
        />
      ) : (
        <span className="flex h-24 w-48 items-center justify-center gap-1.5 rounded-sm border border-hairline text-xs text-muted-foreground">
          <ImageOff aria-hidden className="size-icon-sm" />
          {props.alt || "Image"}
        </span>
      )}
      <span
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the image"
        onPointerDown={start}
        className="absolute right-0 bottom-0 size-3 translate-x-1/2 translate-y-1/2 cursor-nwse-resize rounded-full border border-hairline bg-popover opacity-0 group-hover/img:opacity-100 focus-visible:opacity-100"
      />
    </span>
  );
}

export class MailImageNode extends DecoratorNode<ReactNode> {
  __contentId: string;
  __alt: string;
  __width: number | null;

  static getType(): string {
    return "mail-image";
  }

  static clone(node: MailImageNode): MailImageNode {
    return new MailImageNode(node.__contentId, node.__alt, node.__width, node.__key);
  }

  constructor(contentId: string, alt: string, width: number | null, key?: NodeKey) {
    super(key);
    this.__contentId = contentId;
    this.__alt = alt;
    this.__width = width;
  }

  static importJSON(json: SerializedMailImageNode): MailImageNode {
    return $createMailImageNode(json.contentId, json.alt, json.width);
  }

  exportJSON(): SerializedMailImageNode {
    return {
      type: "mail-image",
      version: 1,
      contentId: this.__contentId,
      alt: this.__alt,
      width: this.__width,
    };
  }

  static importDOM(): DOMConversionMap {
    return {
      img: (el: HTMLElement) => {
        const src = el.getAttribute("src") ?? "";
        if (!src.startsWith("cid:")) return null;
        return {
          priority: 1,
          conversion: (img: HTMLElement) => {
            const w = Number(img.getAttribute("width"));
            return {
              node: $createMailImageNode(
                src.slice(4),
                img.getAttribute("alt") ?? "",
                Number.isFinite(w) && w > 0 ? w : null,
              ),
            };
          },
        };
      },
    };
  }

  exportDOM(): DOMExportOutput {
    const img = document.createElement("img");
    img.setAttribute("src", `cid:${this.__contentId}`);
    img.setAttribute("alt", this.__alt);
    if (this.__width) img.setAttribute("width", String(this.__width));
    return { element: img };
  }

  createDOM(): HTMLElement {
    const span = document.createElement("span");
    span.contentEditable = "false";
    span.className = "inline-block max-w-full align-bottom";
    return span;
  }

  updateDOM(): boolean {
    return false;
  }

  isInline(): boolean {
    return true;
  }

  getContentId(): string {
    return this.getLatest().__contentId;
  }

  getAlt(): string {
    return this.getLatest().__alt;
  }

  setWidth(width: number): void {
    this.getWritable().__width = width;
  }

  decorate(editor: LexicalEditor): ReactNode {
    return (
      <MailImageView
        editor={editor}
        nodeKey={this.__key}
        contentId={this.__contentId}
        alt={this.__alt}
        width={this.__width}
      />
    );
  }
}

export function $createMailImageNode(
  contentId: string,
  alt: string,
  width: number | null = null,
): MailImageNode {
  return $applyNodeReplacement(new MailImageNode(contentId, alt, width));
}

export function $isMailImageNode(node: LexicalNode | null | undefined): node is MailImageNode {
  return node instanceof MailImageNode;
}

// ---------------------------------------------------------------------------
// Template blank
// ---------------------------------------------------------------------------

export type BlankState = "filled" | "open";

export type SerializedTemplateBlankNode = Spread<
  { blank: BlankState; original: string },
  SerializedTextNode
>;

const BLANK_CLASSES: Record<BlankState, string[]> = {
  filled: [
    "rounded-sm",
    "bg-state-hover",
    "px-1",
    "text-foreground",
    "ring-1",
    "ring-hairline",
    "ring-inset",
  ],
  open: [
    "rounded-sm",
    "border",
    "border-dashed",
    "border-muted-foreground",
    "px-1",
    "text-muted-foreground",
  ],
};

export class TemplateBlankNode extends TextNode {
  __blank: BlankState;
  __original: string;

  static getType(): string {
    return "mail-blank";
  }

  static clone(node: TemplateBlankNode): TemplateBlankNode {
    return new TemplateBlankNode(node.__text, node.__blank, node.__original, node.__key);
  }

  constructor(text: string, blank: BlankState, original?: string, key?: NodeKey) {
    super(text, key);
    this.__blank = blank;
    this.__original = original ?? text;
  }

  static importJSON(json: SerializedTemplateBlankNode): TemplateBlankNode {
    return $createTemplateBlankNode(json.text, json.blank).updateFromJSON(json);
  }

  exportJSON(): SerializedTemplateBlankNode {
    return {
      ...super.exportJSON(),
      type: "mail-blank",
      version: 1,
      blank: this.__blank,
      original: this.__original,
    };
  }

  createDOM(config: EditorConfig): HTMLElement {
    const el = super.createDOM(config);
    el.classList.add(...BLANK_CLASSES[this.__blank]);
    el.dataset.blank = this.__blank;
    return el;
  }

  updateDOM(prev: this, dom: HTMLElement, config: EditorConfig): boolean {
    const changed = super.updateDOM(prev, dom, config);
    if (prev.__blank !== this.__blank) {
      dom.classList.remove(...BLANK_CLASSES[prev.__blank]);
      dom.classList.add(...BLANK_CLASSES[this.__blank]);
      dom.dataset.blank = this.__blank;
    }
    return changed;
  }

  /** The sent email carries the words, never the highlight; a data mark (no style) lets
   *  the draft bring the blank back when it reopens (pop-out, Undo send, Drafts). */
  exportDOM(): DOMExportOutput {
    const span = document.createElement("span");
    span.setAttribute("data-moduo-blank", this.__blank);
    span.textContent = this.getTextContent();
    return { element: span };
  }

  static importDOM(): DOMConversionMap {
    return {
      span: (el: HTMLElement) => {
        const blank = el.getAttribute("data-moduo-blank");
        if (blank !== "filled" && blank !== "open") return null;
        return {
          priority: 2,
          conversion: (span: HTMLElement) => ({
            node: $createTemplateBlankNode(span.textContent ?? "", blank),
          }),
        };
      },
    };
  }

  /** Typing at its edges starts plain text beside it, never grows the blank. */
  canInsertTextBefore(): boolean {
    return false;
  }

  canInsertTextAfter(): boolean {
    return false;
  }

  getBlank(): BlankState {
    return this.getLatest().__blank;
  }

  /** Still as the template left it: not typed over yet. */
  isUntouched(): boolean {
    const self = this.getLatest();
    return self.__text === self.__original;
  }
}

export function $createTemplateBlankNode(text: string, blank: BlankState): TemplateBlankNode {
  return $applyNodeReplacement(new TemplateBlankNode(text, blank));
}

export function $isTemplateBlankNode(
  node: LexicalNode | null | undefined,
): node is TemplateBlankNode {
  return node instanceof TemplateBlankNode;
}

// ---------------------------------------------------------------------------
// Booking link
// ---------------------------------------------------------------------------

export type SerializedBookingLinkNode = Spread<
  { url: string; detail: string },
  SerializedLexicalNode
>;

/** "https://moduo.app/b/northwind/rebrand" → "moduo.app/b/northwind/rebrand". */
export function bareUrl(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

function BookingLinkView({ url, detail }: { url: string; detail: string }) {
  return (
    <div
      data-booking-link
      className="my-1.5 flex flex-col gap-1 border-l-2 border-hairline px-3 py-2 text-foreground"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <CalendarDays aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate">
          <span className="underline underline-offset-2">{bareUrl(url)}</span>
          {detail ? `, ${detail}` : null}
        </span>
      </div>
    </div>
  );
}

export class BookingLinkNode extends DecoratorNode<ReactNode> {
  __url: string;
  __detail: string;

  static getType(): string {
    return "mail-booking-link";
  }

  static clone(node: BookingLinkNode): BookingLinkNode {
    return new BookingLinkNode(node.__url, node.__detail, node.__key);
  }

  constructor(url: string, detail: string, key?: NodeKey) {
    super(key);
    this.__url = url;
    this.__detail = detail;
  }

  static importJSON(json: SerializedBookingLinkNode): BookingLinkNode {
    return $createBookingLinkNode(json.url, json.detail);
  }

  exportJSON(): SerializedBookingLinkNode {
    return { type: "mail-booking-link", version: 1, url: this.__url, detail: this.__detail };
  }

  /** A paragraph with a real link: "moduo.app/b/northwind/rebrand, 1 hour, next 2 weeks". */
  exportDOM(): DOMExportOutput {
    const p = document.createElement("p");
    const a = document.createElement("a");
    a.setAttribute("href", this.__url);
    a.textContent = bareUrl(this.__url);
    p.append(a);
    if (this.__detail) p.append(document.createTextNode(`, ${this.__detail}`));
    return { element: p };
  }

  createDOM(): HTMLElement {
    const div = document.createElement("div");
    div.contentEditable = "false";
    return div;
  }

  updateDOM(): boolean {
    return false;
  }

  isInline(): boolean {
    return false;
  }

  getTextContent(): string {
    return `${bareUrl(this.__url)}${this.__detail ? `, ${this.__detail}` : ""}`;
  }

  getUrl(): string {
    return this.getLatest().__url;
  }

  decorate(): ReactNode {
    return <BookingLinkView url={this.__url} detail={this.__detail} />;
  }
}

export function $createBookingLinkNode(url: string, detail: string): BookingLinkNode {
  return $applyNodeReplacement(new BookingLinkNode(url, detail));
}

export function $isBookingLinkNode(node: LexicalNode | null | undefined): node is BookingLinkNode {
  return node instanceof BookingLinkNode;
}

/** Classes the blank node adds, for tests. */
export const BLANK_CLASS = (state: BlankState) => cn(BLANK_CLASSES[state]);
