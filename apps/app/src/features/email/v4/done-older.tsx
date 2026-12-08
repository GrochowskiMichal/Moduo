// "Done everything older than…" (call 162, today's Get me to zero): the Inbox's ⋯ beside
// Display (every Inbox layout) marks Done everything in the Inbox older than a day, a
// week or a month, pinned conversations left where they are (Set aside is already out of
// the Inbox). One engine batch (`applyOp` done) and one Undo entry, so the toast's Undo
// and ⌘Z restore all of them. Once, after the first sync of an account connected on this
// computer brings more than 500 emails into its Inbox, a quiet line above the list offers
// the week; answered or dismissed, it never comes back (kept per person, per account).

import { CheckCheck, MoreHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import type {
  MailAccount,
  MailEngine,
  MailMailbox,
  MailView,
} from "@/lib/runtime.types.mail-engine";
import { undoToast } from "@/lib/undo-toast";

import { createBulkCommands, type ZeroAge } from "../commands/bulk";
import { createMailCommands } from "../commands/triage";
import type { MailStore } from "../store/mail-store";
import { MAIL_TRIAGE_TOAST, scopedInboxView } from "../ui/mail-shell-parts";
import { KEYED_TOAST } from "../ui/mail-toast";
import { keyText } from "./keys-platform";
import { V4SystemLine } from "./mail-list-states";
import { readPerson, writePerson } from "./person-key";

export const DONE_OLDER_AGES: readonly { age: ZeroAge; label: string; words: string }[] = [
  { age: "day", label: "A day", words: "a day" },
  { age: "week", label: "A week", words: "a week" },
  { age: "month", label: "A month", words: "a month" },
];

/** An Inbox past this many emails after its first sync is offered the week. */
export const OFFER_FROM = 500;

const n = (x: number) => x.toLocaleString("en-US");
const emails = (x: number) => `${n(x)} ${x === 1 ? "email" : "emails"}`;

/** Marks Done everything in `view` older than `age` (pinned stay), with one Undo. */
export async function markDoneOlder(
  store: MailStore,
  now: () => number,
  view: MailView,
  age: ZeroAge,
): Promise<number> {
  const commands = createMailCommands(store, now);
  const bulk = createBulkCommands(store, now, commands);
  const words = DONE_OLDER_AGES.find((a) => a.age === age)?.words ?? "a week";
  try {
    const entry = await bulk.getMeToZero(view, null, age, { skipPinned: true });
    const count = entry?.threadIds.length ?? 0;
    if (!entry || count === 0) {
      toast(`Nothing in the Inbox is older than ${words}`);
      return 0;
    }
    undoToast(`Marked ${emails(count)} Done`, {
      onUndo: () => void commands.undo(entry),
      undoKey: keyText("⌘Z"),
      id: MAIL_TRIAGE_TOAST,
      className: KEYED_TOAST,
    });
    return count;
  } catch {
    toast.error("Couldn't mark them Done. Try again in a moment.");
    return 0;
  }
}

/** The Inbox's ⋯: Done everything older than a day, a week or a month. */
export function V4InboxMenu({ onDoneOlder }: { onDoneOlder: (age: ZeroAge) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          icon={MoreHorizontal}
          label="More for the Inbox"
          tooltip={null}
          className="shrink-0 text-muted-foreground data-[state=open]:bg-state-active"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Done everything older than…</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="min-w-36">
            {DONE_OLDER_AGES.map((a) => (
              <DropdownMenuItem key={a.age} onSelect={() => onDoneOlder(a.age)}>
                {a.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── The offer after a first sync ──

const OFFER_KEY = "moduo:mail:zero-offer";

/** Accounts seen in their first sync on this computer, and those already answered. */
type OfferStore = { fresh: string[]; answered: string[] };

function readOffer(userId: string | null): OfferStore {
  const raw = readPerson(OFFER_KEY, userId) as Partial<OfferStore> | null;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  return { fresh: list(raw?.fresh), answered: list(raw?.answered) };
}

const DONE_SYNCING = new Set<MailAccount["syncState"]>(["idle", "syncing", "backfilling"]);

type Offer = { accountId: string; name: string; total: number; inbox: MailView };

/** The account to offer: seen syncing here, its first sync over, never answered. */
function candidateOf(accounts: readonly MailAccount[], s: OfferStore): MailAccount | null {
  return (
    accounts.find(
      (a) => s.fresh.includes(a.id) && !s.answered.includes(a.id) && DONE_SYNCING.has(a.syncState),
    ) ?? null
  );
}

/** The offer's line, or null; `shown` is false outside the Inbox's own list. */
export function useDoneOlderOffer(o: {
  enabled: boolean;
  shown: boolean;
  engine: MailEngine | null;
  accounts: readonly MailAccount[];
  userId: string | null;
  onMark: (view: MailView) => void;
}) {
  const { enabled, engine, accounts, userId } = o;
  const [stored, setStored] = useState<OfferStore>(() => readOffer(userId));
  const [offer, setOffer] = useState<Offer | null>(null);
  // Another person signed in: their own answers.
  const [storedFor, setStoredFor] = useState(userId);
  if (storedFor !== userId) {
    setStoredFor(userId);
    setStored(readOffer(userId));
    setOffer(null);
  }
  const save = (next: OfferStore) => {
    writePerson(OFFER_KEY, userId, next);
    setStored(next);
  };

  // An account in its first sync is new on this computer: remember it.
  const syncing = accounts
    .filter((a) => a.syncState === "first_sync")
    .map((a) => a.id)
    .filter((id) => !stored.fresh.includes(id) && !stored.answered.includes(id));
  const syncingKey = syncing.join(",");
  useEffect(() => {
    if (!enabled || !syncingKey || !userId) return;
    const s = readOffer(userId);
    const next = { ...s, fresh: [...new Set([...s.fresh, ...syncingKey.split(",")])] };
    writePerson(OFFER_KEY, userId, next);
    setStored(next);
  }, [enabled, syncingKey, userId]);

  const candidate = enabled ? candidateOf(accounts, stored) : null;
  const candidateId = candidate?.id ?? null;
  const name = candidate ? candidate.displayName || candidate.address : "";
  useEffect(() => {
    if (!candidateId || !engine) return;
    let live = true;
    void engine.listMailboxes(candidateId).then(
      (boxes) => {
        if (!live) return;
        const inbox = boxes.find((b) => b.role === "inbox");
        if (inbox && inbox.total > OFFER_FROM)
          setOffer({
            accountId: candidateId,
            name,
            total: inbox.total,
            inbox: { kind: "mailbox", mailboxId: inbox.id },
          });
        else {
          // A small Inbox needs no offer: it's answered for good.
          const s = readOffer(userId);
          save({ ...s, answered: [...s.answered, candidateId] });
        }
      },
      () => {},
    );
    return () => {
      live = false;
    };
    // `save` and `name` follow the account; the read is per account.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidateId, engine, userId]);

  if (!offer || !o.shown || offer.accountId !== candidateId) return null;
  const answer = (mark: boolean) => {
    const s = readOffer(userId);
    save({ ...s, answered: [...s.answered, offer.accountId] });
    setOffer(null);
    if (mark) o.onMark(offer.inbox);
  };
  const whose = accounts.length > 1 ? `${offer.name}'s Inbox` : "Your Inbox";
  return (
    <V4DoneOlderOffer
      text={`${whose} has ${emails(offer.total)}. Mark everything older than a week Done?`}
      onMark={() => answer(true)}
      onDismiss={() => answer(false)}
    />
  );
}

/** The line above the list, quiet like the agents line. */
export function V4DoneOlderOffer(p: { text: string; onMark: () => void; onDismiss: () => void }) {
  const quiet = "px-2 text-sm text-muted-foreground";
  return (
    <div data-done-older-offer>
      <V4SystemLine
        icon={<CheckCheck aria-hidden className="size-icon-sm shrink-0" />}
        action={
          <span className="flex shrink-0 items-center gap-1">
            <Button variant="ghost" size="sm" className={quiet} onClick={p.onMark}>
              Mark Done
            </Button>
            <Button variant="ghost" size="sm" className={quiet} onClick={p.onDismiss}>
              No thanks
            </Button>
          </span>
        }
      >
        {p.text}
      </V4SystemLine>
    </div>
  );
}

const INBOX: MailView = { kind: "unified", role: "inbox" };

/** The centre's part: the Inbox's ⋯ (in the Inbox only) and the offer's line. */
export function useDoneOlder(
  a: {
    enabled: boolean;
    tabbed: boolean;
    store: MailStore;
    now: () => number;
    engine: MailEngine | null;
    accounts: readonly MailAccount[];
    mailboxes?: Readonly<Record<string, readonly MailMailbox[]>>;
    scope: string | null;
  },
  shown: boolean,
  userId: string | null,
) {
  const run = (view: MailView, age: ZeroAge) => void markDoneOlder(a.store, a.now, view, age);
  const offer = useDoneOlderOffer({
    enabled: a.enabled,
    shown,
    engine: a.engine,
    accounts: a.accounts,
    userId,
    onMark: (view) => run(view, "week"),
  });
  const boxes = (a.mailboxes ?? {}) as Record<string, MailMailbox[]>;
  const inbox = scopedInboxView(boxes, a.scope) ?? INBOX;
  const menu =
    a.enabled && a.tabbed ? <V4InboxMenu onDoneOlder={(age) => run(inbox, age)} /> : null;
  return { menu, offer };
}
