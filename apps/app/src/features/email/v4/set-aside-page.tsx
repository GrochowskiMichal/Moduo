// Set aside's page (specs/mail-v4.md §7; #set-aside, #set-aside-row, 2a:aside-empty,
// 2a:aside-loading, 2a:aside-error, 2a:aside-offline, 2a:aside-dense, 2a:aside-long):
// "Set aside" with the hint "⌘↵ Send & next", then each email as a card with its
// sender, subject, "set aside Mon", the message and its reply box open ("Reply…", or
// the saved draft marked "Draft"). The selected card is marked and its box is the v4
// composer; the others show what is saved. A card's own failed send and a reply
// waiting in the Outbox sit above its box.

import { WifiOff } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import { avatarHue } from "@/components/ui/avatar";
import { Kbd } from "@/components/ui/kbd";
import { initialsOf } from "@/lib/initials";
import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { cn } from "@/lib/utils";

import { dayDelta, formatRowTime } from "../ui/mail-row-model";
import { rowSender } from "../views/newsletter-groups";
import { keyText } from "./keys-platform";
import { V4HeaderRow } from "./mail-list-header";
import { V4ComposerBanner, V4SendFailedBanner, type V4SendFailure } from "./send-failed-banner";

/** "set aside Mon"; today reads "set aside today". */
export function setAsideWhen(ms: number | null | undefined, nowMs: number): string | null {
  if (ms == null) return null;
  return dayDelta(ms, nowMs) === 0 ? "set aside today" : `set aside ${formatRowTime(ms, nowMs)}`;
}

export type V4AsideCard = {
  row: MailThreadRow;
  /** The reply saved on it (shown while its box isn't open). */
  draft: { text: string; failure: V4SendFailure | null; onRetry?: () => void } | null;
};

export type V4SetAsidePageProps = {
  state: "loading" | "empty" | "cards";
  cards: readonly V4AsideCard[];
  /** The selected card (the bar's mode is on), else null. */
  cursor: string | null;
  nowMs: number;
  /** Dense: each message shows its first 3 lines. */
  dense: boolean;
  /** The selected card's open reply (the v4 composer), once it's there. */
  composer: ReactNode | null;
  /** The keyboard stays on the card (j, e, s work); false while the reply box has the caret. */
  focusCard: boolean;
  sendKey: string;
  /** A click on a card; `intoBox` when it landed on the reply box. */
  onSelect(threadId: string, intoBox: boolean): void;
};

const ROW = "pl-14 pr-3.5";

function Avatar({ name, email }: { name: string; email: string }) {
  return (
    <span
      aria-hidden
      data-label={avatarHue(email.toLowerCase() || name || "?")}
      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-label-fill text-xs font-semibold text-foreground"
    >
      {initialsOf(name || email)}
    </span>
  );
}

/** The box at rest: "Reply…" dashed, or the saved draft marked "Draft". */
function StaticBox({ text }: { text: string | null }) {
  return (
    <div
      data-aside-box
      className={cn(
        "ml-14 mr-3.5 mb-3.5 min-h-16 rounded-md border px-3 py-2.5 text-sm",
        text
          ? "border-border bg-muted text-foreground"
          : "border-dashed border-border text-subtle-foreground",
      )}
    >
      {text ? (
        <>
          <span className="mr-2 text-2xs font-semibold text-muted-foreground">Draft</span>
          {text}
        </>
      ) : (
        "Reply…"
      )}
    </div>
  );
}

function Card(p: {
  card: V4AsideCard;
  selected: boolean;
  nowMs: number;
  dense: boolean;
  composer: ReactNode | null;
  sendKey: string;
  onSelect: V4SetAsidePageProps["onSelect"];
  cardRef: (el: HTMLElement | null) => void;
}) {
  const { card, nowMs, dense, composer, sendKey, onSelect, cardRef } = p;
  const { row, draft } = card;
  const who = rowSender(row) ?? { name: row.subject, email: "" };
  const when = setAsideWhen(row.setAsideAtMs, nowMs);
  const selected = p.selected;
  const open = selected && composer;
  return (
    <article
      ref={cardRef}
      tabIndex={0}
      role="group"
      aria-label={`${who.name}: ${row.subject}`}
      aria-current={selected ? "true" : undefined}
      data-aside-card={row.threadId}
      data-current={selected ? "true" : undefined}
      onClick={(e) => {
        if (open) return;
        const box = (e.target as Element).closest("[data-aside-box]");
        onSelect(row.threadId, !!box);
      }}
      onKeyDown={(e) => {
        if (e.key !== " " || e.target !== e.currentTarget || selected) return;
        e.preventDefault();
        onSelect(row.threadId, false);
      }}
      className={cn(
        "scroll-my-4 rounded-lg border bg-card outline-none",
        selected
          ? "border-foreground ring-1 ring-foreground"
          : "border-border focus-visible:ring-2 focus-visible:ring-ring/50",
      )}
    >
      <div className="flex items-center gap-3 px-3.5 pt-3 pb-1">
        <Avatar name={who.name} email={who.email} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-foreground">{who.name}</div>
          <div className="truncate text-sm text-muted-foreground">{row.subject}</div>
        </div>
        {when ? <span className="shrink-0 text-xs text-subtle-foreground">{when}</span> : null}
      </div>
      <p
        className={cn(
          ROW,
          "pb-2.5 text-sm leading-relaxed text-muted-foreground",
          dense && "line-clamp-3",
        )}
      >
        {row.snippet}
      </p>
      {!open && draft?.failure ? (
        <div className={cn(ROW, "pb-2")}>
          <V4SendFailedBanner failure={draft.failure} onRetry={draft.onRetry} />
        </div>
      ) : null}
      {row.outboxState ? (
        <div className={cn(ROW, "pb-2")}>
          <V4ComposerBanner
            tone="quiet"
            icon={<WifiOff aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />}
          >
            In Outbox. It sends when you're back online.
          </V4ComposerBanner>
        </div>
      ) : null}
      {open ? (
        <div data-aside-reply className={cn(ROW, "pb-2")}>
          {composer}
        </div>
      ) : (
        <StaticBox text={draft?.text || null} />
      )}
      {selected ? (
        <div className="-mt-1 mb-3 ml-14 flex items-center gap-1.5 text-xs text-subtle-foreground">
          <Kbd>{sendKey}</Kbd> Send & next
        </div>
      ) : null}
    </article>
  );
}

function SkeletonCard() {
  return (
    <div aria-hidden data-aside-skeleton className="rounded-lg border border-border bg-card">
      <div className="flex items-center gap-3 px-3.5 pt-3 pb-1">
        <span className="size-8 shrink-0 rounded-full bg-state-hover" />
        <span className="flex flex-1 flex-col gap-1.5">
          <span className="h-2.5 w-1/3 rounded-sm bg-state-hover" />
          <span className="h-2.5 w-1/2 rounded-sm bg-state-hover" />
        </span>
      </div>
      <div className={cn(ROW, "pb-2.5")}>
        <span className="block h-2.5 w-4/5 rounded-sm bg-state-hover" />
      </div>
      <div className="ml-14 mr-3.5 mb-3.5 min-h-16 rounded-md border border-border" />
    </div>
  );
}

export function V4SetAsidePage(p: V4SetAsidePageProps) {
  const cards = useRef(new Map<string, HTMLElement>());
  const { cursor, focusCard } = p;
  // The selected card comes into view one card at a time (2a:aside-long); chosen with j,
  // the keyboard stays on it so Skip, Done and Snooze keep their keys.
  useEffect(() => {
    if (!cursor) return;
    const el = cards.current.get(cursor);
    el?.scrollIntoView?.({ block: "nearest" });
    if (focusCard && el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
  }, [cursor, focusCard]);

  if (p.state === "empty")
    return (
      <div
        role="status"
        data-aside-empty
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-8 text-center"
      >
        <h3 className="font-display text-base font-semibold text-foreground">Nothing set aside</h3>
        <p className="max-w-md text-sm text-muted-foreground">
          <Kbd>{keyText("⇧S")}</Kbd> on any email puts it here, to answer them all in one pass.
        </p>
      </div>
    );
  return (
    <section aria-label="Set aside" data-mail-pane="list" className="flex min-h-0 flex-1 flex-col">
      <V4HeaderRow>
        <h2 className="mr-2 shrink-0 truncate font-display text-lg font-semibold text-foreground">
          Set aside
        </h2>
        <span className="flex-1" />
        <span className="flex shrink-0 items-center gap-1.5 pr-1.5 text-xs text-subtle-foreground">
          <Kbd>{p.sendKey}</Kbd> Send & next
        </span>
      </V4HeaderRow>
      <div className="pane-scroll min-h-0 flex-1 overflow-y-auto px-7 pt-6 pb-10">
        <div className="mx-auto flex w-full max-w-(--measure-thread) flex-col gap-4">
          {p.state === "loading"
            ? [0, 1, 2].map((i) => <SkeletonCard key={i} />)
            : p.cards.map((card) => (
                <Card
                  key={card.row.threadId}
                  card={card}
                  selected={card.row.threadId === cursor}
                  nowMs={p.nowMs}
                  dense={p.dense}
                  composer={card.row.threadId === cursor ? p.composer : null}
                  sendKey={p.sendKey}
                  onSelect={p.onSelect}
                  cardRef={(el) => {
                    if (el) cards.current.set(card.row.threadId, el);
                    else cards.current.delete(card.row.threadId);
                  }}
                />
              ))}
        </div>
      </div>
    </section>
  );
}
