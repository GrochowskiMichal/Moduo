// HW-18 — Inbox's expanded view and settings (the studio's `expanded()`): the
// header switches between Unread, Back today and Waiting for a reply (with
// their counts) and, with two or more accounts, between them; the body is the
// whole list as two-line Mail rows, the clicked row highlighted (H26 a). A
// count clicked on the tile ("list:back") opens the box on that list. A row
// opens its conversation in Mail. Settings: which parts show, and which account.

import { useId, useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { EmailInboxView, InboxPartKey } from "@/features/email/widget";

import { SourceGate, TileBoxProvider, TileList, useTileDensity, useTileLayout } from "../../kit";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";
import { ExpandedHeaderExtra } from "../expanded-view";
import { inboxRowHeights } from "./inbox-fit";
import { InboxRow } from "./inbox-row";
import { InboxBody, inboxConfig, openThread, useInboxActions, useInboxView } from "./inbox-widget";

const LISTS: readonly InboxPartKey[] = ["unread", "back", "wait"];
const ALL_ACCOUNTS = "all";

/** The list a tile click asked for ("list:back"), else the one holding the clicked row. */
function startList(view: EmailInboxView, item?: string): InboxPartKey {
  const asked = item?.startsWith("list:") ? item.slice(5) : null;
  if (asked && (LISTS as readonly string[]).includes(asked)) return asked as InboxPartKey;
  for (const key of LISTS) if (view[key].rows.some((r) => r.refId === item)) return key;
  return "unread";
}

function FullList({
  view,
  list,
  highlight,
  actions,
}: {
  view: EmailInboxView;
  list: InboxPartKey;
  highlight?: string;
  actions: ReturnType<typeof useInboxActions>["actions"];
}) {
  const layout = useTileLayout();
  const heights = inboxRowHeights(useTileDensity());
  const part = view[list];
  const lineLayout = layout.inner.width >= 560;
  if (part.rows.length === 0) {
    return (
      <p className="py-8 text-center text-md text-muted-foreground">
        {list === "unread"
          ? "Nothing new"
          : list === "back"
            ? "Nothing comes back today"
            : "Nobody to wait for"}
      </p>
    );
  }
  return (
    <TileList>
      {part.rows.map((row) => (
        <InboxRow
          key={row.refId}
          row={row}
          layout={lineLayout ? "line" : "stack"}
          lines={2}
          height={lineLayout ? heights.line[1]! : heights.stack[1]!}
          unread={list === "unread"}
          highlight={row.refId === highlight}
          actions={actions}
          onOpen={openThread}
        />
      ))}
      {part.total > part.rows.length ? (
        <p className="flex h-8 shrink-0 items-end text-xs text-subtle-foreground tabular-nums">
          {`${part.total - part.rows.length} more in Mail`}
        </p>
      ) : null}
    </TileList>
  );
}

export function InboxExpanded({ widget, item, canWrite }: ExpandedSlotProps) {
  const own = inboxConfig(widget.config);
  // The header's pick holds until Settings (in the same box) change the account.
  const saved = own.account ?? ALL_ACCOUNTS;
  const [picked, setPicked] = useState<{ base: string; value: string } | null>(null);
  const account = picked && picked.base === saved ? picked.value : saved;
  const setAccount = (value: string) => setPicked({ base: saved, value });
  const { view, source, nowMs } = useInboxView({
    ...widget.config,
    account: account === ALL_ACCOUNTS ? null : account,
  });
  const [list, setList] = useState<InboxPartKey | null>(null);
  const shown = list ?? startList(view, item);
  const { actions, picker } = useInboxActions(canWrite && view.state === "ready");
  const ready = view.state === "ready";
  const lists = LISTS.filter((k) => k === "unread" || own.show[k as "back" | "wait"]);
  return (
    <TileBoxProvider titleHidden>
      {ready ? (
        <ExpandedHeaderExtra>
          <span className="flex items-center gap-3">
            <SegmentedControl
              aria-label="List"
              size="sm"
              value={shown}
              onValueChange={(v) => setList(v as InboxPartKey)}
              items={lists.map((k) => ({
                value: k,
                label: `${view[k].name} ${view[k].total}`,
              }))}
            />
            {view.accounts.length >= 2 ? (
              <SegmentedControl
                aria-label="Account"
                size="sm"
                value={account}
                onValueChange={setAccount}
                items={[
                  { value: ALL_ACCOUNTS, label: "All accounts" },
                  ...view.accounts.map((a) => ({ value: a.id, label: a.label })),
                ]}
              />
            ) : null}
          </span>
        </ExpandedHeaderExtra>
      ) : null}
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: "Nothing new" }}
        errorTitle="Couldn't load your mail"
        now={new Date(nowMs)}
      >
        {(stale) =>
          ready ? (
            <>
              <FullList view={view} list={shown} highlight={item} actions={actions} />
              {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
            </>
          ) : (
            <InboxBody view={view} stale={stale} />
          )
        }
      </SourceGate>
      {picker}
    </TileBoxProvider>
  );
}

/** Show (Back today, Waiting for a reply) and Accounts, written through `updateConfig`. */
export function InboxSettings({ widget, updateConfig }: SettingsFormProps) {
  const own = inboxConfig(widget.config);
  const { view } = useInboxView({});
  const id = useId();
  const setShow = (key: "back" | "wait", on: boolean) =>
    updateConfig({ show: { ...own.show, [key]: on } });
  const parts: { key: InboxPartKey; name: string }[] = [
    { key: "unread", name: view.unread.name },
    { key: "back", name: view.back.name },
    { key: "wait", name: view.wait.name },
  ];
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs text-muted-foreground">Show</legend>
        {parts.map((p) => {
          const fixed = p.key === "unread";
          const checked = fixed || own.show[p.key as "back" | "wait"];
          return (
            <label
              key={p.key}
              htmlFor={`${id}-${p.key}`}
              className="flex items-center gap-2 text-sm text-foreground"
            >
              <Checkbox
                id={`${id}-${p.key}`}
                checked={checked}
                disabled={fixed}
                onCheckedChange={(v) => {
                  if (!fixed) setShow(p.key as "back" | "wait", v === true);
                }}
              />
              {p.name}
            </label>
          );
        })}
      </fieldset>
      {view.accounts.length >= 2 ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-muted-foreground">Accounts</p>
          <SegmentedControl
            aria-label="Accounts"
            size="sm"
            value={own.account ?? ALL_ACCOUNTS}
            onValueChange={(v) => updateConfig({ account: v === ALL_ACCOUNTS ? null : v })}
            items={[
              { value: ALL_ACCOUNTS, label: "All accounts" },
              ...view.accounts.map((a) => ({ value: a.id, label: a.label })),
            ]}
          />
        </div>
      ) : null}
    </div>
  );
}
