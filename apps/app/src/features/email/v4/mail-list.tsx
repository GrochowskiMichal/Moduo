"use no memo";
// TanStack Virtual keeps mutable state the React Compiler would cache; this file
// opts out (the rows in mail-list-row.tsx stay compiled).

// Mail v4's list body (specs/mail-v4.md §2): Tabs and Simple list are one listbox,
// virtualized past 80 items and measured as they draw (a Comfortable row grows with
// its flags); Sections are People, Notifications, Newsletters and "Seen today", each
// with its count and "Done all ⇧E", folding past 50; Cards hold each section's top
// three with "Show all" and "Done all ⇧E". The cursor stays in view on every move.

import { useVirtualizer } from "@tanstack/react-virtual";
import { MoreHorizontal } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import type { LabelColor } from "@/components/tag-colors";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { Kbd } from "@/components/ui/kbd";
import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { cn } from "@/lib/utils";

import type { MailDensity } from "../engine/behavior";
import { keyText } from "./keys-platform";
import {
  itemThread,
  type MailRowExtras,
  V4_SECTION_LABELS,
  type V4Card,
  type V4Item,
  type V4Section,
} from "./list-model";
import { V4MailRow, type V4RowActions, v4RowHeight } from "./mail-list-row";

export const V4_VIRTUALIZE_FROM = 80;

/** What every row needs besides itself. */
export type V4RowContext = {
  cursor: string | null;
  picked: ReadonlySet<string>;
  density: MailDensity;
  nowMs: number;
  self: ReadonlySet<string>;
  /** Account hues for the ring: set while two or more accounts are connected (call 140). */
  hues: Readonly<Record<string, LabelColor>> | null;
  accountNames: Readonly<Record<string, string>>;
  extras: Readonly<Record<string, MailRowExtras>>;
  /** Opened just now: read on screen before the engine's write lands. */
  readNow: ReadonlySet<string>;
  actions: V4RowActions;
};

function shownRow(row: MailThreadRow, ctx: V4RowContext): MailThreadRow {
  return row.unread && ctx.readNow.has(row.threadId) ? { ...row, unread: false } : row;
}

function RowItem({
  item,
  ctx,
}: {
  item: Extract<V4Item, { kind: "row" | "group" }>;
  ctx: V4RowContext;
}) {
  const lead = item.kind === "row" ? item.row : item.group.rows[0]!;
  const row = shownRow(lead, ctx);
  return (
    <V4MailRow
      row={row}
      group={item.kind === "group" ? item.group : null}
      cursor={row.threadId === ctx.cursor}
      picked={ctx.picked.has(row.threadId)}
      density={ctx.density}
      nowMs={ctx.nowMs}
      self={ctx.self}
      ring={ctx.hues ? (ctx.hues[row.accountId] ?? "gray") : null}
      accountName={ctx.accountNames[row.accountId]}
      extras={ctx.extras[row.threadId]}
      actions={ctx.actions}
    />
  );
}

/** Keeps the cursor's row in view (non-virtual lists). */
function useCursorInView(ref: React.RefObject<HTMLElement | null>, cursor: string | null) {
  useEffect(() => {
    if (!cursor) return;
    ref.current
      ?.querySelector<HTMLElement>(`[data-thread-id="${CSS.escape(cursor)}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [ref, cursor]);
}

/** How close to the bottom (px) Sections and Cards read their next page. */
const NEAR_END_PX = 600;

/**
 * Sections and Cards read the next page when scrolled near their end, or when what's
 * listed doesn't fill the card (L3). Once per item count: a load that changes nothing on
 * screen (rows going into a folded section) never chains into the next one.
 */
function useNearEndOnScroll(
  ref: React.RefObject<HTMLElement | null>,
  count: number,
  onNearEnd: (() => void) | undefined,
) {
  const asked = useRef(-1);
  useEffect(() => {
    const el = ref.current;
    if (!el || !onNearEnd) return;
    const check = () => {
      if (asked.current === count) return;
      if (el.scrollTop + el.clientHeight < el.scrollHeight - NEAR_END_PX) return;
      asked.current = count;
      onNearEnd();
    };
    check();
    el.addEventListener("scroll", check, { passive: true });
    return () => el.removeEventListener("scroll", check);
  }, [ref, count, onNearEnd]);
}

/** A month's header in search's long results: its name and how many (no Done all). */
const MONTH_HEAD_PX = 30;
function MonthHead({ label, count }: { label: string; count: number }) {
  return (
    <div
      role="presentation"
      data-search-month
      className="flex h-7.5 items-center gap-2 px-(--panel-pad) text-xs font-medium text-muted-foreground"
    >
      <span>{label}</span>
      <span className="font-normal text-subtle-foreground tabular-nums">
        {count.toLocaleString("en-US")}
      </span>
    </div>
  );
}

/** Tabs and Simple list: one listbox of rows and grouped senders. */
export function V4RowsList({
  items,
  ctx,
  label,
  onNearEnd,
  bottom,
}: {
  items: readonly V4Item[];
  ctx: V4RowContext;
  label: string;
  onNearEnd?: () => void;
  /** Under the rows, scrolling with them (the couldn't-load note, rows still arriving). */
  bottom?: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virtual = items.length >= V4_VIRTUALIZE_FROM;
  const virtualizer = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => {
      const it = items[i];
      if (it?.kind === "month") return MONTH_HEAD_PX;
      const flags = it?.kind === "group" || (it?.kind === "row" && it.row.hasAttachments);
      return v4RowHeight(ctx.density, !!flags);
    },
    getItemKey: (i) => items[i]?.key ?? i,
    overscan: 8,
    enabled: virtual,
    useFlushSync: false,
  });
  useEffect(() => {
    if (!virtual || !ctx.cursor) return;
    const index = items.findIndex((it) => itemThread(it) === ctx.cursor);
    if (index >= 0) virtualizer.scrollToIndex(index, { align: "auto" });
  }, [ctx.cursor, items, virtual, virtualizer]);
  useCursorInView(scrollRef, virtual ? null : ctx.cursor);
  const shown = virtual ? virtualizer.getVirtualItems() : [];
  const last = virtual ? (shown[shown.length - 1]?.index ?? 0) : items.length - 1;
  useEffect(() => {
    if (onNearEnd && items.length > 0 && last >= items.length - 20) onNearEnd();
  }, [last, items.length, onNearEnd]);
  const render = (it: V4Item) =>
    it.kind === "row" || it.kind === "group" ? (
      <RowItem item={it} ctx={ctx} />
    ) : it.kind === "month" ? (
      <MonthHead label={it.label} count={it.count} />
    ) : null;
  return (
    <div
      ref={scrollRef}
      className="pane-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-(--panel-pad) pb-(--panel-pad)"
    >
      <div role="listbox" aria-label={label} aria-multiselectable className="flex flex-col">
        {virtual ? (
          <div className="relative w-full shrink-0" style={{ height: virtualizer.getTotalSize() }}>
            {shown.map((v) => {
              const it = items[v.index];
              if (!it) return null;
              return (
                <div
                  key={v.key}
                  data-index={v.index}
                  ref={virtualizer.measureElement}
                  className="absolute inset-x-0 top-0"
                  style={{ transform: `translateY(${v.start}px)` }}
                >
                  {render(it)}
                </div>
              );
            })}
          </div>
        ) : (
          items.map((it) => <div key={it.key}>{render(it)}</div>)
        )}
      </div>
      {bottom}
    </div>
  );
}

/** "Done all ⇧E": a section's (or card's) every conversation. */
function DoneAll({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={`Done all in ${label}`}
      onClick={onClick}
      className="h-(--ctrl-h-xs) gap-1.5 px-1.5 text-xs font-normal text-subtle-foreground hover:text-foreground"
    >
      Done all
      <Kbd>{keyText("⇧E")}</Kbd>
    </Button>
  );
}

/** The Newsletters section's (or card's) menu: Manage subscriptions, as the
 *  Newsletters tab's menu has it (S9). Nothing on the other sections. */
function NewslettersMenu({ section, onManage }: { section: V4Section; onManage?: () => void }) {
  if (section !== "newsletters" || !onManage) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          icon={MoreHorizontal}
          label="Newsletters menu"
          tooltip={null}
          className="text-subtle-foreground data-[state=open]:bg-state-active"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuItem onSelect={onManage}>Manage subscriptions</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type SectionBlock = { head: Extract<V4Item, { kind: "head" }>; rest: V4Item[] };

function blocks(items: readonly V4Item[]): SectionBlock[] {
  const out: SectionBlock[] = [];
  for (const it of items) {
    if (it.kind === "head") out.push({ head: it, rest: [] });
    else out[out.length - 1]?.rest.push(it);
  }
  return out;
}

/** Sections: each a header and its own listbox. */
export function V4SectionsList({
  items,
  ctx,
  onDoneAll,
  onUnfold,
  onManageSubscriptions,
  top,
  onNearEnd,
  bottom,
}: {
  items: readonly V4Item[];
  ctx: V4RowContext;
  onDoneAll: (ids: string[]) => void;
  onUnfold: (section: V4Section) => void;
  /** The Newsletters header's menu: Manage subscriptions (S9). */
  onManageSubscriptions?: () => void;
  top?: ReactNode;
  /** Near the end: the next page of the Inbox (L3). */
  onNearEnd?: () => void;
  /** Under the sections, as under the rows (the couldn't-load note, rows arriving). */
  bottom?: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useCursorInView(scrollRef, ctx.cursor);
  useNearEndOnScroll(scrollRef, items.length, onNearEnd);
  return (
    <div
      ref={scrollRef}
      className="pane-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-(--panel-pad) pb-(--panel-pad)"
    >
      {top}
      {blocks(items).map(({ head, rest }) => {
        const label = V4_SECTION_LABELS[head.section];
        const rows = rest.filter(
          (it): it is Extract<V4Item, { kind: "row" | "group" }> =>
            it.kind === "row" || it.kind === "group",
        );
        const more = rest.find((it) => it.kind === "more");
        const seen = rest.find((it) => it.kind === "seen");
        return (
          <section key={head.key} aria-label={label} data-section={head.section}>
            <div className="sticky top-0 z-(--z-sticky) flex h-7.5 items-center gap-2 bg-card px-(--panel-pad) text-xs font-medium text-muted-foreground">
              <span>{label}</span>
              <span className="font-normal text-subtle-foreground tabular-nums">
                {head.section === "seen"
                  ? seen?.kind === "seen"
                    ? seen.count
                    : rows.length
                  : head.unread}
              </span>
              <span className="flex-1" />
              {head.ids.length > 0 ? (
                <DoneAll label={label} onClick={() => onDoneAll(head.ids)} />
              ) : null}
              <NewslettersMenu section={head.section} onManage={onManageSubscriptions} />
            </div>
            {rows.length > 0 ? (
              <div role="listbox" aria-label={label} aria-multiselectable className="flex flex-col">
                {rows.map((it) => (
                  <RowItem key={it.key} item={it} ctx={ctx} />
                ))}
              </div>
            ) : null}
            {more?.kind === "more" ? (
              <button
                type="button"
                onClick={() => onUnfold(head.section)}
                className="mx-(--panel-pad) my-2 flex h-8 w-[calc(100%-1rem)] items-center justify-center rounded-lg border border-dashed border-hairline text-sm text-muted-foreground hover:bg-state-hover hover:text-foreground"
              >
                Show {more.count} more in {label}
              </button>
            ) : null}
            {seen?.kind === "seen" ? (
              <button
                type="button"
                onClick={() => onUnfold("seen")}
                className="px-(--panel-pad) pt-1.5 pb-3.5 text-left text-sm text-subtle-foreground hover:text-foreground"
              >
                {seen.count} read and left in the inbox, folded
              </button>
            ) : null}
          </section>
        );
      })}
      {bottom}
    </div>
  );
}

/** A card's one-line row: initials, the name, the subject and the time. */
function CardRow({
  item,
  ctx,
}: {
  item: Extract<V4Item, { kind: "row" | "group" }>;
  ctx: V4RowContext;
}) {
  const lead = shownRow(item.kind === "row" ? item.row : item.group.rows[0]!, ctx);
  return (
    <div className="border-t border-hairline first:border-t-0">
      <V4MailRow
        row={lead}
        group={item.kind === "group" ? item.group : null}
        cursor={lead.threadId === ctx.cursor}
        picked={ctx.picked.has(lead.threadId)}
        density={ctx.density === "dense" ? "dense" : "compact"}
        nowMs={ctx.nowMs}
        self={ctx.self}
        ring={null}
        accountName={ctx.accountNames[lead.accountId]}
        extras={undefined}
        actions={ctx.actions}
        card
      />
    </div>
  );
}

/** Cards: People, Notifications, Newsletters, each its top three. */
export function V4CardsList({
  cards,
  ctx,
  onDoneAll,
  onShowAll,
  onManageSubscriptions,
  top,
  onNearEnd,
  bottom,
}: {
  cards: readonly V4Card[];
  ctx: V4RowContext;
  onDoneAll: (ids: string[]) => void;
  onShowAll: (section: V4Section) => void;
  /** The Newsletters header's menu: Manage subscriptions (S9). */
  onManageSubscriptions?: () => void;
  top?: ReactNode;
  /** Near the end: the next page of the Inbox (L3). */
  onNearEnd?: () => void;
  /** Under the cards (the couldn't-load note, rows arriving). */
  bottom?: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useCursorInView(scrollRef, ctx.cursor);
  useNearEndOnScroll(
    scrollRef,
    cards.reduce((n, c) => n + c.items.length, 0),
    onNearEnd,
  );
  return (
    <div
      ref={scrollRef}
      className="pane-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-(--panel-inset) pb-(--panel-inset)"
    >
      {top}
      <div className="flex flex-col gap-3 pt-3">
        {cards.map((card) => {
          const label = V4_SECTION_LABELS[card.section];
          return (
            <section
              key={card.section}
              aria-label={label}
              data-card={card.section}
              className="rounded-lg border border-border bg-card"
            >
              <div className="flex h-10 items-center gap-2 border-b border-hairline px-3 text-sm font-semibold text-foreground">
                <span>{label}</span>
                <span className="font-normal text-subtle-foreground tabular-nums">
                  {card.unread}
                </span>
                <span className="flex-1" />
                <DoneAll label={label} onClick={() => onDoneAll(card.ids)} />
                <NewslettersMenu section={card.section} onManage={onManageSubscriptions} />
              </div>
              <div
                role="listbox"
                aria-label={label}
                aria-multiselectable
                className="flex flex-col px-1 py-0.5"
              >
                {card.items.map((it) =>
                  it.kind === "row" || it.kind === "group" ? (
                    <CardRow key={it.key} item={it} ctx={ctx} />
                  ) : null,
                )}
              </div>
              {card.total > card.items.length ? (
                <button
                  type="button"
                  onClick={() => onShowAll(card.section)}
                  className={cn(
                    "flex h-8 w-full items-center border-t border-hairline px-3 text-left text-xs text-muted-foreground hover:bg-state-hover hover:text-foreground",
                  )}
                >
                  Show all {card.total}
                </button>
              ) : null}
            </section>
          );
        })}
      </div>
      {bottom}
    </div>
  );
}
