// Set aside's page wired to the shell (specs/mail-v4.md §7, §11, call 51 b; #set-aside,
// #set-aside-row): the shell's list is the cards, its cursor the selected card. Only a
// selected card (a click or j, never before) turns on the bar's mode: Send & next ⌘↵,
// Skip j, Done e, Snooze s, More ▾, "1 of 3", Leave Esc. Send & next sends the card's
// reply with the undo-send toast and marks the email Done (65 a), so the shell's Done
// moves the cursor to the next card; on the last one the mode ends and the page reads
// "Nothing set aside".

import {
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  type BottomBarMode,
  itemActionRow,
  useBottomBarModeOwner,
} from "@/components/app/bottom-bar-mode";
import type { ItemActionId } from "@/lib/actions/item-actions";
import { isTypingTarget } from "@/lib/hotkeys/use-app-hotkeys";
import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import type { MailDensity } from "../engine/behavior";
import type { MailKeyId } from "../keys";
import { overlayOpen } from "../shell/overlay";
import { EMPTY_SELECTION, type MailSelection } from "../shell/selection";
import { actionKeyText, keyText } from "./keys-platform";
import { V4SetAsidePage } from "./set-aside-page";
import type { V4AsideSlot } from "./use-v4-aside";

type Act = (kind: "done" | "delete" | "unset_aside", ids: string[]) => Promise<unknown>;
type OnIntent = ((intent: MailKeyId, threadIds: string[]) => void) | undefined;

/** Skip (j) and k go round the cards: after the last, the first (G4). */
export function nextCard(ids: readonly string[], cursor: string | null, delta: 1 | -1) {
  if (ids.length === 0) return null;
  const i = cursor ? ids.indexOf(cursor) : -1;
  if (i < 0) return ids[delta > 0 ? 0 : ids.length - 1]!;
  return ids[(((i + delta) % ids.length) + ids.length) % ids.length]!;
}

/** The shell's cursor when it is one of the cards. */
const cardAt = (ids: readonly string[], cursor: string | null) =>
  cursor && ids.includes(cursor) ? cursor : null;

/** The ids the row draws from the one action list (SN-11), beside Send & next, Skip, Leave. */
export const SET_ASIDE_ROW_ACTIONS: readonly ItemActionId[] = [
  "done",
  "snooze",
  "set-aside",
  "make-task",
  "move",
  "delete",
];

/** The bar's mode row for the selected card (#set-aside-row); no "·" between (64 a). */
function asideMode(o: {
  cursor: string;
  status: string;
  mac: boolean;
  act: Act;
  onIntent: OnIntent;
  sendNext: () => void;
  skip: () => void;
  leave: () => void;
}): BottomBarMode {
  const one = [o.cursor];
  const intent = (id: MailKeyId) => () => o.onIntent?.(id, one);
  // One card's actions: names and keys from the one action list (SN-11).
  const row = (action: ItemActionId, run: () => void, opts: { id?: string; state?: string } = {}) =>
    itemActionRow("email", action, run, { ...opts, keyHint: (d) => actionKeyText(d, o.mac) });
  return {
    id: "mail:set-aside",
    label: "Set aside",
    actions: [
      {
        id: "send-next",
        label: "Send & next",
        keyHint: keyText("⌘↵", o.mac),
        run: o.sendNext,
        primary: true,
      },
      { id: "skip", label: "Skip", keyHint: keyText("j", o.mac), run: o.skip },
      row("done", () => void o.act("done", one)),
      row("snooze", intent("email.snooze")),
    ],
    more: [
      row("set-aside", () => void o.act("unset_aside", one), { id: "inbox", state: "on" }),
      row("make-task", intent("email.convert"), { id: "task" }),
      row("move", intent("email.move")),
      row("delete", () => void o.act("delete", one)),
    ],
    status: o.status,
    end: [{ id: "leave", label: "Leave", keyHint: "Esc", run: o.leave }],
  };
}

/** The page: cards (with each closed box's saved reply), skeletons, or the empty line. */
function asidePage(o: {
  slot: V4AsideSlot;
  rows: readonly MailThreadRow[];
  loading: boolean;
  cursor: string | null;
  nowMs: number;
  dense: boolean;
  focusCard: boolean;
  mac: boolean;
  onSelect: (id: string, intoBox: boolean) => void;
}): ReactNode {
  const { slot, cursor } = o;
  return (
    <V4SetAsidePage
      state={o.rows.length > 0 ? "cards" : o.loading ? "loading" : "empty"}
      cards={o.rows.map((row) => ({ row, draft: slot.draftFor(row) }))}
      cursor={cursor}
      nowMs={o.nowMs}
      dense={o.dense}
      composer={cursor ? slot.composer(cursor) : null}
      focusCard={o.focusCard}
      sendKey={keyText("⌘↵", o.mac)}
      onSelect={o.onSelect}
    />
  );
}

export function useSetAsidePage(a: {
  /** Mail v4 is on and the place is Set aside. */
  enabled: boolean;
  slot: V4AsideSlot | null;
  rows: readonly MailThreadRow[];
  loading: boolean;
  sel: MailSelection;
  setSel: Dispatch<SetStateAction<MailSelection>>;
  act: Act;
  onIntent?: OnIntent;
  density: MailDensity;
  nowMs: number;
  mac: boolean;
}): {
  page: ReactNode | null;
  /** Esc and Enter on the page (false: not handled here). */
  escape(): false | undefined;
  open(): false | undefined;
  /** j/k on the page: round the cards (false off the page). */
  step(delta: 1 | -1): false | undefined;
} {
  const on = a.enabled && !!a.slot;
  // Only set-aside rows: the shell's window keeps the last place's rows while it reads.
  const rows = a.rows.filter((r) => r.setAsideAtMs != null);
  const ids = rows.map((r) => r.threadId);
  const cursor = on ? cardAt(ids, a.sel.cursor) : null;
  const index = cursor ? ids.indexOf(cursor) : -1;
  // The caret goes into the next card's box after Send & next or a click on a box.
  const wantBox = useRef(false);
  const [boxFor, setBoxFor] = useState<string | null>(null);
  const lastSlot = useRef<V4AsideSlot | null>(null);
  const slot = a.slot;

  // The selected card's reply opens; none selected (or leaving the page) closes it.
  useEffect(() => {
    if (!on || !slot) {
      lastSlot.current?.leave();
      lastSlot.current = null;
      return;
    }
    lastSlot.current = slot;
    if (!cursor) {
      slot.leave();
      return;
    }
    const focus = wantBox.current;
    wantBox.current = false;
    setBoxFor(focus ? cursor : null);
    slot.open(cursor, focus);
    // `slot` is rebuilt every render; the card is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, cursor]);

  // The caret goes on only when the reply went (a blank or refused one stays put).
  const sendNext = () => {
    if (!slot) return;
    wantBox.current = true;
    void slot.sendNext().then((ok) => {
      if (!ok) wantBox.current = false;
    });
  };
  // The mode row's buttons read the latest cards and verbs when pressed.
  const live = useRef({ sendNext, ids, act: a.act, onIntent: a.onIntent });
  useEffect(() => {
    live.current = { sendNext, ids, act: a.act, onIntent: a.onIntent };
  });

  // ⌘↵ with the keyboard on the card (in the box the composer takes it).
  const modeOn = cursor !== null && a.sel.picked.length < 2;
  useEffect(() => {
    if (!modeOn) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key !== "Enter" || e.shiftKey) return;
      // Never behind an open dialog, menu or sheet (the keys sheet over a card, L1).
      if (e.defaultPrevented || isTypingTarget(e.target) || overlayOpen()) return;
      e.preventDefault();
      live.current.sendNext();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [modeOn]);

  const { setSel, mac } = a;
  const count = ids.length;
  const mode = useMemo<BottomBarMode | null>(
    () =>
      modeOn && cursor
        ? asideMode({
            cursor,
            status: `${index + 1} of ${count}`,
            mac,
            act: (kind, one) => live.current.act(kind, one),
            onIntent: (id, one) => live.current.onIntent?.(id, one),
            sendNext: () => live.current.sendNext(),
            skip: () => setSel((s) => ({ ...s, cursor: nextCard(live.current.ids, s.cursor, 1) })),
            leave: () => setSel(EMPTY_SELECTION),
          })
        : null,
    [modeOn, cursor, index, count, mac, setSel],
  );
  useBottomBarModeOwner(mode);

  const page =
    on && slot
      ? asidePage({
          slot,
          rows,
          loading: a.loading,
          cursor,
          nowMs: a.nowMs,
          dense: a.density === "dense",
          focusCard: boxFor !== cursor,
          mac,
          onSelect: (id, intoBox) => {
            if (id === cursor) {
              if (intoBox) slot.focusBox();
              return;
            }
            wantBox.current = intoBox;
            setSel({ ...EMPTY_SELECTION, cursor: id });
          },
        })
      : null;

  return {
    page,
    escape: () => {
      if (!on || !cursor) return false;
      setSel(EMPTY_SELECTION);
      return undefined;
    },
    open: () => {
      if (!on || !cursor) return false;
      setBoxFor(cursor);
      slot?.focusBox();
      return undefined;
    },
    step: (delta) => {
      if (!on || ids.length === 0) return false;
      setSel((s) => ({ ...s, cursor: nextCard(ids, cardAt(ids, s.cursor), delta) }));
      return undefined;
    },
  };
}
