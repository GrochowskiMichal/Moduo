// Mail v4's keys the shell's handlers ask first (specs/mail-v4.md §16), kept beside the
// centre's hook (use-mail-v4-centre.tsx): Enter opens in place in Full, Esc goes back in
// §16's order, ⇧E is "Done all", `/` is Mail's search; and the final pass's keys: a folded
// grouped sender picks whole (L6), Set aside's page picks nothing by key (L11) and its j
// goes round the cards (G4), `[` `]` and `g p`… walk the sections outside Tabs (L7).

import type { MailTab } from "@/lib/runtime.types.mail-engine";

import { toggleMailPanel } from "../panels/side-panel";
import type { MailShellKeys } from "../ui/use-mail-shell-keys";
import { sectionFirst, sectionOf, sectionStep, type V4Item, type V4Section } from "./list-model";
import type { MailV4CentreArgs } from "./use-mail-v4-centre";

/** The right card floats over the reader (a window under 1200 px, opened by its toggle). */
const rightOverlayShown = () =>
  typeof document !== "undefined" &&
  !!document.querySelector('aside[data-side="right"][data-rail-mode="overlay"]');

/** Which section a tab's chord goes to outside Tabs: your own tabs are People's. */
const TAB_SECTION: Record<MailTab["kind"], V4Section> = {
  personal: "people",
  custom: "people",
  notifications: "notifications",
  newsletters: "newsletters",
};

export type CentreKeyParts = {
  full: boolean;
  /** Opens a row (a grouped sender opens its list). */
  open: (id: string) => void;
  /** Leaves an opened group, the cursor on its row (L9). */
  leaveGroup: () => void;
  aside: {
    escape(): false | undefined;
    open(): false | undefined;
    step(delta: 1 | -1): false | undefined;
  };
};

type V4Keys = Partial<
  Pick<
    MailShellKeys,
    | "expandAt"
    | "open"
    | "escape"
    | "search"
    | "doneAll"
    | "expand"
    | "canPick"
    | "step"
    | "section"
  >
>;

/** Esc after the picks: the open email, then an opened group, then Subscriptions. */
function escapeKey(a: MailV4CentreArgs, p: CentreKeyParts) {
  return (event?: KeyboardEvent): false | undefined => {
    // A menu or sheet took this Esc first (Radix marks it handled): nothing else closes.
    if (event?.defaultPrevented) return undefined;
    // Set aside: Esc leaves the mode (the selected card), keeping its reply.
    if (!a.readerTaken && a.view.kind === "set_aside") return p.aside.escape();
    // Only a composer on screen: Full with the list showing hides the reader's reply.
    const readerShown = !p.full || a.fullOpen || a.readerTaken;
    if (readerShown && a.closeComposer?.()) return undefined;
    // Then the panel shown over the reader in a narrow window (§16's Esc order).
    if (rightOverlayShown() && a.store.getState().panel !== null) {
      toggleMailPanel(a.store);
      return undefined;
    }
    if (p.full && a.fullOpen) {
      a.setFullOpen(false);
      return undefined;
    }
    return escapeRest(a, p);
  };
}

/** Esc's tail: Mail's search, an Outbox email in Split, Subscriptions, then an opened group. */
function escapeRest(a: MailV4CentreArgs, p: CentreKeyParts): false | undefined {
  // Mail's search: the place and selection you came from come back (MV4-8).
  if (a.search?.search.open) {
    a.search.close();
    return undefined;
  }
  // An Outbox email in Split: its Back (Esc) closes it, the list stays (call 143).
  if (!p.full && a.view.kind === "outbox" && a.sel.cursor) {
    a.setSel((s) => ({ ...s, cursor: null, picked: [] }));
    return undefined;
  }
  if (a.readerTaken && a.onCloseReaderSlot) {
    a.onCloseReaderSlot();
    return undefined;
  }
  if (a.list.group) {
    p.leaveGroup();
    return undefined;
  }
  return false;
}

/** `[` `]` and `g p` `g n` `g v` `g l` outside the Tabs layout (L7): Sections and Cards go
 *  to a section's first row, the Simple list does nothing; false hands them to the tabs. */
function sectionKey(a: MailV4CentreArgs) {
  return (to: 1 | -1 | MailTab["kind"]): false | undefined => {
    if (!a.tabbed || a.display.inbox === "tabs") return false;
    if (a.display.inbox === "simple" || a.list.group) return undefined;
    const id =
      typeof to === "number"
        ? sectionStep(a.list.items, a.sel.cursor, to)
        : sectionFirst(a.list.items, TAB_SECTION[to]);
    if (id) a.setSel((s) => ({ ...s, cursor: id }));
    return undefined;
  };
}

/** ⇧E: "Done all" in the opened group or the cursor's section. Elsewhere in the Inbox it
 *  does nothing (call 155 a: "Not done" on mail already there only jumped the cursor and
 *  offered Undo for nothing); in other places it stays Not done. */
function doneAllKey(a: MailV4CentreArgs) {
  return (): false | undefined => {
    const ids = a.list.group
      ? a.list.group.rows.map((r) => r.threadId)
      : (() => {
          const head: V4Item | null = sectionOf(a.list.items, a.sel.cursor);
          return head?.kind === "head"
            ? head.ids
            : a.list.cards?.find((c) => c.ids.includes(a.sel.cursor ?? ""))?.ids;
        })();
    if (!ids || ids.length === 0) {
      // The Inbox's own list only; on a search's results ⇧E stays Not done.
      const inbox = a.tabbed && !a.search?.search.active;
      return inbox ? undefined : false;
    }
    void a.act("done", ids);
    return undefined;
  };
}

/** The v4 keys the shell's handlers ask first (none while v4 is off). */
export function centreKeys(a: MailV4CentreArgs, p: CentreKeyParts): V4Keys {
  if (!a.enabled) return {};
  const onAside = () => a.view.kind === "set_aside";
  return {
    /** Today's newsletter folds are off in v4 (`open` handles grouped senders). */
    expandAt: (): false => false,
    /** Enter: in Full the email opens in place of the list; a grouped sender opens its list. */
    open: (): false | undefined => {
      if (onAside()) return p.aside.open();
      const g = a.list.groupAt(a.sel.cursor);
      if (g && !a.list.group) {
        p.open(g.rows[0]!.threadId);
        return undefined;
      }
      if (!p.full || !a.sel.cursor) return false;
      a.setFullOpen(true);
      return undefined;
    },
    escape: escapeKey(a, p),
    /** `/`: Mail's own search, its field ready to type in (MV4-8). */
    search: (): false | undefined => {
      if (!a.search) return false;
      a.search.open();
      return undefined;
    },
    doneAll: doneAllKey(a),
    // Reading in Full, `x` picks the open conversation, not its whole group.
    expand: (ids) => (a.fullOpen ? [...ids] : a.list.expand(ids)),
    // Set aside's page: a pick would redirect `e`, and ⌘A's "Set aside" means Back to Inbox.
    canPick: () => !onAside(),
    step: (delta) => (onAside() ? p.aside.step(delta) : false),
    section: sectionKey(a),
  };
}
