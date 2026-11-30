// The one feed at the bottom of the detail panel (Tasks v3 §9, default q;
// research views-board-detail §9): comments and the quiet activity trail in
// one list, oldest first like a thread, then the composer. In the panel the
// composer is pinned under the scrolling body (the host's `composerSlot`), so
// it's always in reach; on the full page it ends the feed (MOD-129). No
// "Created by · Updated" line under it: the trail's first and last lines say
// both (MOD-129).
//
// - "All · Comments" in the header, a quiet switch at the title's size, on
//   Comments until you pick All (MOD-157: most people only want the talk);
//   your pick is remembered per person on this device.
// - One person's changes within 10 minutes merge ("changed due, priority and
//   2 more", click to see each); runs of changes between comments fold into
//   "Show 12 earlier changes", and after the last comment the latest five
//   show (`TAIL_VISIBLE`).
// - Comments: edit your own ("edited"), delete with an 8 s Undo and no
//   tombstone (yours, or anyone's with Full access to the project), reactions
//   (any emoji, your quick row first; CV-7c) that never notify. No threads.
// Comments go through the spine's ops (`comments_op_*`); the thread re-reads
// whenever the store sees one of this task's comments change (an edit, a
// reaction, a delete elsewhere).
//
// `EntityFeed` is the feed itself, for any item with a trail and a thread;
// `TaskFeed` feeds it a task's trail and words. `ChangeFeed` is the trail
// alone, for an item without comments (an event).

import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import type { AppAvatarKind } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FeedItem as FeedLine } from "@/components/ui/feed";
import { IconButton } from "@/components/ui/icon-button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { ModuoRuntime, SpineComment } from "@/lib/runtime.types";
import { undoToast } from "@/lib/undo-toast";

import { appActorKind, diActorName, isDiActor } from "../../spine/activity";
import { commentAuthorName, editableComment } from "../../spine/comments";
import { useCommentPeople } from "../../spine/hooks/use-comment-people";
import { type CommentThread, useCommentThread } from "../../spine/hooks/use-comment-thread";
import { useReferences } from "../../spine/references/context";
import { referencesInText } from "../../spine/references/text";
import { useCommentReactions } from "../../spine/ui/comment-reactions";
import {
  CommentAvatar,
  CommentBody,
  CommentCard,
  CommentComposer,
  type ComposerTeam,
} from "../../spine/ui/comments-panel";
import { activityActorName, activityLine } from "../activity";
import {
  buildFeed,
  type FeedFilter,
  type FeedItem,
  type FeedRow,
  feedTime,
  foldLabel,
  mergedLine,
  shapeFeed,
} from "../feed";
import { formatTimestamp } from "../helpers";
import type { ActivityEntry, Task, Team } from "../model";
import {
  useTaskCommands,
  useTasksActivityStamp,
  useTasksSelector,
  useTasksUserId,
} from "../tasks-context";

const NO_ACTIVITY: ActivityEntry[] = [];
const NO_TEAMS: Team[] = [];
const NO_COMMENTS: SpineComment[] = [];

type Props = {
  task: Task;
  runtime: ModuoRuntime | null;
  workspaceId: string | null;
  /** Full access to the task's project: delete anyone's comment (the server decides). */
  canRemoveAny?: boolean;
  /**
   * Where the composer shows (MOD-129): the panel's spot pinned under its
   * scrolling body; `null` while that spot isn't mounted yet. Absent (the
   * full page): at the end of the feed.
   */
  composerSlot?: HTMLElement | null;
};

// ── the remembered filter ─────────────────────────────────────────────────────

const FILTER_KEY = "moduo:task-feed-filter";

/** Comments unless you picked All on this device (MOD-157). */
function readFilter(userId: string | null): FeedFilter {
  try {
    const v = localStorage.getItem(`${FILTER_KEY}:${userId ?? "anon"}`);
    return v === "all" ? "all" : "comments";
  } catch {
    return "comments";
  }
}

function writeFilter(userId: string | null, filter: FeedFilter) {
  try {
    localStorage.setItem(`${FILTER_KEY}:${userId ?? "anon"}`, filter);
  } catch {
    // A private window or blocked storage: the switch still works for this view.
  }
}

/** How a feed says its trail: the line after the name, and the name. */
export type FeedWords = {
  line: (entry: ActivityEntry) => string;
  actor: (entry: ActivityEntry, currentUserId: string | null) => string;
};

const TASK_WORDS: FeedWords = { line: activityLine, actor: activityActorName };

export function TaskFeed({
  task,
  runtime,
  workspaceId,
  canRemoveAny = false,
  composerSlot,
}: Props) {
  const { loadActivity } = useTaskCommands();
  const activityStamp = useTasksActivityStamp();
  const currentUserId = useTasksUserId();
  const allTeams = useTasksSelector((d) => d.bundle.teams ?? NO_TEAMS);
  const [activity, setActivity] = useState<ActivityEntry[]>(NO_ACTIVITY);
  // TV-D13: `@Design` in a comment tells Design's members once.
  const teams = useMemo<ComposerTeam[]>(
    () => allTeams.map((t) => ({ id: t.id, name: t.name, mark: t.mark, color: t.color })),
    [allTeams],
  );

  // ActivityStamp re-reads the trail after an op.
  useEffect(() => {
    let cancelled = false;
    void loadActivity(task.id)
      .then((rows) => {
        if (!cancelled) setActivity(rows);
      })
      .catch(() => {
        if (!cancelled) setActivity(NO_ACTIVITY);
      });
    return () => {
      cancelled = true;
    };
  }, [task.id, activityStamp, loadActivity]);

  // Something changed on the task, or one of its comments changed anywhere
  // (an edit, a reaction, a delete; the store hears them live).
  const commentStamp = useTasksSelector((_, snap) => snap.commentStamps?.get(task.id) ?? "");

  return (
    <EntityFeed
      entity={{ type: "task", id: task.id, label: task.title, icon: "task" }}
      createOp="tasks.create"
      created={{
        at: task.createdAt,
        actorId: task.creatorUnknown || !task.creatorId ? null : task.creatorId,
      }}
      activity={activity}
      words={TASK_WORDS}
      runtime={runtime}
      workspaceId={workspaceId}
      currentUserId={currentUserId}
      teams={teams}
      canComment={!!runtime && !!workspaceId && !task.id.startsWith("tmp-")}
      canRemoveAny={canRemoveAny}
      composerSlot={composerSlot}
      commentLabel="Comment on this task"
      reloadKey={`${activityStamp}|${commentStamp}`}
    />
  );
}

type EntityFeedProps = {
  entity: { type: string; id: string; label: string; icon: string };
  /** The op that records its creation, and the row's own creation when the trail lacks it. */
  createOp: string;
  created: { at: string; actorId: string | null };
  activity: ActivityEntry[];
  words: FeedWords;
  runtime: ModuoRuntime | null;
  workspaceId: string | null;
  currentUserId: string | null;
  teams: ComposerTeam[];
  canComment: boolean;
  canRemoveAny?: boolean;
  composerSlot?: HTMLElement | null;
  commentLabel: string;
  /** Changes when the thread should be read again (not on mount: it reads itself then). */
  reloadKey: string;
};

/** The feed: "Activity" with All · Comments, the trail and comments, then the composer. */
export function EntityFeed({
  entity,
  createOp,
  created,
  activity,
  words,
  runtime,
  workspaceId,
  currentUserId,
  teams,
  canComment,
  canRemoveAny = false,
  composerSlot,
  commentLabel,
  reloadKey,
}: EntityFeedProps) {
  const [filter, setFilterState] = useState<FeedFilter>(() => readFilter(currentUserId));
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const people = useCommentPeople();
  const thread = useCommentThread({
    runtime,
    workspaceId,
    entityType: entity.type,
    entityId: entity.id,
    entityLabel: entity.label,
    entityIcon: entity.icon,
    currentUserId,
  });
  const reloadThread = thread.reload;

  const setFilter = (next: FeedFilter) => {
    setFilterState(next);
    writeFilter(currentUserId, next);
  };

  const seen = useRef(reloadKey);
  useEffect(() => {
    if (seen.current === reloadKey) return;
    seen.current = reloadKey;
    reloadThread();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key is the trigger
  }, [reloadKey]);

  const createdAt = created.at;
  const createdBy = created.actorId;
  const feed = useMemo(
    () =>
      buildFeed({
        id: entity.id,
        createOp,
        created: { at: createdAt, actorId: createdBy },
        activity,
        comments: thread.comments,
      }),
    [entity.id, createOp, createdAt, createdBy, activity, thread.comments],
  );
  const rows = shapeFeed(feed, filter, opened);
  const selfName = currentUserId ? people.nameOf(currentUserId) : null;
  // `@` in a comment names things too (RF-1): the registry, under its RLS,
  // never this item itself. Stored as references, never titles.
  const selfType = entity.type;
  const selfId = entity.id;
  const referenceSearch = useMemo(
    () =>
      runtime && workspaceId
        ? {
            search: async (query: string) => {
              const records = await runtime.spine.searchEntities({
                workspaceId,
                query,
                limit: 7,
              });
              return records
                .filter((r) => !(r.type === selfType && r.id === selfId))
                .map((r) => ({ ref: { type: r.type, id: r.id }, label: r.label, icon: r.icon }));
            },
          }
        : undefined,
    [runtime, workspaceId, selfType, selfId],
  );

  const open = (id: string) => setOpened((prev) => new Set(prev).add(id));

  const render = (row: FeedRow) => {
    switch (row.kind) {
      case "comment":
        return (
          <CommentItem
            key={row.id}
            comment={row.comment}
            thread={thread}
            currentUserId={currentUserId}
            canRemoveAny={canRemoveAny}
            selfName={selfName}
            referenceSearch={referenceSearch}
            teams={teams}
          />
        );
      default:
        return trailRow(row, { currentUserId, words, opened, open });
    }
  };

  const composer = canComment ? (
    <CommentComposer
      people={people.mentionable}
      aria-label={commentLabel}
      placeholder="Leave a comment…"
      references={referenceSearch}
      teams={teams}
      onSubmit={(body, mentionedUserIds, mentionedTeamIds) =>
        thread.post({ body, mentionedUserIds, mentionedTeamIds })
      }
    />
  ) : null;

  return (
    <section aria-label="Comments and activity" className="flex flex-col gap-2.5">
      <div className="flex min-h-(--ctrl-h-sm) items-center justify-between gap-2">
        <h3 className="font-sans text-sm font-medium text-foreground">Activity</h3>
        {/* round-2b `.shead .fseg`, at the title's 13 px (MOD-157). */}
        <SegmentedControl
          size="xs"
          aria-label="Show"
          value={filter}
          onValueChange={(v) => setFilter(v === "comments" ? "comments" : "all")}
          items={[
            { value: "all", label: "All" },
            { value: "comments", label: "Comments" },
          ]}
        />
      </div>
      {rows.map(render)}
      {/* Comments on and none yet (most tasks, MOD-157): one quiet line, so the
          header doesn't sit over nothing; the changes are a click away on All.
          Not when the read failed: then the Retry line below says so. */}
      {filter === "comments" && rows.length === 0 && !thread.loading && !thread.failed ? (
        <p className="font-sans text-xs text-muted-foreground">No comments yet.</p>
      ) : null}
      {thread.failed ? (
        <p className="font-sans text-xs text-muted-foreground">
          Comments didn’t load.{" "}
          <Button
            variant="ghost"
            size="sm"
            onClick={thread.reload}
            className="-my-1 px-1.5 font-sans text-xs font-normal text-muted-foreground"
          >
            Retry
          </Button>
        </p>
      ) : null}
      {composerSlot === undefined ? composer : null}
      {/* Pinned in the panel: still this feed's, so it keeps the thread. */}
      {composerSlot && composer ? createPortal(composer, composerSlot) : null}
    </section>
  );
}

/**
 * The trail alone, under "Activity": for an item that has a history but no
 * talk (an event: its talk happens in the meeting, its chat or a linked
 * task). Same lines, merging and folds as the feed's All.
 */
export function ChangeFeed({
  id,
  createOp,
  created,
  activity,
  words,
  currentUserId,
}: {
  id: string;
  createOp: string;
  created: { at: string; actorId: string | null };
  activity: ActivityEntry[];
  words: FeedWords;
  currentUserId: string | null;
}) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const createdAt = created.at;
  const createdBy = created.actorId;
  const feed = useMemo(
    () =>
      buildFeed({
        id,
        createOp,
        created: { at: createdAt, actorId: createdBy },
        activity,
        comments: NO_COMMENTS,
      }),
    [id, createOp, createdAt, createdBy, activity],
  );
  const open = (rowId: string) => setOpened((prev) => new Set(prev).add(rowId));
  return (
    <section aria-label="Activity" className="flex flex-col gap-2.5">
      <h3 className="flex min-h-(--ctrl-h-sm) items-center font-sans text-sm font-medium text-foreground">
        Activity
      </h3>
      {shapeFeed(feed, "all", opened).map((row) =>
        trailRow(row, { currentUserId, words, opened, open }),
      )}
    </section>
  );
}

/** A trail row (a line, a merged run or a fold); comments are the feed's own. */
function trailRow(
  row: FeedRow,
  {
    currentUserId,
    words,
    opened,
    open,
  }: {
    currentUserId: string | null;
    words: FeedWords;
    opened: ReadonlySet<string>;
    open: (id: string) => void;
  },
) {
  switch (row.kind) {
    case "line":
      return <TrailLine key={row.id} item={row.item} currentUserId={currentUserId} words={words} />;
    case "merged":
      return (
        <MergedLine
          key={row.id}
          entries={row.entries}
          at={row.at}
          currentUserId={currentUserId}
          words={words}
          expanded={opened.has(row.id)}
          onExpand={() => open(row.id)}
        />
      );
    case "fold":
      return (
        <Button
          key={row.id}
          variant="ghost"
          size="sm"
          onClick={() => open(row.id)}
          className="-ms-2 self-start font-sans text-xs font-normal text-muted-foreground"
        >
          {foldLabel(row.count)}
        </Button>
      );
    case "comment":
      return null;
  }
}

// ── trail lines ───────────────────────────────────────────────────────────────

function TrailLine({
  item,
  currentUserId,
  words,
}: {
  item: FeedItem;
  currentUserId: string | null;
  words: FeedWords;
}) {
  const people = useCommentPeople();
  if (item.kind === "created") {
    const who = item.actorId ? people.personOf(item.actorId) : null;
    const name =
      item.actorId && item.actorId === currentUserId
        ? "You"
        : item.actorId
          ? (who?.name ?? "A former member")
          : null;
    return (
      <FeedEvent person={who} time={feedTime(item.at)} title={formatTimestamp(item.at)}>
        {name ? (
          <>
            <b className="font-medium text-foreground">{name}</b> created this
          </>
        ) : (
          "Created"
        )}
      </FeedEvent>
    );
  }
  if (item.kind === "activity") {
    const app = appActorKind(item.entry);
    const di = diAvatarOf(item.entry);
    return (
      <FeedEvent
        app={app}
        di={di}
        person={!app && !di && item.entry.actorId ? people.personOf(item.entry.actorId) : null}
        time={feedTime(item.at)}
        title={formatTimestamp(item.at)}
      >
        <b className="font-medium text-foreground">{words.actor(item.entry, currentUserId)}</b>{" "}
        {words.line(item.entry)}
      </FeedEvent>
    );
  }
  return null;
}

/** A D.I.'s change (ANW-3) draws the round "D.I." avatar, keyed on the D.I.'s id. */
function diAvatarOf(entry: ActivityEntry): { name: string; id: string | null } | null {
  return isDiActor(entry) ? { name: diActorName(entry), id: entry.actorId } : null;
}

/** One person's changes within 10 minutes: one line, each change on a click. */
function MergedLine({
  entries,
  at,
  currentUserId,
  words,
  expanded,
  onExpand,
}: {
  entries: ActivityEntry[];
  at: string;
  currentUserId: string | null;
  words: FeedWords;
  expanded: boolean;
  onExpand: () => void;
}) {
  const people = useCommentPeople();
  const first = entries[0] as ActivityEntry;
  if (expanded) {
    return (
      <>
        {entries.map((entry) => (
          <TrailLine
            key={entry.id}
            item={{ kind: "activity", id: entry.id, at: entry.createdAt, entry }}
            currentUserId={currentUserId}
            words={words}
          />
        ))}
      </>
    );
  }
  // One actor per merged run (`feed.ts` keys runs on the actor), so the first speaks for all.
  const app = appActorKind(first);
  const di = diAvatarOf(first);
  return (
    <FeedEvent
      app={app}
      di={di}
      person={!app && !di && first.actorId ? people.personOf(first.actorId) : null}
      time={feedTime(at)}
      title={formatTimestamp(at)}
    >
      <b className="font-medium text-foreground">{words.actor(first, currentUserId)}</b>{" "}
      <button
        type="button"
        onClick={onExpand}
        aria-label={`${mergedLine(entries)}. Show each change`}
        className="hit-min inline rounded-sm text-left underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {mergedLine(entries)}
      </button>
    </FeedEvent>
  );
}

/**
 * One quiet trail line: avatar, "**Name** did this", when (the kit's FeedItem).
 * A change made over an API key (`app` "app") shows the plug, Moduo's own
 * (`app` "moduo": a catch-up, a waiting-on that came in) the Moduo mark, never the "?" a
 * former member gets (MOD-149 and its follow-up).
 */
function FeedEvent({
  person,
  app = null,
  di = null,
  time,
  title,
  children,
}: {
  person: { id?: string; name: string; avatarUrl: string | null } | null;
  app?: AppAvatarKind | null;
  /** A D.I.'s change (ANW-3): the round avatar showing "D.I.". */
  di?: { name: string; id: string | null } | null;
  time: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <FeedLine
      avatar={<CommentAvatar person={person} app={app} di={di} />}
      time={time}
      timeTitle={title}
    >
      {children}
    </FeedLine>
  );
}

// ── comments ──────────────────────────────────────────────────────────────────

function CommentItem({
  comment,
  thread,
  currentUserId,
  canRemoveAny,
  selfName,
  referenceSearch,
  teams,
}: {
  comment: SpineComment;
  thread: CommentThread;
  currentUserId: string | null;
  canRemoveAny: boolean;
  selfName: string | null;
  referenceSearch: React.ComponentProps<typeof CommentComposer>["references"];
  teams: ComposerTeam[];
}) {
  const people = useCommentPeople();
  // `@Design` reads as a mention too (TV-D13).
  const mentionNames = useMemo(
    () => [...people.names, ...teams.map((t) => t.name)],
    [people.names, teams],
  );
  const [editing, setEditing] = useState(false);
  const mine =
    comment.authorKind === "user" && !!currentUserId && comment.createdBy === currentUserId;
  const canRemove = mine || canRemoveAny;
  // What the body names, so an edit starts from `@Title` (not a stored URI).
  const refs = useMemo(
    () => (editing ? referencesInText(comment.body) : []),
    [editing, comment.body],
  );
  const stateOf = useReferences(refs);

  const remove = () => {
    void thread
      .remove(comment.id)
      .then(() => {
        undoToast("Comment deleted", {
          onUndo: () => {
            void thread.restore(comment.id).catch((e: unknown) => {
              toast.error(e instanceof Error ? e.message : "Couldn’t bring the comment back.");
            });
          },
        });
      })
      .catch((e: unknown) => {
        toast.error(e instanceof Error ? e.message : "Couldn’t delete the comment.");
      });
  };

  // CV-7c: the kit's reactions with your quick row (any emoji, never a notice).
  const reactions = useCommentReactions({ comment, thread, currentUserId, nameOf: people.nameOf });
  // A D.I.'s comment (ANW-3) keeps its person's colour; an app's has no person.
  const author =
    (comment.authorKind === "api_key" && !comment.diId) || !comment.createdBy
      ? null
      : people.personOf(comment.createdBy);

  if (editing) {
    const initial = editableComment(
      comment.body,
      (ref) => {
        const state = stateOf(ref);
        return state?.status === "ready" ? state.facts.title : null;
      },
      people.mentionable,
    );
    return (
      <CommentComposer
        people={people.mentionable}
        aria-label="Edit comment"
        references={referenceSearch}
        initial={initial}
        submitLabel="Save"
        autoFocus
        onCancel={() => setEditing(false)}
        teams={teams}
        onSubmit={async (body, mentionedUserIds, mentionedTeamIds) => {
          await thread.edit({ commentId: comment.id, body, mentionedUserIds, mentionedTeamIds });
          setEditing(false);
        }}
      />
    );
  }

  return (
    <CommentCard
      author={author}
      app={comment.authorKind === "api_key" && !comment.diId}
      di={!!comment.diId}
      authorName={commentAuthorName(comment, currentUserId, people.nameOf)}
      time={feedTime(comment.createdAt)}
      timeTitle={formatTimestamp(comment.createdAt)}
      meta={comment.editedAt ? <span title={formatTimestamp(comment.editedAt)}>edited</span> : null}
      actions={
        <>
          {reactions.button}
          {mine || canRemove ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton icon={Ellipsis} label="Comment actions" tooltip={null} size="sm" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                {mine ? (
                  <DropdownMenuItem onSelect={() => setEditing(true)}>
                    <Pencil aria-hidden />
                    Edit
                  </DropdownMenuItem>
                ) : null}
                {canRemove ? (
                  <DropdownMenuItem variant="destructive" onSelect={remove}>
                    <Trash2 aria-hidden />
                    Delete
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </>
      }
      footer={reactions.chips}
    >
      <CommentBody
        text={comment.body}
        mentionNames={mentionNames}
        selfName={selfName}
        workspaceId={comment.workspaceId}
      />
    </CommentCard>
  );
}
