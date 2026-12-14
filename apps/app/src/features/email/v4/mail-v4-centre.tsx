// Mail v4's centre card (specs/mail-v4.md §2, 52 a): Full (the default) gives the
// list the whole card and an opened email takes its place, Esc going back with the
// row still selected; Split keeps the list and the email side by side, the email
// following j/k. The header is the place's name, the Inbox tabs and Display; an
// opened grouped sender swaps it for its own. Under it sit only the lines the frames
// draw: couldn't load, offline and the first sync. Today's reader fills the email's
// place until MV4-3 rebuilds it.

import { ChevronLeft } from "lucide-react";
import type { ReactNode, RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import type { MailTab } from "@/lib/runtime.types.mail-engine";
import { cn } from "@/lib/utils";

import type { SavedSearch } from "../search/palette";
import type { GroupedRow } from "../views/newsletter-groups";
import type { MailDisplay } from "./display";
import type { V4Card, V4Item, V4Section } from "./list-model";
import { V4CardsList, type V4RowContext, V4RowsList, V4SectionsList } from "./mail-list";
import { V4DisplayMenu, V4GroupHeader, V4HeaderRow, V4Tabs } from "./mail-list-header";
import { type V4ClearFacts, V4ClearState, V4SkeletonRows } from "./mail-list-states";
import type { V4SearchSlot } from "./search-states";
import { setUnreadOnly, useUnreadOnly } from "./unread-filter";
import type { V4ListLayout } from "./use-v4-list";
import type { V4TabDef } from "./use-v4-tabs";

export type V4CentreBody =
  | { kind: "loading" }
  | { kind: "rows"; arriving?: boolean }
  | { kind: "clear"; facts: V4ClearFacts }
  /** Today's empty states (an empty place) as the shell draws them. */
  | { kind: "other"; node: ReactNode }
  /** First run (MV4-13): the whole card, no header or lines. */
  | { kind: "first"; node: ReactNode };

export type MailV4CentreProps = {
  title: string;
  /** The engine has more of this list to read (Unread only keeps reading while it's short). */
  listHasMore?: boolean;
  /** Unread only stopped reading after this many conversations, with more behind them. */
  unreadLooked?: number | null;
  display: MailDisplay;
  onDisplay: (patch: Partial<MailDisplay>) => void;
  /** The Inbox's tabs (Tabs layout only). */
  tabs: {
    shown: readonly V4TabDef[];
    current: MailTab;
    candidates: readonly SavedSearch[];
    searchTabCount: number;
    onSelect: (tab: MailTab) => void;
    onRemove: (def: V4TabDef) => void;
    onAdd: (search: SavedSearch) => void;
    onManageSubscriptions?: () => void;
  } | null;
  layout: V4ListLayout;
  items: readonly V4Item[];
  cards: readonly V4Card[] | null;
  ctx: V4RowContext;
  onDoneAll: (ids: string[]) => void;
  onUnfold: (section: V4Section) => void;
  /** Sections' and Cards' Newsletters menu: Manage subscriptions (S9). */
  onManageSubscriptions?: () => void;
  onNearEnd?: () => void;
  group: {
    row: GroupedRow;
    backLabel: string;
    onBack: () => void;
    onUngroup: () => void;
    onGroupDomain: () => void;
    onOpenSettings: () => void;
  } | null;
  body: V4CentreBody;
  /** The lines under the header (couldn't load, offline, first sync). */
  lines: ReactNode;
  /** Under the rows: "6 conversations from Northwind Studio aren't shown until it loads." */
  note?: string | null;
  /** After the rows: the end of an account's Archive (2a:places-backfill, MV4-9). */
  footer?: ReactNode;
  /** Full: the reader has the card (an open email, a new email, Subscriptions). */
  readerOpen: boolean;
  backLabel: string;
  /** "‹ Inbox Esc" over the reader: not while a new email holds it (its own Esc closes it). */
  canBack: boolean;
  onBack: () => void;
  reader: () => ReactNode;
  readerRef: RefObject<HTMLElement | null>;
  /** Set aside's page (MV4-6), in place of the list and the reader. */
  aside?: ReactNode;
  /** Mail's search (MV4-8): its field in the header, its line and what fills the list. */
  search?: V4SearchSlot | null;
  /** The dialogs the list owns (the keys sheet). */
  children?: ReactNode;
  /** The Inbox's ⋯ beside Display: Done everything older than… (call 162). */
  inboxMenu?: ReactNode;
};

/** Unread only left nothing (Mike's list 13): say so, and offer the rest back. */
function UnreadEmpty({ looked }: { looked?: number | null }) {
  return (
    <div
      role="status"
      data-unread-empty
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-8 text-center"
    >
      <h3 className="font-display text-base font-semibold text-foreground">
        {looked
          ? `Nothing unread in the newest ${looked.toLocaleString("en-US")}`
          : "Nothing unread"}
      </h3>
      <Button variant="ghost" size="sm" onClick={() => setUnreadOnly(false)}>
        Show all
      </Button>
    </div>
  );
}

function ListBody(p: MailV4CentreProps) {
  const unreadOnly = useUnreadOnly();
  const leftNothing =
    unreadOnly &&
    p.layout !== "place" &&
    !p.search?.items &&
    p.body.kind === "rows" &&
    !p.body.arriving &&
    p.items.length === 0;
  if (!leftNothing) return <PlaceBody {...p} />;
  // Still reading pages for unread mail: rows arriving, not "Nothing unread" yet.
  return p.listHasMore ? (
    <V4SkeletonRows n={4} density={p.ctx.density} />
  ) : (
    <UnreadEmpty looked={p.unreadLooked} />
  );
}

function PlaceBody(p: MailV4CentreProps) {
  // Only while a query is on: an empty field leaves the place's list as it was.
  if (p.search?.items) return <SearchBody {...p} search={p.search} />;
  if (p.body.kind === "loading") return <V4SkeletonRows density={p.ctx.density} />;
  if (p.body.kind === "clear") return <V4ClearState facts={p.body.facts} />;
  if (p.body.kind === "other" || p.body.kind === "first")
    return <div className="flex min-h-0 flex-1 items-center justify-center p-4">{p.body.node}</div>;
  const note = p.note ? (
    <p className="px-(--panel-pad) py-3 text-sm text-subtle-foreground">{p.note}</p>
  ) : null;
  const arriving = p.body.arriving ? <V4SkeletonRows n={4} density={p.ctx.density} /> : null;
  // Every layout pages on and ends the same way (L3).
  const bottom =
    note || arriving || p.footer ? (
      <>
        {note}
        {arriving}
        {p.footer}
      </>
    ) : null;
  if (p.layout === "cards" && p.cards && !p.group)
    return (
      <V4CardsList
        cards={p.cards}
        ctx={p.ctx}
        onDoneAll={p.onDoneAll}
        onShowAll={p.onUnfold}
        onManageSubscriptions={p.onManageSubscriptions}
        onNearEnd={p.onNearEnd}
        bottom={bottom}
      />
    );
  if (p.layout === "sections" && !p.group)
    return (
      <V4SectionsList
        items={p.items}
        ctx={p.ctx}
        onDoneAll={p.onDoneAll}
        onUnfold={p.onUnfold}
        onManageSubscriptions={p.onManageSubscriptions}
        onNearEnd={p.onNearEnd}
        bottom={bottom}
      />
    );
  return (
    <V4RowsList
      items={p.items}
      ctx={p.ctx}
      label={p.group ? p.group.row.name : p.title}
      onNearEnd={p.onNearEnd}
      bottom={bottom}
    />
  );
}

/** Search's list: its own body (empty, files), else the results as rows. */
function SearchBody(p: MailV4CentreProps & { search: V4SearchSlot }) {
  if (p.search.body) return <>{p.search.body}</>;
  return (
    <V4RowsList
      items={p.search.items ?? p.items}
      ctx={p.ctx}
      label="Results"
      bottom={p.search.arriving ? <V4SkeletonRows n={3} density={p.ctx.density} /> : null}
    />
  );
}

function Header(p: MailV4CentreProps) {
  if (p.search) return <>{p.search.head}</>;
  // Values first, never `x!.prop` in a closure (docs/gotchas/email.md, React Compiler).
  const group = p.group;
  if (group) {
    const ids = group.row.rows.map((r) => r.threadId);
    return (
      <V4GroupHeader
        backLabel={group.backLabel}
        group={group.row}
        onBack={group.onBack}
        onDoneAll={() => p.onDoneAll(ids)}
        onUngroup={group.onUngroup}
        onGroupDomain={group.onGroupDomain}
        onOpenSettings={group.onOpenSettings}
      />
    );
  }
  return (
    <V4HeaderRow>
      <h2 className="mr-2 shrink-0 truncate font-display text-lg font-semibold text-foreground">
        {p.title}
      </h2>
      {p.tabs ? (
        <V4Tabs
          tabs={p.tabs.shown}
          current={p.tabs.current}
          candidates={p.tabs.candidates}
          searchTabCount={p.tabs.searchTabCount}
          onSelect={p.tabs.onSelect}
          onRemove={p.tabs.onRemove}
          onAdd={p.tabs.onAdd}
          onManageSubscriptions={p.tabs.onManageSubscriptions}
        />
      ) : (
        <span className="flex-1" />
      )}
      <V4DisplayMenu value={p.display} onChange={p.onDisplay} filterable={p.layout !== "place"} />
      {p.inboxMenu}
    </V4HeaderRow>
  );
}

export function MailV4Centre(p: MailV4CentreProps) {
  if (p.body.kind === "first")
    return (
      <div data-mail-layout="first-run" className="flex h-full min-h-0 w-full min-w-0">
        {p.body.node}
        {p.children}
      </div>
    );
  if (p.aside)
    return (
      <div data-mail-layout="set-aside" className="flex h-full min-h-0 w-full min-w-0">
        {p.aside}
        {p.children}
      </div>
    );
  const split = p.display.layout === "split";
  const listShown = split || !p.readerOpen;
  return (
    <div data-mail-layout={p.display.layout} className="flex h-full min-h-0 w-full min-w-0">
      {listShown ? (
        <section
          aria-label="Mail list"
          data-mail-pane="list"
          data-skip-target="mail-list"
          className={cn(
            "flex min-h-0 flex-col",
            split
              ? "w-[clamp(20rem,45%,26rem)] shrink-0 border-r border-hairline"
              : "min-w-0 flex-1",
          )}
        >
          <Header {...p} />
          {p.search?.items ? p.search.lines : p.lines}
          <ListBody {...p} />
        </section>
      ) : null}
      {split || p.readerOpen ? (
        <section
          ref={p.readerRef}
          aria-label="Reader"
          data-mail-pane="reader"
          className="flex min-h-0 min-w-0 flex-1 flex-col"
        >
          {split || !p.canBack ? null : (
            <div className="flex shrink-0 items-center py-(--panel-pad) pr-(--panel-pad) pl-(--panel-pad)">
              <Button
                variant="ghost"
                size="sm"
                onClick={p.onBack}
                className="gap-1.5 px-2 text-muted-foreground"
              >
                <ChevronLeft aria-hidden />
                {p.backLabel}
                <Kbd tone="inherit">Esc</Kbd>
              </Button>
            </div>
          )}
          {p.reader()}
        </section>
      ) : null}
      {p.children}
    </div>
  );
}
