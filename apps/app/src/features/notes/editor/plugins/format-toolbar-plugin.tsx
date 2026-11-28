/**
 * FormatToolbarPlugin (DF-13) — the minimal floating selection toolbar:
 * Bold · Italic · Strikethrough · Code over any non-collapsed text selection.
 *
 * Same portal posture as the task-line hover pill: fixed-positioned into
 * document.body (NEVER into Lexical-owned DOM — the mutation observer reclaims
 * foreign children, see gotchas §Lexical), positioned off the native selection
 * rect and clamped to the viewport (flips below a near-top selection), and
 * dismissed on any scroll so stale coordinates can't invite a mis-click. Buttons
 * act on pointerdown with preventDefault so the editor keeps focus + selection.
 *
 * Full keyboard path: every format has a shortcut, so the bar is a mouse-first
 * discoverability aid, never the only way in. ⌘B/⌘I/⌘U are Lexical rich-text
 * core; this plugin adds ⌘⇧S (strikethrough), ⌘E (inline code) and ⌘⌥M
 * (comment), the ones the core doesn't bind. The tooltips advertise all of
 * them. ⌥F10 moves focus into the bar (← → walk it, Esc goes back to the text).
 */

import { $isCodeNode } from "@lexical/code";
import { INSERT_ORDERED_LIST_COMMAND, INSERT_UNORDERED_LIST_COMMAND } from "@lexical/list";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createHeadingNode, $createQuoteNode } from "@lexical/rich-text";
import { $setBlocksType } from "@lexical/selection";
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  BLUR_COMMAND,
  COMMAND_PRIORITY_LOW,
  FORMAT_TEXT_COMMAND,
  KEY_DOWN_COMMAND,
  KEY_MODIFIER_COMMAND,
  type LexicalNode,
  type RangeSelection,
  SELECTION_CHANGE_COMMAND,
  type TextFormatType,
} from "lexical";
import {
  Bold,
  Code,
  Heading2,
  Italic,
  Link2,
  List,
  ListOrdered,
  MessageSquarePlus,
  Quote,
  Strikethrough,
} from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { IconButton } from "@/components/ui/icon-button";
import { FLOATING_SURFACE } from "@/components/ui/surface";
import { cn } from "@/lib/utils";

import { ADD_COMMENT_COMMAND } from "./comment-marks-plugin";
import { OPEN_LINK_DIALOG_COMMAND } from "./link-dialog-plugin";

type Formats = { bold: boolean; italic: boolean; strikethrough: boolean; code: boolean };
type ToolbarState = { top: number; left: number; below: boolean; formats: Formats };

const TOOLBAR_OFFSET = 8;
/** Selections nearer than this to the viewport top flip the bar below them. */
const FLIP_THRESHOLD = 48;
/** ~half the bar's width — the horizontal viewport clamp margin. */
const EDGE_MARGIN = 72;

const ACTIONS: Array<{
  format: TextFormatType & keyof Formats;
  label: string;
  icon: typeof Bold;
}> = [
  { format: "bold", label: "Bold ⌘B", icon: Bold },
  { format: "italic", label: "Italic ⌘I", icon: Italic },
  { format: "strikethrough", label: "Strikethrough ⌘⇧S", icon: Strikethrough },
  { format: "code", label: "Code ⌘E", icon: Code },
];

/**
 * The keyboard path (DF-13): every toolbar format also has a shortcut, so a
 * keyboard-only user never needs to reach the mouse-first bar. Bold/Italic ride
 * Lexical rich-text core (⌘B/⌘I); these add the two the core doesn't bind, on
 * the Notion conventions (⌘⇧S strikethrough, ⌘E inline code). `preventDefault`
 * suppresses the browser's ⌘S/⌘⇧S save prompt.
 */
const SHORTCUTS: Array<{
  format: TextFormatType;
  needsShift: boolean;
  key: string;
}> = [
  { format: "strikethrough", needsShift: true, key: "s" },
  { format: "code", needsShift: false, key: "e" },
];

function sameState(a: ToolbarState, b: ToolbarState): boolean {
  return (
    a.top === b.top &&
    a.left === b.left &&
    a.below === b.below &&
    a.formats.bold === b.formats.bold &&
    a.formats.italic === b.formats.italic &&
    a.formats.strikethrough === b.formats.strikethrough &&
    a.formats.code === b.formats.code
  );
}

/** Walk to the nearest CodeNode ancestor — inline formats don't render there. */
function inCodeBlock(node: LexicalNode | null): boolean {
  let cur = node;
  while (cur) {
    if ($isCodeNode(cur)) return true;
    cur = cur.getParent();
  }
  return false;
}

/** The block buttons a surface can add (Mail v4's composer: lists, quote, heading). */
const BLOCKS = [
  { id: "ul", label: "Bulleted list", icon: List },
  { id: "ol", label: "Numbered list", icon: ListOrdered },
  { id: "quote", label: "Quote", icon: Quote },
  { id: "h2", label: "Heading", icon: Heading2 },
] as const;

export function FormatToolbarPlugin({
  editable,
  link = false,
  comment = false,
  titleLine = true,
  formats,
  blocks = false,
  skip,
}: {
  editable: boolean;
  /** Show "Link ⌘K" (the link dialog is mounted, NR-4). */
  link?: boolean;
  /** Show "Comment" (anchored threads, NR-8). */
  comment?: boolean;
  /** The first line is a title that takes no formatting (a note's name). Off for
   *  surfaces whose first line is ordinary text (Mail v4's composer, "Hi Ana,"). */
  titleLine?: boolean;
  /** Which inline formats show, in order (default: all four). */
  formats?: ReadonlyArray<TextFormatType & keyof Formats>;
  /** Add the block buttons: bulleted and numbered list, quote and heading. */
  blocks?: boolean;
  /** Runs inside the editor read: true keeps the bar away from this selection (Mail
   *  v4: a template blank Tab selected, to be typed over, not formatted). */
  skip?: (selection: RangeSelection) => boolean;
}) {
  const [editor] = useLexicalComposerContext();
  const [state, setState] = useState<ToolbarState | null>(null);
  /** The mouse is down in the editor: a selection is still being made. */
  const selectingRef = useRef(false);
  const barRef = useRef<HTMLDivElement>(null);
  const commentRef = useRef(comment);
  const titleLineRef = useRef(titleLine);
  const skipRef = useRef(skip);
  useEffect(() => {
    commentRef.current = comment;
    titleLineRef.current = titleLine;
    skipRef.current = skip;
  });

  const recompute = useCallback(() => {
    if (selectingRef.current) {
      setState(null);
      return;
    }
    editor.getEditorState().read(() => {
      const selection = $getSelection();
      if (
        !$isRangeSelection(selection) ||
        selection.isCollapsed() ||
        selection.getTextContent() === ""
      ) {
        setState(null);
        return;
      }
      if (skipRef.current?.(selection)) {
        setState(null);
        return;
      }
      // The title line takes no formatting (it is the note's name).
      const root = $getRoot();
      const first = root.getFirstChild();
      if (
        titleLineRef.current &&
        first &&
        selection.anchor.getNode().getTopLevelElement()?.is(first) &&
        selection.focus.getNode().getTopLevelElement()?.is(first)
      ) {
        setState(null);
        return;
      }
      // Both endpoints: a selection dragged from a paragraph INTO a code block
      // (or vice versa) must not offer formats that apply invisibly there.
      if (inCodeBlock(selection.anchor.getNode()) || inCodeBlock(selection.focus.getNode())) {
        setState(null);
        return;
      }
      // Geometry comes from the NATIVE selection — it must live inside this
      // editor's root (a selection in another pane must not summon our bar).
      const rootEl = editor.getRootElement();
      const native = window.getSelection();
      if (!rootEl || !native || native.rangeCount === 0) {
        setState(null);
        return;
      }
      if (!rootEl.contains(native.anchorNode)) {
        setState(null);
        return;
      }
      const rect = native.getRangeAt(0).getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setState(null);
        return;
      }
      // Clamp so the bar never renders off-screen: flip below a near-top
      // selection, clamp the horizontal center within the viewport.
      const below = rect.top < FLIP_THRESHOLD;
      const left = Math.min(
        Math.max(rect.left + rect.width / 2, EDGE_MARGIN),
        window.innerWidth - EDGE_MARGIN,
      );
      const next: ToolbarState = {
        top: below ? rect.bottom + TOOLBAR_OFFSET : rect.top - TOOLBAR_OFFSET,
        left,
        below,
        formats: {
          bold: selection.hasFormat("bold"),
          italic: selection.hasFormat("italic"),
          strikethrough: selection.hasFormat("strikethrough"),
          code: selection.hasFormat("code"),
        },
      };
      // Bail on no-change so a held selection doesn't re-render the portal on
      // every unrelated editor update (remote collab edits land constantly).
      setState((prev) => (prev && sameState(prev, next) ? prev : next));
    });
  }, [editor]);

  useEffect(() => {
    if (!editable) {
      setState(null);
      return;
    }
    // SELECTION_CHANGE fires on pure caret/selection moves (which don't always
    // surface as an update-listener tick — verified live: the update listener
    // alone missed selection-only changes and the bar never appeared). The
    // update listener additionally keeps the pressed states live while typing
    // inside a held selection. `sameState` bails the redundant re-render.
    const offSelection = editor.registerCommand(
      SELECTION_CHANGE_COMMAND,
      () => {
        recompute();
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );
    const offUpdate = editor.registerUpdateListener(() => recompute());
    const offBlur = editor.registerCommand(
      BLUR_COMMAND,
      (event: FocusEvent) => {
        // Focus moving into the bar (⌥F10) keeps it up.
        if (barRef.current?.contains(event.relatedTarget as Node | null)) return false;
        setState(null);
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );
    // ⌥F10 (the toolbar key of every platform's text editors): into the bar.
    const offToolbarKey = editor.registerCommand(
      KEY_DOWN_COMMAND,
      (event: KeyboardEvent) => {
        if (event.key !== "F10" || !event.altKey || event.metaKey || event.ctrlKey) return false;
        const first = barRef.current?.querySelector<HTMLElement>("button");
        if (!first) return false;
        event.preventDefault();
        first.focus();
        return true;
      },
      COMMAND_PRIORITY_LOW,
    );
    // The keyboard path: strikethrough + inline code (the two formats Lexical
    // core doesn't bind). Works on any range selection, independent of whether
    // the mouse-first toolbar is showing.
    const offModifier = editor.registerCommand(
      KEY_MODIFIER_COMMAND,
      (event: KeyboardEvent) => {
        if (!(event.metaKey || event.ctrlKey)) return false;
        // ⌘⌥M: comment on the selection (Docs' key). `code` survives the
        // Option layer, which turns `key` into "µ" on a Mac.
        if (event.altKey && !event.shiftKey && event.code === "KeyM") {
          if (!commentRef.current) return false;
          const selection = $getSelection();
          if (!$isRangeSelection(selection) || selection.isCollapsed()) return false;
          event.preventDefault();
          editor.dispatchCommand(ADD_COMMENT_COMMAND, undefined);
          return true;
        }
        if (event.altKey) return false;
        const key = event.key.toLowerCase();
        for (const s of SHORTCUTS) {
          if (key === s.key && event.shiftKey === s.needsShift) {
            const selection = $getSelection();
            if (!$isRangeSelection(selection) || selection.isCollapsed()) return false;
            event.preventDefault();
            editor.dispatchCommand(FORMAT_TEXT_COMMAND, s.format);
            return true;
          }
        }
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );
    return () => {
      offSelection();
      offUpdate();
      offBlur();
      offToolbarKey();
      offModifier();
    };
  }, [editor, editable, recompute]);

  // Follow the selection on scroll/resize instead of vanishing for good (it
  // never came back). Installed only while the bar is up.
  const visible = state !== null;
  useEffect(() => {
    if (!visible) return;
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => recompute());
    };
    window.addEventListener("scroll", follow, { capture: true, passive: true });
    window.addEventListener("resize", follow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", follow, { capture: true });
      window.removeEventListener("resize", follow);
    };
  }, [visible, editor, recompute]);

  // Not while the mouse is still selecting: the bar popped up under the
  // pointer mid-drag. It shows on release.
  useEffect(() => {
    const onDown = () => {
      selectingRef.current = true;
      setState(null);
    };
    const onUp = () => {
      if (!selectingRef.current) return;
      selectingRef.current = false;
      requestAnimationFrame(() => recompute());
    };
    const unregister = editor.registerRootListener((root, prev) => {
      prev?.removeEventListener("pointerdown", onDown);
      root?.addEventListener("pointerdown", onDown);
    });
    document.addEventListener("pointerup", onUp);
    // A release outside the window never reaches us: the next key or focus
    // ends the selecting state, so keyboard selections still get the bar.
    const reset = () => {
      if (selectingRef.current) onUp();
    };
    document.addEventListener("keydown", reset, true);
    window.addEventListener("blur", reset);
    return () => {
      document.removeEventListener("keydown", reset, true);
      window.removeEventListener("blur", reset);
      unregister();
      editor.getRootElement()?.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerup", onUp);
    };
  }, [editor, recompute]);

  if (!editable || !state) return null;

  const applyBlock = (id: (typeof BLOCKS)[number]["id"]) => {
    if (id === "ul") editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
    else if (id === "ol") editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined);
    else
      editor.update(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return;
        $setBlocksType(selection, () =>
          id === "quote" ? $createQuoteNode() : $createHeadingNode("h2"),
        );
      });
  };

  // A toolbar is one tab stop walked with ← →; Esc hands focus back to the text.
  const onBarKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const buttons = [...(barRef.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape") {
      event.preventDefault();
      editor.focus();
    } else if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && at !== -1) {
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 1 : -1;
      buttons[(at + step + buttons.length) % buttons.length]?.focus();
    }
  };

  return createPortal(
    <div
      ref={barRef}
      className={cn(
        FLOATING_SURFACE,
        "fixed z-(--z-popover) flex -translate-x-1/2 items-center gap-0.5 p-0.5 shadow-lg",
        !state.below && "-translate-y-full",
      )}
      style={{ top: state.top, left: state.left }}
      role="toolbar"
      tabIndex={-1}
      aria-label="Text formatting"
      aria-orientation="horizontal"
      onKeyDown={onBarKeyDown}
      onBlur={(event) => {
        // Focus left the bar for somewhere other than the text: it goes.
        const to = event.relatedTarget as Node | null;
        if (barRef.current?.contains(to) || editor.getRootElement()?.contains(to)) return;
        setState(null);
      }}
    >
      {(formats ? ACTIONS.filter((a) => formats.includes(a.format)) : ACTIONS).map(
        ({ format, label, icon }) => {
          const active = state.formats[format];
          return (
            <IconButton
              key={format}
              icon={icon}
              label={label}
              aria-pressed={active}
              className={active ? "text-foreground" : "text-muted-foreground"}
              onPointerDown={(e) => {
                // Keep the editor's focus + selection through the click.
                e.preventDefault();
              }}
              onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, format)}
            />
          );
        },
      )}
      {link ? (
        <IconButton
          icon={Link2}
          label="Link ⌘K"
          className="text-muted-foreground"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => editor.dispatchCommand(OPEN_LINK_DIALOG_COMMAND, undefined)}
        />
      ) : null}
      {blocks
        ? BLOCKS.map(({ id, label, icon }) => (
            <IconButton
              key={id}
              icon={icon}
              label={label}
              className="text-muted-foreground"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => applyBlock(id)}
            />
          ))
        : null}
      {comment ? (
        <IconButton
          icon={MessageSquarePlus}
          label="Comment ⌘⌥M"
          className="text-muted-foreground"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => editor.dispatchCommand(ADD_COMMENT_COMMAND, undefined)}
        />
      ) : null}
    </div>,
    document.body,
  );
}
