// Several selected (specs/mail-v4.md §2, §11, call 48 a; #selected, 2a:inbox-multi200):
// the bar's mode row ("3 selected", Done e, Snooze s, Set aside ⇧S, Make tasks t,
// Move m, More ▾, Clear Esc) and the right panel's who-summary ("3 conversations
// from 3 people"; at 200, "Most from GitHub (48), …"). The reader shows no second
// set of buttons.

import { useMemo } from "react";

import {
  type BottomBarMode,
  itemActionRow,
  useBottomBarModeOwner,
} from "@/components/app/bottom-bar-mode";
import { avatarHue } from "@/components/ui/avatar";
import { Kbd } from "@/components/ui/kbd";
import type { ItemActionId } from "@/lib/actions/item-actions";
import { initialsOf } from "@/lib/initials";
import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { rowSender } from "../views/newsletter-groups";
import { actionKeyText } from "./keys-platform";

export type V4SelectionVerbs = {
  done(): void;
  snooze(): void;
  /** Absent where the engine hasn't Set aside (MV4-6). */
  setAside?: () => void;
  tasks(): void;
  move(): void;
  unread(): void;
  pin(): void;
  remove(): void;
  spam(): void;
  clear(): void;
};

/** The ids the row draws, actions then More ▾, from the one action list (SN-11). */
export const MAIL_SELECTION_ACTIONS: readonly ItemActionId[] = [
  "done",
  "snooze",
  "set-aside",
  "make-task",
  "move",
  "unread",
  "pin",
  "delete",
  "spam",
];

/** The bar's mode row while two or more are picked. */
export function useV4SelectionMode(count: number, verbs: V4SelectionVerbs, mac: boolean): void {
  const mode = useMemo<BottomBarMode | null>(() => {
    if (count < 2) return null;
    // Names and keys from the one action list, as a row on several writes them (SN-11).
    const row = (
      action: ItemActionId,
      run: () => void,
      opts: { id?: string; primary?: boolean } = {},
    ) =>
      itemActionRow("email", action, run, {
        ...opts,
        on: "row",
        keyHint: (d) => actionKeyText(d, mac, "row"),
      });
    return {
      id: "mail:selection",
      label: `${count} conversations selected`,
      lead: `${count} selected`,
      actions: [
        row("done", verbs.done, { primary: true }),
        row("snooze", verbs.snooze),
        ...(verbs.setAside ? [row("set-aside", verbs.setAside, { id: "aside" })] : []),
        row("make-task", verbs.tasks, { id: "tasks" }),
        row("move", verbs.move),
      ],
      more: [
        row("unread", verbs.unread),
        row("pin", verbs.pin),
        row("delete", verbs.remove),
        row("spam", verbs.spam),
      ],
      end: [{ id: "clear", label: "Clear", keyHint: "Esc", run: verbs.clear }],
    };
    // The verbs read the latest selection themselves; a new count is a new row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, mac]);
  useBottomBarModeOwner(mode);
}

const WORDS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const spell = (n: number) => WORDS[n] ?? String(n);

/** Up to this many people are listed; more read as "Most from …". */
const LIST_PEOPLE_UP_TO = 5;

type Person = { name: string; email: string; count: number };

/** Who the picked conversations are from, most first. */
export function pickedPeople(rows: readonly MailThreadRow[]): Person[] {
  const by = new Map<string, Person>();
  for (const r of rows) {
    const s = rowSender(r);
    if (!s) continue;
    const key = s.email.toLowerCase();
    const p = by.get(key) ?? { name: s.name || s.email, email: key, count: 0 };
    p.count++;
    by.set(key, p);
  }
  // Few people read in list order; many are ranked by how much they sent.
  const people = [...by.values()];
  return people.length > LIST_PEOPLE_UP_TO ? people.sort((a, b) => b.count - a.count) : people;
}

/** The summary's sentences, pure for tests. */
export function selectionSummary(count: number, people: readonly Person[]) {
  const who = `${count} conversation${count === 1 ? "" : "s"} from ${people.length} ${people.length === 1 ? "person" : "people"}`;
  const top = people.slice(0, 3).map((p) => `${p.name} (${p.count})`);
  const most =
    people.length > LIST_PEOPLE_UP_TO
      ? `Most from ${top.length > 1 ? `${top.slice(0, -1).join(", ")} and ${top.at(-1)}` : top[0]}.`
      : null;
  return { who, most, applies: `The bar's actions apply to all ${spell(count)}.` };
}

/** The right panel's body while two or more are picked. */
export function V4SelectionSummary({
  count,
  rows,
  companyOf,
}: {
  count: number;
  /** The picked rows loaded on screen (a ⌘A pick may count more). */
  rows: readonly MailThreadRow[];
  companyOf?: (email: string) => string | undefined;
}) {
  const people = pickedPeople(rows);
  const s = selectionSummary(count, people);
  return (
    <div data-mail-selection-summary className="flex flex-col gap-3 px-2 pt-2 text-sm">
      <div className="flex flex-col gap-1">
        <h4 className="text-xs font-medium text-muted-foreground">{s.who}</h4>
        {s.most ? (
          <p className="text-sm text-muted-foreground">{s.most}</p>
        ) : (
          <ul className="flex flex-col">
            {people.map((p) => (
              <li key={p.email} className="-mx-2 flex items-center gap-2 rounded-md px-2 py-1.5">
                <span
                  aria-hidden
                  data-label={avatarHue(p.email)}
                  className="flex size-4.5 shrink-0 items-center justify-center rounded-full bg-label-fill text-3xs font-semibold text-foreground"
                >
                  {initialsOf(p.name)}
                </span>
                <span className="min-w-0 flex-1 truncate text-foreground">{p.name}</span>
                <span className="shrink-0 text-xs text-subtle-foreground">
                  {companyOf?.(p.email) ?? ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-subtle-foreground">
        {s.applies} <Kbd>Esc</Kbd> clears.
      </p>
    </div>
  );
}
