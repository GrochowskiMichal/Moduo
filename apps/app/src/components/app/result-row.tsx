// One search result as a row, shared by ⌘K's palette and the Search and New bar (SN-3):
// the item's icon, its title marked where the query matched, its task ID, context and
// snippet, the file mark, the kind when it is the Top result, and its age. Recent's rows
// (GS-8) carry a remove control. Moved here from global-search-palette.tsx unchanged.

import type { SearchHit, SearchRecent } from "@contracts/search";
import { Eraser, Paperclip, X } from "lucide-react";
import type { ReactNode } from "react";

import { filesLabel } from "../../features/attachments/files";
import { resolveEntityIcon } from "../../features/spine/icon-map";
import { titleSegments } from "../../lib/palette-search";
import { type SnippetSegment, snippetSegments } from "../../lib/search-snippet";
import { formatAge } from "../../lib/time-format";
import { CommandGroup, CommandItem } from "../ui/command";
import { Eyebrow } from "../ui/eyebrow";
import { IconButton } from "../ui/icon-button";
import { MetaCount } from "../ui/meta-count";

/** ⌘K's Recent (GS-8): what you opened last in this workspace, newest first. */
export type PaletteRecent = {
  rows: SearchRecent[];
  onRemove: (row: SearchRecent) => void;
  onClear: () => void;
};

// The kind of the Top result (it stands outside its group).
export const TYPE_LABEL: Record<string, string> = {
  task: "Task",
  project: "Project",
  bucket: "Project",
  note: "Note",
  contact: "Contact",
  company: "Company",
  email: "Email",
  email_thread: "Email",
  event: "Event",
  chat_message: "Message",
  chat_channel: "Conversation",
};

export function Marked({ segments }: { segments: SnippetSegment[] }) {
  return segments.map((part, i) =>
    part.marked ? (
      <mark
        // eslint-disable-next-line react/no-array-index-key -- segments have no identity; the list is rebuilt whole
        key={i}
        className="rounded-sm bg-state-selected font-medium text-foreground"
      >
        {part.text}
      </mark>
    ) : (
      // eslint-disable-next-line react/no-array-index-key -- as above
      <span key={i}>{part.text}</span>
    ),
  );
}

export function ResultRow({
  row,
  query,
  isTop,
  taskId,
  fileCount,
  now,
  onOpen,
  ageAt,
  kind = "entity",
  trailing,
}: {
  row: SearchHit;
  query: string;
  isTop: boolean;
  taskId: string | undefined;
  fileCount: number;
  now: Date | undefined;
  onOpen: (row: SearchHit) => void;
  /** The time the age counts from: when it changed, or for Recent when you opened it. */
  ageAt: string;
  /** The row's cmdk value prefix: a Recent row is its own row (GS-8). */
  kind?: "entity" | "recent";
  /** After the age (Recent's remove control, GS-8). */
  trailing?: ReactNode;
}) {
  const Icon = resolveEntityIcon(row.entity_type, row.icon);
  const title = row.title.trim() || "Untitled";
  // The title is marked where it matched; a body hit's match is in its snippet.
  const titleParts =
    row.match === "title" || row.match === "handle"
      ? titleSegments(title, query)
      : [{ text: title, marked: false }];
  const age = ageAt ? formatAge(ageAt, now) : "";
  return (
    <CommandItem
      value={`${kind}:${row.entity_type}:${row.entity_id}`}
      onSelect={() => onOpen(row)}
      className="group/row items-start"
    >
      <Icon />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate">
            {titleParts.some((p) => p.marked) ? (
              <>
                {/* Read whole; the marked copy is for the eye (marks would
                    break the title into pieces for a screen reader). */}
                <span className="sr-only">{title}</span>
                <span aria-hidden>
                  <Marked segments={titleParts} />
                </span>
              </>
            ) : (
              title
            )}
          </span>
          {taskId ? (
            // The task's ID, as quiet as the details header's (MOD-144).
            <span
              data-slot="palette-task-id"
              className="shrink-0 font-sans text-xs whitespace-nowrap text-subtle-foreground tabular-nums"
            >
              {taskId}
            </span>
          ) : null}
          {row.archived ? (
            <Eyebrow className="shrink-0" tone="tag">
              Archived
            </Eyebrow>
          ) : null}
        </span>
        {row.context ? (
          <span className="truncate text-xs text-muted-foreground">{row.context}</span>
        ) : null}
        {row.snippet ? (
          <span data-slot="search-snippet" className="truncate text-xs text-subtle-foreground">
            <Marked segments={snippetSegments(row.snippet)} />
          </span>
        ) : null}
      </span>
      {row.entity_type === "task" ? (
        <MetaCount icon={Paperclip} count={fileCount} label={filesLabel} />
      ) : null}
      {isTop ? (
        <Eyebrow className="shrink-0" tone="tag">
          {TYPE_LABEL[row.entity_type] ?? row.entity_type}
        </Eyebrow>
      ) : null}
      {age ? (
        <span className="shrink-0 text-xs whitespace-nowrap text-subtle-foreground tabular-nums">
          {age}
        </span>
      ) : null}
      {trailing}
    </CommandItem>
  );
}

/** Recent's remove control: shown on hover and on the highlighted row; the
 *  click stays off the row (it would open the item) and focus in the input. */
export function RemoveRecent({ title, onRemove }: { title: string; onRemove: () => void }) {
  return (
    <IconButton
      icon={X}
      label={`Remove ${title.trim() || "Untitled"} from Recent`}
      tooltip={null}
      className="-my-1 shrink-0 opacity-0 group-hover/row:opacity-100 group-data-[selected=true]/row:opacity-100 focus-visible:opacity-100"
      onPointerDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation();
        onRemove();
      }}
    />
  );
}

export function RecentGroup({
  recent,
  taskIds,
  now,
  onOpen,
}: {
  recent: PaletteRecent;
  taskIds: ReadonlyMap<string, string> | null | undefined;
  now: Date | undefined;
  onOpen: (row: SearchHit) => void;
}) {
  return (
    <CommandGroup heading="Recent">
      {recent.rows.map((r) => (
        <ResultRow
          key={`${r.entity_type}:${r.entity_id}`}
          row={r}
          query=""
          isTop={false}
          taskId={r.entity_type === "task" ? taskIds?.get(r.entity_id) : undefined}
          fileCount={0}
          now={now}
          onOpen={onOpen}
          ageAt={r.last_opened_at}
          kind="recent"
          trailing={<RemoveRecent title={r.title} onRemove={() => recent.onRemove(r)} />}
        />
      ))}
      <CommandItem
        value="action:clear-recent"
        onSelect={recent.onClear}
        className="text-muted-foreground"
      >
        <Eraser />
        <span>Clear recent</span>
      </CommandItem>
    </CommandGroup>
  );
}
