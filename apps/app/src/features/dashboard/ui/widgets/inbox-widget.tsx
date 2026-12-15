// HW-18 — Inbox (W49, REPLAN §12, H51–H57, H63): Mail's own rows on Home, at
// 4×2 and 4×4. Three parts: Unread, Back today, Waiting for a reply. Narrow
// tiles stack them; what doesn't fit becomes buttons on the bottom line, pinned
// to the bottom edge (H54 a). From 860 px inside a counts column holds the big
// unread number with the other two as counts you can click; past 1700 px the
// list runs in two columns. Every state in Mail's own words. Data comes from
// the data context's "mail-home" source (the desktop engine); on the web the
// tile says "Mail lives on your Mac".

import { ChevronRight, Clock3, ExternalLink, RefreshCw, Reply, TriangleAlert } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useMinuteTick } from "@/features/calendar/ui/use-minute-tick";
import { mailCommands } from "@/features/email/commands/triage";
import { mailStore } from "@/features/email/store/mail-store";
import { EmailSnoozePicker, type PickerAnchor } from "@/features/email/ui/email-snooze-picker";
import { macAppHref } from "@/features/email/ui/email-web-view";
import {
  type EmailInboxThreadRow,
  type EmailInboxView,
  type InboxLine,
  type InboxPart,
  type InboxPartKey,
  type InboxShow,
  shapeEmailInbox,
} from "@/features/email/widget";
import { getRuntime } from "@/lib/runtime";
import { cn } from "@/lib/utils";

import {
  requestDashboardDataRefresh,
  useDashboardSource,
} from "../../context/dashboard-data-context";
import {
  BigNumber,
  ILLUSTRATIONS,
  Keep,
  LineIllustration,
  MoreLine,
  ROW_FOCUS_RING,
  SourceGate,
  Tile,
  TileList,
  useTileActions,
  useTileDensity,
  useTileLayout,
  WidgetState,
} from "../../kit";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import type { WidgetComponentProps } from "../../registry/types";
import { openModuleRoute } from "../../widget-nav";
import {
  fitInbox,
  fitInboxColumns,
  type InboxFit,
  inboxRowHeights,
  type InboxRowLayout,
} from "./inbox-fit";
import { InboxRow, type InboxRowActions } from "./inbox-row";

export const INBOX_NAME = "Inbox";
/** From this inside width rows sit in a line, the name in its own column. */
const LINE_MIN = 560;
/** From this list width a wide row may fold to one line. */
const ONE_LINE_MIN = 1100;
/** The stale line under the list. */
const STALE_H = 20;
/** Mail's system line, with and without its sentence (8 px under it included). */
const SYS_H = 44;
const SYS_BODY_H = 60;
/** "Nothing new" over the other parts, and the gap under it. */
const ZERO_NARROW_H = 48 + 16;

const PART_ICON: Record<Exclude<InboxPartKey, "unread">, typeof Clock3> = {
  back: Clock3,
  wait: Reply,
};

// ── Settings ────────────────────────────────────────────────────────────────

export type InboxConfig = { show: InboxShow; account: string | null };

/** The tile's settings (Show, Accounts), read leniently from its saved config. */
export function inboxConfig(config: Record<string, unknown>): InboxConfig {
  const show = (config.show ?? {}) as Partial<Record<keyof InboxShow, unknown>>;
  return {
    show: { back: show.back !== false, wait: show.wait !== false },
    account: typeof config.account === "string" && config.account ? config.account : null,
  };
}

// ── Opening and actions ─────────────────────────────────────────────────────

/** Open a conversation in Mail (⌘-click on the tile, a click in the box). */
export function openThread(row: EmailInboxThreadRow): void {
  openModuleRoute("/email", { thread: row.refId });
}

function openMail(): void {
  openModuleRoute("/email");
}

function retryAccount(accountId: string): void {
  void getRuntime()
    ?.email?.syncNow({ accountId })
    ?.catch(() => toast.error("Couldn't sync that account"));
}

/** The rows' one-step controls on the desktop: Mail's own commands, each with Undo. */
export function useInboxActions(enabled: boolean): {
  actions: InboxRowActions | undefined;
  picker: ReactNode;
} {
  const [snoozing, setSnoozing] = useState<{ id: string; anchor: PickerAnchor } | null>(null);
  const actions = useMemo<InboxRowActions | undefined>(() => {
    if (!enabled) return undefined;
    const undoable = (label: string, run: () => Promise<unknown>, failed: string) => {
      run()
        .then((entry) => {
          requestDashboardDataRefresh();
          if (!entry) return;
          toast(label, {
            action: {
              label: "Undo",
              onClick: () => undo(entry as Parameters<typeof mailCommands.undo>[0]),
            },
          });
        })
        .catch(() => toast.error(failed));
    };
    return {
      done: (row) =>
        undoable(
          "Done",
          () => mailCommands.apply({ kind: "done", threadIds: [row.refId] }),
          "Couldn't mark that done",
        ),
      snooze: (row, anchor) => setSnoozing({ id: row.refId, anchor }),
      // Mail shows Set aside only with an engine that has it; so does Home.
      setAside: mailStore.getState().engine?.setAside
        ? (row) =>
            undoable(
              "Set aside",
              () => mailCommands.setAside("set_aside", [row.refId]),
              "Couldn't set that aside",
            )
        : undefined,
      // Making a task asks its title in Mail's own sheet: it opens there.
      task: openThread,
    };
  }, [enabled]);
  const picker = enabled ? (
    <EmailSnoozePicker
      open={snoozing !== null}
      anchor={snoozing?.anchor ?? null}
      onOpenChange={(open) => (open ? null : setSnoozing(null))}
      onPick={(at) => {
        const id = snoozing?.id;
        setSnoozing(null);
        if (!id) return;
        mailCommands
          .apply({ kind: "snooze", threadIds: [id], args: { untilMs: at.getTime() } })
          .then((entry) => {
            requestDashboardDataRefresh();
            if (entry)
              toast("Snoozed", {
                action: { label: "Undo", onClick: () => undo(entry) },
              });
          })
          .catch(() => toast.error("Couldn't snooze that"));
      }}
    />
  ) : null;
  return { actions, picker };
}

/** Undo a Mail command from its toast, then re-read Home's mail. */
function undo(entry: Parameters<typeof mailCommands.undo>[0]): void {
  mailCommands
    .undo(entry)
    .then(requestDashboardDataRefresh)
    .catch(() => toast.error("Couldn't undo that"));
}

// ── Drawings (H52 a: line drawings from the app's greys) ────────────────────

const LINE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.25,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** An envelope waiting for its account. */
const CONNECT_DRAWING = (
  <>
    <g className={ILL_LINE} {...LINE}>
      <rect x="14" y="16" width="56" height="38" rx="4" />
      <path d="m15 19 27 19 27-19" />
    </g>
    <circle
      className={cn(ILL_DETAIL, "fill-card")}
      cx="72"
      cy="54"
      r="11"
      stroke="currentColor"
      strokeWidth="1.25"
    />
    <path className={ILL_DETAIL} {...LINE} strokeWidth={1.5} d="M72 49v10M67 54h10" />
  </>
);

/** A laptop with the mail on it. */
const WEB_DRAWING = (
  <>
    <g className={ILL_LINE} {...LINE}>
      <rect x="20" y="10" width="56" height="38" rx="3" />
      <path d="M10 54h76l-3 6H13Z" />
    </g>
    <g className={ILL_DETAIL} {...LINE}>
      <rect x="37" y="21" width="22" height="15" rx="2" />
      <path d="m38 23 10 7 10-7" />
    </g>
  </>
);

// ── Pieces ──────────────────────────────────────────────────────────────────

function sysHeight(lines: readonly InboxLine[]): number {
  return lines.reduce((t, l) => t + (l.body ? SYS_BODY_H : SYS_H), 0);
}

/** Mail's lines over the list: sign in again, couldn't sync, offline. */
function SystemLines({
  lines,
  onReconnect,
  onRetry,
}: {
  lines: readonly InboxLine[];
  onReconnect: (accountId: string) => void;
  onRetry: (accountId: string) => void;
}) {
  return (
    <>
      {lines.map((l) => {
        const warn = l.kind !== "offline";
        const Icon = l.kind === "offline" ? RefreshCw : TriangleAlert;
        return (
          <div
            key={`${l.kind}:${l.accountId ?? "all"}`}
            data-inbox-line={l.kind}
            className={cn(
              "mb-2 flex shrink-0 items-center gap-2.5 rounded-md bg-tag-chip-surface px-2.5",
              l.body ? "h-13" : "h-9",
            )}
          >
            <Icon
              aria-hidden
              className={cn(
                "size-3.5 shrink-0",
                warn ? "text-warning-text" : "text-subtle-foreground",
              )}
            />
            <span className="grid min-w-0 flex-1 text-sm leading-4.5">
              <span className="truncate font-medium text-foreground">{l.title}</span>
              {l.body ? (
                <span className="truncate text-xs text-subtle-foreground">{l.body}</span>
              ) : null}
            </span>
            {l.kind === "reconnect" && l.accountId ? (
              <Button
                type="button"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onReconnect(l.accountId!);
                }}
              >
                <Keep>Reconnect</Keep>
              </Button>
            ) : l.kind === "error" && l.accountId ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={(e) => {
                  e.stopPropagation();
                  onRetry(l.accountId!);
                }}
              >
                <Keep>Retry now</Keep>
              </Button>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

/** A part's name and its count ("Unread 12"). */
function PartLabel({ part }: { part: InboxPart }) {
  return (
    <div className="flex h-7 shrink-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground">
      <span className="truncate">{part.name}</span>
      <Keep className="font-medium text-subtle-foreground tabular-nums">{part.total}</Keep>
    </div>
  );
}

/** "N more" under a part: opens the box on that list. */
function PartMore({ count, list }: { count: number; list: InboxPartKey }) {
  const { expand, expanded } = useTileActions();
  if (count < 2) return null;
  const label = <Keep>{`${count} more`}</Keep>;
  if (expanded) {
    return (
      <div className="flex h-6 shrink-0 items-center text-xs text-subtle-foreground tabular-nums">
        {label}
      </div>
    );
  }
  return (
    <div className="flex h-6 shrink-0 items-center">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          expand({ item: `list:${list}` });
        }}
        className={cn(
          "rounded-sm text-xs text-subtle-foreground tabular-nums hover:text-foreground",
          ROW_FOCUS_RING,
        )}
      >
        {label}
      </button>
    </div>
  );
}

/** Back today or Waiting for a reply as a button on the bottom line: opens the box on it. */
function PartPill({ part }: { part: InboxPart }) {
  const { expand } = useTileActions();
  const Icon = PART_ICON[part.key as Exclude<InboxPartKey, "unread">] ?? Clock3;
  return (
    <button
      type="button"
      data-inbox-pill={part.key}
      onClick={(e) => {
        e.stopPropagation();
        expand({ item: `list:${part.key}` });
      }}
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md bg-state-hover px-2 text-xs text-muted-foreground hover:text-foreground",
        ROW_FOCUS_RING,
      )}
    >
      <Icon aria-hidden className="size-3 shrink-0 text-subtle-foreground" />
      <Keep>{part.name}</Keep>
      <Keep className="font-semibold text-foreground tabular-nums">{part.total}</Keep>
    </button>
  );
}

type RowsCtx = {
  layout: InboxRowLayout;
  highlight?: string;
  actions?: InboxRowActions;
  onOpen: (row: EmailInboxThreadRow) => void;
};

function PartBlock({
  part,
  fit,
  shown,
  more,
  first,
  ctx,
}: {
  part: InboxPart;
  fit: InboxFit;
  shown: number;
  more: number;
  first: boolean;
  ctx: RowsCtx;
}) {
  return (
    <div data-inbox-part={part.key} className={cn("flex shrink-0 flex-col", !first && "mt-2")}>
      {fit.labels ? <PartLabel part={part} /> : null}
      {part.rows.slice(0, shown).map((row) => (
        <InboxRow
          key={row.refId}
          row={row}
          layout={ctx.layout}
          lines={fit.lines}
          height={fit.height}
          unread={part.key === "unread"}
          highlight={ctx.highlight === row.refId}
          actions={ctx.actions}
          onOpen={ctx.onOpen}
        />
      ))}
      <PartMore count={more} list={part.key} />
    </div>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

/** "Nothing new" with its drawing: beside it on narrow tiles, above it on wide ones. */
function InboxZero({ wide }: { wide?: boolean }) {
  return (
    <div
      data-inbox-zero
      className={cn(
        "flex shrink-0",
        wide ? "flex-col items-start gap-4.5" : "h-12 flex-row items-center gap-4",
      )}
    >
      <LineIllustration drawing={ILLUSTRATIONS.empty} width={wide ? 88 : 64} />
      <p className="text-md text-muted-foreground">Nothing new</p>
    </div>
  );
}

// ── Views ───────────────────────────────────────────────────────────────────

export type InboxBodyProps = {
  view: EmailInboxView;
  /** "Updated 10:31" when the last read failed. */
  stale?: ReactNode;
  /** The row the box opened on (H26 a). */
  highlight?: string;
  noSnippets?: boolean;
  actions?: InboxRowActions;
  onOpen?: (row: EmailInboxThreadRow) => void;
  onReconnect?: (accountId: string) => void;
  onRetry?: (accountId: string) => void;
  onConnect?: () => void;
};

/** Under 860 px inside: the parts stack; what doesn't fit becomes buttons on the bottom line. */
function NarrowView(p: InboxBodyProps) {
  const layout = useTileLayout();
  const heights = inboxRowHeights(useTileDensity());
  const { view } = p;
  const rowLayout: InboxRowLayout = layout.inner.width >= LINE_MIN ? "line" : "stack";
  const ctx: RowsCtx = {
    layout: rowLayout,
    highlight: p.highlight,
    actions: p.actions,
    onOpen: p.onOpen ?? openThread,
  };
  const room = layout.inner.height - sysHeight(view.lines) - (p.stale ? STALE_H : 0);
  const zero = view.unread.total === 0;
  const all = zero ? [view.back, view.wait] : [view.unread, view.back, view.wait];
  const opts = {
    titleHidden: !layout.title,
    oneLineOK: layout.inner.width >= ONE_LINE_MIN,
    noSnippets: p.noSnippets,
    forceLabels: zero,
  };
  let fit = fitInbox(
    all.map((x) => ({ key: x.key, total: x.total, rows: x.rows.length })),
    room - (zero ? ZERO_NARROW_H : 0),
    rowLayout,
    heights,
    opts,
  );
  // At inbox zero, a part that can't show all its rows becomes a button too.
  if (zero && fit.parts[0]?.more) {
    fit = { ...fit, parts: [], links: all.filter((x) => x.total > 0).map((x) => x.key) };
  }
  const byKey = (k: InboxPartKey) => all.find((x) => x.key === k)!;
  const footMore = fit.parts[0]?.moreInFoot ? fit.parts[0].more : 0;
  return (
    <TileList>
      <SystemLines
        lines={view.lines}
        onReconnect={p.onReconnect ?? openMail}
        onRetry={p.onRetry ?? retryAccount}
      />
      {zero ? (
        <div className="mb-4 shrink-0">
          <InboxZero />
        </div>
      ) : null}
      {fit.parts.map((f, i) => (
        <PartBlock
          key={f.key}
          part={byKey(f.key)}
          fit={fit}
          shown={f.shown}
          more={f.moreInFoot ? 0 : f.more}
          first={i === 0}
          ctx={ctx}
        />
      ))}
      <StaleLine stale={p.stale} />
      {fit.links.length > 0 || footMore > 1 ? (
        <MoreLine count={footMore} name={layout.title ? undefined : INBOX_NAME}>
          {fit.links.map((k) => (
            <PartPill key={k} part={byKey(k)} />
          ))}
        </MoreLine>
      ) : null}
    </TileList>
  );
}

/** From 860 px inside: the counts column (H51 a) and the unread list beside it. */
function CountsColumn({ view }: { view: EmailInboxView }) {
  const layout = useTileLayout();
  const { expand } = useTileActions();
  const width = layout.leftWidth;
  const bigH = Math.min(132, Math.max(64, Math.min(layout.inner.height * 0.3, width * 0.56)));
  const others = [view.back, view.wait].filter((x) => x.total > 0);
  return (
    <div
      data-inbox-counts
      className="flex min-h-0 shrink-0 flex-col"
      // The column's width is geometry from the tile's layout.
      style={{ width }}
    >
      <span className="block text-foreground">
        <BigNumber
          value={String(view.unread.total)}
          maxWidth={width}
          maxHeight={bigH}
          className="font-light tracking-tight"
        />
      </span>
      <p className="mt-2.5 text-base text-muted-foreground">unread</p>
      {others.length > 0 ? (
        <div className="mt-7 grid gap-0.5">
          {others.map((part) => {
            const Icon = PART_ICON[part.key as Exclude<InboxPartKey, "unread">] ?? Clock3;
            return (
              <button
                key={part.key}
                type="button"
                data-inbox-count={part.key}
                onClick={(e) => {
                  e.stopPropagation();
                  expand({ item: `list:${part.key}` });
                }}
                className={cn(
                  "-mx-2 flex h-8 items-center gap-2 rounded-md px-2 text-sm whitespace-nowrap text-muted-foreground hover:bg-state-hover hover:text-foreground",
                  ROW_FOCUS_RING,
                )}
              >
                <Icon aria-hidden className="size-3.5 shrink-0 text-subtle-foreground" />
                <span className="min-w-0 flex-1 truncate text-left">{part.name}</span>
                <Keep className="font-semibold text-foreground tabular-nums">{part.total}</Keep>
                <ChevronRight aria-hidden className="size-3 shrink-0 text-subtle-foreground" />
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function WideView(p: InboxBodyProps) {
  const layout = useTileLayout();
  const heights = inboxRowHeights(useTileDensity());
  const { view } = p;
  const ctx: RowsCtx = {
    layout: "line",
    highlight: p.highlight,
    actions: p.actions,
    onOpen: p.onOpen ?? openThread,
  };
  const room = layout.inner.height - sysHeight(view.lines) - (p.stale ? STALE_H : 0);
  const part = view.unread;
  let list: ReactNode;
  if (part.total === 0) {
    list = <InboxZero wide />;
  } else if (layout.columns === 2) {
    const colLines = p.noSnippets ? 1 : 2;
    const h = heights.line[colLines - 1]!;
    const cols = fitInboxColumns(part.total, part.rows.length, room, h);
    const shown = part.rows.slice(0, cols.shown);
    const column = (rows: EmailInboxThreadRow[]) => (
      <div className="flex min-w-0 flex-1 flex-col">
        {rows.map((row) => (
          <InboxRow
            key={row.refId}
            row={row}
            layout="line"
            lines={colLines}
            height={h}
            unread
            highlight={ctx.highlight === row.refId}
            actions={ctx.actions}
            onOpen={ctx.onOpen}
          />
        ))}
      </div>
    );
    list = (
      <>
        <div data-inbox-columns className="flex shrink-0 gap-10">
          {column(shown.slice(0, cols.perColumn))}
          {column(shown.slice(cols.perColumn))}
        </div>
        <PartMore count={cols.more} list="unread" />
      </>
    );
  } else {
    const fit = fitInbox(
      [{ key: "unread", total: part.total, rows: part.rows.length }],
      room,
      "line",
      heights,
      { noLabels: true, oneLineOK: layout.rightWidth >= ONE_LINE_MIN, noSnippets: p.noSnippets },
    );
    const f = fit.parts[0];
    list = f ? (
      <PartBlock part={part} fit={fit} shown={f.shown} more={f.more} first ctx={ctx} />
    ) : null;
  }
  return (
    <>
      <CountsColumn view={view} />
      <TileList>
        <SystemLines
          lines={view.lines}
          onReconnect={p.onReconnect ?? openMail}
          onRetry={p.onRetry ?? retryAccount}
        />
        {list}
        <StaleLine stale={p.stale} />
      </TileList>
    </>
  );
}

/** The first sync: Mail's line and quiet rows where the mail will be (no motion, H62 b). */
function FirstSync() {
  const layout = useTileLayout();
  const n = Math.max(0, Math.floor((layout.inner.height - 28) / 54));
  return (
    <div data-inbox-first className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-7 shrink-0 items-center gap-2 text-xs font-medium text-muted-foreground">
        <RefreshCw aria-hidden className="size-3.5 shrink-0 text-subtle-foreground" />
        <span className="truncate">
          Getting your newest mail. History follows in the background
        </span>
      </div>
      {Array.from({ length: n }, (_, i) => (
        // Placeholder rows: their order never changes.
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
        <div key={i} aria-hidden className="flex h-13.5 shrink-0 items-start gap-3.5 pt-1.25">
          <span className="size-5.5 shrink-0 rounded-full bg-state-hover" />
          <span className="grid flex-1 gap-3 pt-1.25">
            <span className={cn("h-2.5 rounded-full bg-state-hover", SKELETON_W[i % 5]![0])} />
            <span
              className={cn("h-2.5 rounded-full bg-state-hover opacity-60", SKELETON_W[i % 5]![1])}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

const SKELETON_W: readonly (readonly [string, string])[] = [
  ["w-2/5", "w-3/4"],
  ["w-1/3", "w-3/5"],
  ["w-2/5", "w-4/5"],
  ["w-1/3", "w-2/3"],
  ["w-2/5", "w-3/5"],
];

/** Inbox's tile, drawn from the shaped view: pure, for stories and tests. */
/** No row in any part has a snippet: rows are one line shorter. */
const snippetless = (v: EmailInboxView) =>
  ![...v.unread.rows, ...v.back.rows, ...v.wait.rows].some((r) => r.snippet);

/** Under 300 px inside, only the first account's line shows, without its body. */
const SYS_ROOM_MIN = 300;

export function InboxBody(props: InboxBodyProps) {
  const layout = useTileLayout();
  const lines =
    layout.inner.height < SYS_ROOM_MIN && props.view.lines.length > 0
      ? [{ ...props.view.lines[0]!, body: null }]
      : props.view.lines;
  const p: InboxBodyProps = {
    ...props,
    view: { ...props.view, lines },
    noSnippets: props.noSnippets || snippetless(props.view),
  };
  const { view } = p;
  if (view.state === "web") {
    return (
      <Tile name={INBOX_NAME}>
        <WidgetState
          kind="web"
          title="Mail lives on your Mac"
          detail="Open Moduo for Mac to see your inbox here"
          illustration={WEB_DRAWING}
          action={
            <Button asChild variant="secondary" size="sm">
              <a
                href={macAppHref()}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
              >
                <Keep>Open Moduo for Mac</Keep>
                <ExternalLink aria-hidden className="size-3.5" />
              </a>
            </Button>
          }
        />
      </Tile>
    );
  }
  if (view.state === "connect") {
    return (
      <Tile name={INBOX_NAME}>
        <WidgetState
          kind="notConnected"
          title="Connect your mail"
          detail="Mail stays on this Mac. The newest mail is readable in about ten seconds"
          illustration={CONNECT_DRAWING}
          action={
            <Button
              type="button"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                (p.onConnect ?? openMail)();
              }}
            >
              <Keep>Connect an account</Keep>
            </Button>
          }
        />
      </Tile>
    );
  }
  if (view.state === "first") {
    return (
      <Tile name={INBOX_NAME}>
        <FirstSync />
      </Tile>
    );
  }
  return (
    <Tile name={INBOX_NAME}>{layout.split ? <WideView {...p} /> : <NarrowView {...p} />}</Tile>
  );
}

// ── Data ────────────────────────────────────────────────────────────────────

/** The tile's view: the "mail-home" source, shaped by its settings and the minute. */
export function useInboxView(config: Record<string, unknown>) {
  const source = useDashboardSource("mailHome");
  const nowMs = useMinuteTick();
  const { show, account } = inboxConfig(config);
  const { back, wait } = show;
  const view = useMemo(
    () => shapeEmailInbox(source.data, { now: new Date(nowMs), account, show: { back, wait } }),
    [source.data, nowMs, account, back, wait],
  );
  return { view, source, nowMs };
}

/** The Home tile: the source's states, then the body. */
export function InboxWidget({ widget, canWrite }: WidgetComponentProps) {
  const { view, source, nowMs } = useInboxView(widget.config);
  const { actions, picker } = useInboxActions(canWrite && view.state === "ready");
  return (
    <>
      <SourceGate
        source={source}
        tile={{ name: INBOX_NAME }}
        isEmpty={false}
        empty={{ title: "Nothing new" }}
        errorTitle="Couldn't load your mail"
        now={new Date(nowMs)}
      >
        {(stale) => <InboxBody view={view} stale={stale} actions={actions} />}
      </SourceGate>
      {picker}
    </>
  );
}
