// Connective-tissue spine — the inline `@` / `/` / `#` menu (CT-4; the
// grammar since RF-1, spine/grammar.ts).
//
// Typing a sigil at a word start opens a menu (the caret detection is the
// grammar's one tokenizer, so `C#`, `and/or` and an email's `@` stay text):
// - `@` mentions: people first (when the host can notify them), then projects,
//   then things; picking a thing inserts a Reference and writes a `mentions`
//   link from the surface's own entity;
// - `/` runs commands: the date commands first (`/today`, `/tomorrow`,
//   `/next week`, `/date` → a date chip), then things to insert, then
//   "New task “…”" where the host can create one;
// - `#` links a tag (a link in prose; it never changes the item's tags).
// A reference inserted in running text is a chip; alone on its line it is a
// card (where the surface allows cards); "Show as" follows the insert.
// Selection funnels through the pure `resolveMention` + `executeMention`.
// A host can add its own entries (`candidatesFor`: capture's people, teams and
// commands, TV-U14) and carry out a pick itself (`onPick`: capture turns a
// person into an assignee token, a project into the destination).
// Tokens-only (DESIGN_RULES).

import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  type RangeSelection,
} from "lexical";
import { CalendarDays, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { DiAvatar, PersonAvatar, TeamMark } from "@/components/ui/avatar";
import { Calendar } from "@/components/ui/calendar";
import { Eyebrow } from "@/components/ui/eyebrow";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import type { EntityRef } from "@/lib/entity-links";
import type { ModuoRuntime } from "@/lib/runtime.types";

import { dateCommandDay, isoDay, triggerAt } from "../grammar";
import { useMentionSearch } from "../hooks/use-mention-search";
import { resolveEntityIcon } from "../icon-map";
import { type MentionCandidate, type MentionTrigger, resolveMention } from "../mention";
import { executeMention, type MentionContext, type MentionInsert } from "../mention-actions";
import { $createDateNode } from "../references/date-node";
import { canShowAsCard, referenceKind } from "../references/kinds";
import { $createReferenceNode, markJustInserted } from "../references/reference-node";
import type { ReferenceDisplay } from "../references/types";
import { mentionCandidateKey } from "../ui/mention-picker";
import { closeOnOutsidePointer, registerMenuKeys } from "./menu-keys";

type MentionMenuState = {
  query: string;
  nodeKey: NodeKey;
  startOffset: number;
  endOffset: number;
  /** Where the menu sits: below the caret (`top`) or above it (`bottom`). */
  place: MenuPlace;
  /** The caret's line, where `/date`'s calendar anchors. */
  caretTop: number;
  caretBottom: number;
  /** At the caret (the window keeps a minimum-width menu inside it). */
  left: number;
  /** The menu stays between these: its host dialog's edges, else the window's. */
  floor: number;
  right: number;
};

export type MentionMenuPluginProps = {
  workspaceId: string | null;
  runtime: ModuoRuntime | null;
  /** The text surface's own entity (the link's source end). `null` = an
   * insert-only surface with no persistable source (e.g. an unsent email
   * compose draft): the chip is inserted and deep-links, but no `entity_link`
   * is written (there is nothing to link *from* yet). */
  source: EntityRef | null;
  /** The source's registry label/icon (seeds the registry on link). */
  sourceLabel?: string;
  sourceIcon?: string | null;
  currentUserId?: string | null;
  /** Host seam for the person-mention activity row (CT-5 wires the real op). */
  onMentionPerson?: (memberId: string, label: string) => Promise<void> | void;
  /** `@` = workspace people ONLY (the Notes grammar, Wave-3 AC5) — entities
   * leave the picker; they ride the `/` nouns instead. */
  peopleOnly?: boolean;
  /** The character that opens the menu (default `@`). */
  triggerChar?: "@" | "/" | "#";
  /** Relation semantics: `mention` (→ `mentions`), `ref` (→ `references`),
   * `tag` (a `#tag` link). Defaults to `mention`. */
  trigger?: MentionTrigger;
  /**
   * Store the picked item's title in the document (default true: Notes and
   * email compose, whose readers need the words). Privacy-first surfaces (task
   * descriptions) pass false: the document then holds only `{type, id}`.
   */
  storeLabel?: boolean;
  /** A reference alone on its line becomes a card (RF-1 surfaces). */
  cards?: boolean;
  /** Offer "Show as: Link · Chip · Card" right after inserting. */
  showAs?: boolean;
  /** Offer projects among the things (`@` and `/` in prose). */
  includeProjects?: boolean;
  /** `/` lists the date commands first and inserts date chips (33a). */
  dateCommands?: boolean;
  /** `/` creates too ("New task “…”"): the host's create, returning the new item. */
  onCreateEntity?: (entityType: string, label: string) => Promise<MentionInsert | null>;
  /** The type `/` creates (default "task"). */
  createType?: string;
  /**
   * The host's say on what the menu lists: it gets the query and the menu's
   * own candidates (and whether they're still loading) and returns the list to
   * show, adding its own entries (people, teams, commands) or dropping some.
   */
  candidatesFor?: (
    query: string,
    candidates: MentionCandidate[],
    loading: boolean,
  ) => MentionCandidate[];
  /**
   * Carry out a pick instead of the menu. Decide at once: return null to let
   * the menu do its usual thing, or the edit to make, which runs inside the
   * editor update (call `removeQuery` to take the typed `@word` out, `insert`
   * to put nodes at the caret). The decision can't wait for the update: a pick
   * by key runs inside a command, where an update only runs after it.
   */
  onPick?: (candidate: MentionCandidate) => ((api: MenuPickApi) => void) | null;
  /** Told when the menu shows or hides (a host that handles Esc itself). */
  onMenuChange?: (open: boolean) => void;
};

/** What a host's pick can do to the editor (inside the update). */
export type MenuPickApi = {
  removeQuery: () => void;
  insert: (nodes: LexicalNode[]) => void;
};

const MENU_MIN_WIDTH = 240;
/** How far inside a host dialog's edge the menu stays. */
const DIALOG_INSET = 8;
const MENU_MAX_HEIGHT = 320;
/** The menu's gap from the caret, and from the window's edges. */
const MENU_GAP = 8;
const MENU_MARGIN = 12;

/**
 * Where the menu goes (fixed): `top` below the caret when a full-height menu
 * fits there; else above it, by its `bottom` edge, so a short menu sits right
 * on the caret instead of a full menu's height away; else on the roomier side.
 * `maxHeight` only when that side is shorter than the menu's own cap.
 */
export type MenuPlace =
  { top: number; maxHeight?: number } | { bottom: number; maxHeight?: number };

export function placeMenu(caret: { top: number; bottom: number }, windowHeight: number): MenuPlace {
  const below = windowHeight - MENU_MARGIN - (caret.bottom + MENU_GAP);
  const above = caret.top - MENU_GAP - MENU_MARGIN;
  const cap = (room: number) =>
    room < MENU_MAX_HEIGHT ? { maxHeight: Math.max(0, Math.floor(room)) } : {};
  if (below >= MENU_MAX_HEIGHT || below >= above) {
    return { top: caret.bottom + MENU_GAP, ...cap(below) };
  }
  return { bottom: windowHeight - caret.top + MENU_GAP, ...cap(above) };
}

function resolveMentionMenuState(
  editor: LexicalEditor,
  triggerChar: "@" | "/" | "#",
): MentionMenuState | null {
  return editor.getEditorState().read(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection) || !selection.isCollapsed()) return null;

    const anchor = selection.anchor;
    if (anchor.type !== "text") return null;

    const node = anchor.getNode();
    if (!$isTextNode(node) || !node.isSimpleText()) return null;

    const textBefore = node.getTextContent().slice(0, anchor.offset);
    // The grammar's one tokenizer: a sigil at a word start, the word since.
    const found = triggerAt(textBefore, [triggerChar]);
    if (!found) return null;

    const domSelection = window.getSelection();
    if (!domSelection || domSelection.rangeCount === 0) return null;

    const range = domSelection.getRangeAt(0).cloneRange();
    range.collapse(true);
    const rect = range.getBoundingClientRect();
    const margin = MENU_MARGIN;
    const place = placeMenu(rect, window.innerHeight);
    const maxLeft = Math.max(margin, window.innerWidth - MENU_MIN_WIDTH - margin);
    const left = Math.max(margin, Math.min(rect.left, maxLeft));
    // Inside a dialog (the capture), the menu keeps within the dialog's edges.
    const host = editor.getRootElement()?.closest('[role="dialog"]')?.getBoundingClientRect();
    const floor = host ? Math.max(margin, host.left + DIALOG_INSET) : margin;
    const right = host
      ? Math.min(window.innerWidth - margin, host.right - DIALOG_INSET)
      : window.innerWidth - margin;

    return {
      query: found.query,
      nodeKey: node.getKey(),
      startOffset: found.start,
      endOffset: anchor.offset,
      place,
      caretTop: rect.top,
      caretBottom: rect.bottom,
      left,
      floor,
      right,
    };
  });
}

/**
 * The menu's left edge: at the caret, pulled left so all of it (`width`)
 * stays inside `right`, but never past `floor`.
 */
export function menuLeftWithin(caret: number, width: number, floor: number, right: number): number {
  return Math.max(floor, Math.min(caret, right - width));
}

function removeMentionToken(menu: MentionMenuState): void {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return;
  const node = $getNodeByKey(menu.nodeKey);
  if (!$isTextNode(node)) return;
  const text = node.getTextContent();
  if (menu.startOffset < 0 || menu.endOffset > text.length || menu.startOffset >= menu.endOffset) {
    return;
  }
  node.spliceText(menu.startOffset, menu.endOffset - menu.startOffset, "", false);
  selection.setTextNodeRange(node, menu.startOffset, node, menu.startOffset);
}

/**
 * Is the caret's paragraph otherwise empty (a reference there sits alone on
 * its line)? Only blank text counts as empty: a reference or a date chip on the
 * line has no text of its own but is something.
 */
function $caretLineIsEmpty(): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return false;
  const block = selection.anchor.getNode().getTopLevelElement();
  if (!block || !$isParagraphNode(block)) return false;
  return block
    .getChildren()
    .every((child) => $isTextNode(child) && child.getTextContent().trim() === "");
}

/**
 * Insert a reference at the selection: a card alone on its line (then a fresh
 * line to keep writing on), else a chip and a space. Returns the node's key.
 */
function $insertReference(
  ref: EntityRef,
  label: string,
  icon: string | null,
  opts: { storeLabel: boolean; cards: boolean },
): NodeKey | null {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return null;
  const kind = referenceKind(ref.type);
  const display: ReferenceDisplay =
    opts.cards && canShowAsCard(kind) && $caretLineIsEmpty() ? "card" : "chip";
  const node = $createReferenceNode({
    entityType: ref.type,
    entityId: ref.id,
    // A privacy-first surface stores neither the title nor the item's icon
    // (a note's emoji says as much as its title).
    label: opts.storeLabel ? label : "",
    icon: opts.storeLabel ? icon : null,
    display,
  });
  if (display === "card") {
    const block = selection.anchor.getNode().getTopLevelElement();
    selection.insertNodes([node]);
    const next = $createParagraphNode();
    (block ?? node.getTopLevelElementOrThrow()).insertAfter(next);
    next.select();
  } else {
    selection.insertNodes([node, $createTextNode(" ")]);
  }
  return node.getKey();
}

/** Put a selection saved before an async step back, or the end of the document. */
function $restoreSelection(saved: RangeSelection | null): void {
  if (saved) {
    const anchor = $getNodeByKey(saved.anchor.key);
    const focus = $getNodeByKey(saved.focus.key);
    if (anchor?.isAttached() && focus?.isAttached()) {
      $setSelection(saved.clone());
      return;
    }
  }
  $getRoot().selectEnd();
}

export function MentionMenuPlugin({
  workspaceId,
  runtime,
  source,
  sourceLabel,
  sourceIcon,
  currentUserId,
  onMentionPerson,
  peopleOnly = false,
  triggerChar = "@",
  trigger = "mention",
  storeLabel = true,
  cards = false,
  showAs = false,
  includeProjects = false,
  dateCommands = false,
  onCreateEntity,
  createType = "task",
  candidatesFor,
  onPick,
  onMenuChange,
}: MentionMenuPluginProps) {
  const [editor] = useLexicalComposerContext();
  const [menu, setMenu] = useState<MentionMenuState | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  // `/date` opens a calendar where the menu was; the pick goes where the caret was.
  const [datePicker, setDatePicker] = useState<{
    top: number;
    bottom: number;
    left: number;
  } | null>(null);
  const pickerSelection = useRef<RangeSelection | null>(null);
  // The drawn menu's width, so it can keep inside its dialog (it grows with
  // its longest entry).
  const menuBoxRef = useRef<HTMLDivElement>(null);
  const [menuWidth, setMenuWidth] = useState(MENU_MIN_WIDTH);
  useLayoutEffect(() => {
    const width = menuBoxRef.current?.offsetWidth;
    if (width && width !== menuWidth) setMenuWidth(width);
  });

  const {
    setQuery,
    candidates: found,
    loading,
  } = useMentionSearch({
    runtime,
    workspaceId,
    trigger,
    currentUserId,
    // People ride the `@` trigger only, and only once a host wires the
    // person-notification seam (CT-5); a `/` menu is commands and things.
    includePeople: trigger === "mention" && Boolean(onMentionPerson),
    includeEntities: !peopleOnly,
    includeProjects: includeProjects && !peopleOnly,
    dateCommands: dateCommands && trigger === "ref",
    createType: onCreateEntity ? createType : null,
    canCreate: Boolean(onCreateEntity) && trigger === "ref",
    // `/task Order frames` creates; `/` in a sentence never does.
    createNoun: true,
    enabled: menu !== null,
  });

  const candidates = candidatesFor ? candidatesFor(menu?.query ?? "", found, loading) : found;

  // Nothing to offer for a few words after a `/` is ordinary prose: no menu
  // shows, and no key (Esc included) is taken from the editor.
  const hidden = !menu || (menu.query.includes(" ") && !loading && candidates.length === 0);

  const onMenuChangeRef = useRef(onMenuChange);
  const onPickRef = useRef(onPick);
  useEffect(() => {
    onMenuChangeRef.current = onMenuChange;
    onPickRef.current = onPick;
  });
  useEffect(() => {
    onMenuChangeRef.current?.(!hidden);
  }, [hidden]);
  useEffect(() => () => onMenuChangeRef.current?.(false), []);

  const menuRef = useRef<MentionMenuState | null>(null);
  const candidatesRef = useRef<MentionCandidate[]>([]);
  const selectedIndexRef = useRef(0);
  const hiddenRef = useRef(true);
  useEffect(() => {
    menuRef.current = menu;
    candidatesRef.current = candidates;
    selectedIndexRef.current = selectedIndex;
    hiddenRef.current = hidden;
  });

  // Drive the search off the caret query.
  useEffect(() => {
    setQuery(menu?.query ?? "");
  }, [menu?.query, setQuery]);

  // Keep the selection in range as the candidate list changes.
  useEffect(() => {
    setSelectedIndex((current) => Math.min(current, Math.max(0, candidates.length - 1)));
  }, [candidates.length]);

  const insertOpts = { storeLabel, cards };

  const insertDay = (day: string) => {
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      selection.insertNodes([$createDateNode(day), $createTextNode(" ")]);
    });
  };

  const commit = (candidate: MentionCandidate) => {
    const activeMenu = menuRef.current;
    if (!activeMenu) return;
    // The host carries it out (capture), if it wants to.
    const hostEdit = onPickRef.current?.(candidate) ?? null;
    if (hostEdit) {
      editor.focus();
      editor.update(() =>
        hostEdit({
          removeQuery: () => removeMentionToken(activeMenu),
          insert: (nodes) => {
            const selection = $getSelection();
            if ($isRangeSelection(selection)) selection.insertNodes(nodes);
          },
        }),
      );
      setMenu(null);
      return;
    }
    if (!runtime || !workspaceId) return;
    const resolution = resolveMention({ trigger, candidate });
    // A team or a host's own entry that no host took: nothing to do.
    if (resolution.action === "host") {
      setMenu(null);
      return;
    }

    // `/date` asks for the day first: keep the caret, open the calendar.
    if (resolution.action === "insert-date" && resolution.command === "date") {
      editor.update(() => {
        removeMentionToken(activeMenu);
        const selection = $getSelection();
        pickerSelection.current = $isRangeSelection(selection) ? selection.clone() : null;
      });
      setDatePicker({
        top: activeMenu.caretTop,
        bottom: activeMenu.caretBottom,
        left: activeMenu.left,
      });
      setMenu(null);
      return;
    }

    // "New task “…”": create it, then insert it where the token was.
    if (resolution.action === "create-and-link") {
      let saved: RangeSelection | null = null;
      editor.update(() => {
        removeMentionToken(activeMenu);
        const selection = $getSelection();
        saved = $isRangeSelection(selection) ? selection.clone() : null;
      });
      setMenu(null);
      if (!source) return;
      const ctx: MentionContext = {
        workspaceId,
        source,
        sourceLabel,
        sourceIcon: sourceIcon ?? null,
        onCreateEntity,
      };
      void executeMention(runtime, ctx, resolution)
        .then((created) => {
          if (!created) return;
          editor.update(() => {
            $restoreSelection(saved);
            const key = $insertReference(created.ref, created.label, created.icon, insertOpts);
            if (key && showAs) markJustInserted(editor, key);
          });
        })
        .catch(() => toast.error("Couldn’t create that."));
      return;
    }

    // An entity is inserted at once; a person's name goes in as text; a date
    // command and a tag are text-like nodes. Then the write reconciles.
    editor.focus();
    let insertedKey: NodeKey | null = null;
    editor.update(() => {
      removeMentionToken(activeMenu);
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      if (resolution.action === "link") {
        insertedKey = $insertReference(
          resolution.target,
          resolution.label,
          resolution.icon,
          insertOpts,
        );
      } else if (resolution.action === "notify-person") {
        selection.insertNodes([$createTextNode(`${triggerChar}${resolution.label} `)]);
      } else if (resolution.action === "insert-date") {
        const day = dateCommandDay(resolution.command);
        if (day) selection.insertNodes([$createDateNode(day), $createTextNode(" ")]);
      } else if (resolution.action === "insert-tag") {
        const nodes: LexicalNode[] = [
          $createReferenceNode({
            entityType: "tag",
            entityId: resolution.tagId,
            label: storeLabel ? resolution.label : "",
            display: "link",
          }),
          $createTextNode(" "),
        ];
        selection.insertNodes(nodes);
      }
    });
    if (insertedKey && showAs) markJustInserted(editor, insertedKey);
    setMenu(null);

    // The write just RECONCILES the optimistic insert above (never a
    // `create-and-link` — handled above). Skip it when there's nothing to
    // write against: a `link` with no `source` (insert-only surface), a
    // `notify-person` with no host seam, or a date / tag (text, no link).
    const needsWrite =
      resolution.action === "notify-person"
        ? Boolean(onMentionPerson)
        : resolution.action === "link"
          ? Boolean(source)
          : false;
    if (!needsWrite) return;

    const ctx: MentionContext = {
      // `source` is non-null on the `link` path here (needsWrite gated it); the
      // fallback only ever backs a `notify-person`, which reads onMentionPerson.
      workspaceId,
      source: source ?? { type: "", id: "" },
      sourceLabel,
      sourceIcon: sourceIcon ?? null,
      onMentionPerson,
    };
    const failCopy =
      resolution.action === "notify-person" ? "Couldn't send that mention." : "Couldn't link that.";
    void executeMention(runtime, ctx, resolution).catch(() => {
      toast.error(failCopy, {
        action: { label: "Retry", onClick: () => void executeMention(runtime, ctx, resolution) },
      });
    });
  };

  // The keyboard handler is registered once; route through a ref so Enter always
  // calls the latest `commit` (fresh runtime / workspace / context), not a stale
  // first-render closure.
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });

  // ── caret detection ─────────────────────────────────────────────────────────
  // A people-only surface with no person handler has NOTHING to offer — never
  // open a menu that can only say "No matches".
  const canOffer = !peopleOnly || Boolean(onMentionPerson);
  useEffect(() => {
    if (!canOffer) {
      setMenu(null);
      return;
    }
    return editor.registerUpdateListener(() => {
      if (typeof window === "undefined") return;
      setMenu(resolveMentionMenuState(editor, triggerChar));
    });
  }, [editor, canOffer, triggerChar]);

  // Fresh query → fresh highlight (never a stale mid-list selection).
  useEffect(() => {
    setSelectedIndex(0);
  }, [menu?.query]);

  // ── keyboard + dismissal: the one caret-menu regime (spine/editor/menu-keys) ─
  useEffect(
    () =>
      registerMenuKeys(editor, {
        isOpen: () => menuRef.current !== null && !hiddenRef.current,
        count: () => candidatesRef.current.length,
        index: () => selectedIndexRef.current,
        setIndex: setSelectedIndex,
        pick: (index) => {
          const candidate = candidatesRef.current[index];
          if (candidate) commitRef.current(candidate);
        },
        close: () => setMenu(null),
      }),
    [editor],
  );
  useEffect(() => {
    if (hidden) return;
    return closeOnOutsidePointer(
      (target) => menuBoxRef.current?.contains(target) ?? false,
      () => setMenu(null),
    );
  }, [hidden]);

  // `/date`'s calendar: the Popover primitive (the one floating surface, Esc
  // and outside clicks close it), anchored where the menu was.
  const closePicker = () => {
    setDatePicker(null);
    pickerSelection.current = null;
    editor.focus();
  };

  if (datePicker) {
    return (
      <Popover
        open
        onOpenChange={(open) => {
          if (!open) closePicker();
        }}
      >
        <PopoverAnchor asChild>
          {/* The caret's line: the calendar opens under it, or over it
              when there's no room below (a composer at the window's foot). */}
          <span
            aria-hidden
            className="pointer-events-none fixed w-0"
            style={{
              top: datePicker.top,
              left: datePicker.left,
              height: Math.max(0, datePicker.bottom - datePicker.top),
            }}
          />
        </PopoverAnchor>
        <PopoverContent
          align="start"
          side="bottom"
          sideOffset={MENU_GAP}
          className="w-auto p-0"
          aria-label="Pick a date"
        >
          <Calendar
            mode="single"
            autoFocus
            onSelect={(date: Date | undefined) => {
              if (!date) return;
              const day = isoDay(date);
              const saved = pickerSelection.current;
              setDatePicker(null);
              pickerSelection.current = null;
              editor.focus();
              editor.update(() => {
                $restoreSelection(saved);
              });
              insertDay(day);
            }}
          />
        </PopoverContent>
      </Popover>
    );
  }

  if (!menu || hidden) return null;

  return createPortal(
    <div
      // Above a dialog (the capture), and clickable while a modal dialog has
      // turned pointer events off on <body> (TV-U14).
      className="pointer-events-auto fixed z-[var(--z-popover)] max-h-80 min-w-60 overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
      ref={menuBoxRef}
      style={{
        ...menu.place,
        left: menuLeftWithin(menu.left, menuWidth, menu.floor, menu.right),
      }}
      role="listbox"
      aria-label={trigger === "tag" ? "Link a tag" : trigger === "ref" ? "Insert" : "Mention"}
    >
      {loading && candidates.length === 0 ? (
        <p className="px-2 py-3 text-sm text-muted-foreground">Searching…</p>
      ) : candidates.length === 0 ? (
        <p className="px-2 py-3 text-sm text-muted-foreground">
          {trigger === "mention" && peopleOnly
            ? "No workspace member by that name. @ mentions people in this workspace."
            : "No matches."}
        </p>
      ) : (
        candidates.map((candidate, index) => {
          const isSelected = index === selectedIndex;
          return (
            <button
              key={mentionCandidateKey(candidate)}
              type="button"
              role="option"
              aria-selected={isSelected}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-(--motion-fade) ease-(--ease-out) ${
                isSelected ? "bg-accent text-foreground" : "text-foreground hover:bg-accent"
              }`}
              onMouseEnter={() => setSelectedIndex(index)}
              onMouseDown={(event) => {
                event.preventDefault();
                commit(candidate);
              }}
            >
              <CandidateIcon candidate={candidate} />
              <span className="min-w-0 flex-1 truncate">
                {candidate.kind === "tag"
                  ? `#${candidate.label}`
                  : candidate.kind === "create"
                    ? `New ${candidate.entityType} “${candidate.label}”`
                    : candidate.label}
              </span>
              {candidate.kind === "action" && candidate.hint ? (
                <span className="shrink-0 text-muted-foreground">{candidate.hint}</span>
              ) : null}
              {candidate.kind === "person" ? (
                <Eyebrow className="shrink-0" tone="tag">
                  person
                </Eyebrow>
              ) : null}
              {candidate.kind === "team" ? (
                <Eyebrow className="shrink-0" tone="tag">
                  team
                </Eyebrow>
              ) : null}
            </button>
          );
        })
      )}
    </div>,
    document.body,
  );
}

function CandidateIcon({ candidate }: { candidate: MentionCandidate }) {
  if (candidate.kind === "person") {
    // Round, with their photo when set (MOD-96), else two initials on their
    // colour (call 43): the same avatar as everywhere else they appear.
    return (
      <PersonAvatar
        name={candidate.name ?? candidate.label}
        id={candidate.memberId}
        src={candidate.avatarUrl}
      />
    );
  }
  if (candidate.kind === "team") {
    return (
      <TeamMark
        name={candidate.label}
        id={candidate.teamId}
        letters={candidate.letters}
        color={candidate.color}
      />
    );
  }
  if (candidate.kind === "action" && candidate.agent) {
    return (
      <DiAvatar
        name={candidate.label}
        personId={candidate.agent.personId}
        agent={candidate.agent}
      />
    );
  }
  if (candidate.kind === "action") {
    const Own = candidate.icon ?? Plus;
    return <Own className="size-icon-sm shrink-0 text-muted-foreground" aria-hidden />;
  }
  if (candidate.kind === "tag") {
    return (
      <span
        data-label={candidate.color ?? "gray"}
        className="tag-dot size-2 shrink-0 rounded-full"
        aria-hidden
      />
    );
  }
  const Icon =
    candidate.kind === "entity"
      ? resolveEntityIcon(candidate.ref.type, candidate.icon)
      : candidate.kind === "command"
        ? CalendarDays
        : Plus;
  return <Icon className="size-icon-sm shrink-0 text-muted-foreground" aria-hidden />;
}
