// The right panel's Project view (Tasks v3 default p, call 72a): the project
// is the context when nothing is selected inside it, and while a task fills
// the centre (call 32). TV-U16 makes it the project's overview (spec §3,
// REPLAN 16), ordered for someone opening a prepared project cold: what it is
// (state, dates, lead, client, description), how far it is ("Done this month
// · 14 · 22h"), what waits, its sections, who's on it, its files, what
// happened recently, and the ways out (time report, copy, duplicate, archive).
// No list of what's next: the project's own List sits beside it (MOD-152).
// Everything comes from the reader's own copy, so it shows only what they can
// see.

import type { ProjectState } from "@contracts/vocabularies";
import { isClosedTask, taskCategoryOf } from "@contracts/vocabularies";
import {
  Archive,
  CalendarDays,
  CircleDashed,
  Clock,
  Contact,
  Copy,
  CopyPlus,
  Ellipsis,
  FolderKanban,
  MessageSquare,
  Paperclip,
  UserRound,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";

import { TitleActions } from "../../../components/app/title-actions";
import { Button } from "../../../components/ui/button";
import { Chip } from "../../../components/ui/chip";
import { CollectionHeader } from "../../../components/ui/collection-header";
import { DetailTitle } from "../../../components/ui/detail-title";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";
import { EmptyState } from "../../../components/ui/empty-state";
import { IconButton } from "../../../components/ui/icon-button";
import { NavRowDot } from "../../../components/ui/nav-row";
import { Progress } from "../../../components/ui/progress";
import { PropertyRow } from "../../../components/ui/property-row";
import { Separator } from "../../../components/ui/separator";
import { formatDate, formatDay, formatDurationSeconds } from "../../../lib/time-format";
import { useTimeRegion } from "../../../lib/time-region";
import { cn } from "../../../lib/utils";
import { assigneeInSentence, assigneeListName } from "../assignee-options";
import { useAssignees } from "../assignees";
import { projectOverviewText } from "../list-export";
import type { Bucket, Section, Task, TaskCompletion, TaskWaitingEntry } from "../model";
import {
  clientPatch,
  doneInRange,
  projectClient,
  projectFacts,
  projectPeople,
  recentActivity,
  sectionProgress,
  tasksOfProject,
  waitingIn,
} from "../project-overview";
import { bucketDotColor } from "../sidebar";
import { reportRange } from "../time-report";
import { nowOn, useToday } from "../use-today";
import { type AddPropertyItem, AddPropertyLine } from "./add-property-line";
import { AssigneeAvatar } from "./assignee-avatar";
import {
  ProjectClientValue,
  ProjectDateValue,
  ProjectDescription,
  ProjectLeadValue,
  ProjectStateValue,
} from "./project-overview-parts";
import { TaskStatusIcon } from "./status-icon";
import { LazyTimeReportSheet } from "./time-report-sheet-lazy";
import { useProjectEditable, useProjectFiles, useProjectTime } from "./use-project-overview-data";

export { projectFacts } from "../project-overview";

/** The fields the overview edits (each one through `projects_op_update`). */
export type ProjectOverviewPatch = {
  startsOn?: string | null;
  targetOn?: string | null;
  leadId?: string | null;
  /** A person or a company (MOD-155): the row sends the one that changed. */
  clientContactId?: string | null;
  clientCompanyId?: string | null;
  description?: string | null;
};

/**
 * Chat's two places on the overview (the Chat re-plan, CH11 / CH13 / CH52):
 * the "Conversation: Acme · 3 new" line when a channel is linked to the
 * project, and the project's decisions ("Decided in Acme · Oct 12: …"), shown
 * only to people who can read that conversation. Chat's blocks pass them;
 * until then nothing renders there.
 */
export type ProjectChatSlots = {
  conversation?: ReactNode;
  decisions?: ReactNode;
};

const NO_COMPLETIONS: readonly TaskCompletion[] = [];
const NO_WAITING: readonly TaskWaitingEntry[] = [];

/**
 * The quiet optional fields, hidden until set and revealed from the shared
 * `AddPropertyLine` (the task details' "+" line and its menu, MOD-151), in
 * panel order, with the icons their values show.
 */
type Optional = "start" | "lead" | "client";
const OPTIONAL_FIELDS: readonly AddPropertyItem<Optional>[] = [
  { key: "start", label: "Start", icon: CalendarDays },
  { key: "lead", label: "Lead", icon: UserRound },
  { key: "client", label: "Client", icon: Contact },
];

export function ProjectPanel({
  project,
  tasks,
  sections,
  completions = NO_COMPLETIONS,
  waiting = NO_WAITING,
  canEdit = false,
  onSetState,
  onEdit,
  onOpenTask,
  onArchive,
  onDuplicate,
  onEditStatuses,
  onStartConversation,
  chat,
}: {
  project: Bucket | null;
  /** The reader's tasks (an archived project's when it's archived). */
  tasks: readonly Task[];
  sections: readonly Section[];
  completions?: readonly TaskCompletion[];
  waiting?: readonly TaskWaitingEntry[];
  /** Whether the reader may change the project (and it isn't archived). */
  canEdit?: boolean;
  /** Active, On hold or Done; the page asks first when Done meets open work. */
  onSetState?: (project: Bucket, state: ProjectState) => void;
  onEdit?: (projectId: string, patch: ProjectOverviewPatch) => void;
  onOpenTask?: (taskId: string) => void;
  onArchive?: (project: Bucket) => void;
  onDuplicate?: (project: Bucket) => void;
  /** The title row's ⋯ → Statuses… (TV-D9; MOD-150 moved it here from the
   *  plan header's ⋯). Shown only to someone who may edit the project. */
  onEditStatuses?: (project: Bucket) => void;
  /** The same ⋯ → Start a conversation (Chat, CV-13); absent without chat or edit access. */
  onStartConversation?: (project: Bucket) => void;
  /** Chat's slots (empty until Chat fills them). */
  chat?: ProjectChatSlots;
}) {
  if (!project || project.isSystem) {
    return (
      <EmptyState
        icon={FolderKanban}
        title="No project here"
        description="Open a project, or pick a task in one."
      />
    );
  }
  return (
    <ProjectOverview
      // A new project starts with its own revealed fields and sheet.
      key={project.id}
      project={project}
      tasks={tasks}
      sections={sections}
      completions={completions}
      waiting={waiting}
      canEdit={canEdit && !project.archivedAt}
      onSetState={onSetState}
      onEdit={onEdit}
      onOpenTask={onOpenTask}
      onArchive={onArchive}
      onDuplicate={onDuplicate}
      onEditStatuses={onEditStatuses}
      onStartConversation={onStartConversation}
      chat={chat}
    />
  );
}

function ProjectOverview({
  project,
  tasks,
  sections,
  completions,
  waiting,
  canEdit,
  onSetState,
  onEdit,
  onOpenTask,
  onArchive,
  onDuplicate,
  onEditStatuses,
  onStartConversation,
  chat,
}: {
  project: Bucket;
  tasks: readonly Task[];
  sections: readonly Section[];
  completions: readonly TaskCompletion[];
  waiting: readonly TaskWaitingEntry[];
  canEdit: boolean;
  onSetState?: (project: Bucket, state: ProjectState) => void;
  onEdit?: (projectId: string, patch: ProjectOverviewPatch) => void;
  onOpenTask?: (taskId: string) => void;
  onArchive?: (project: Bucket) => void;
  onDuplicate?: (project: Bucket) => void;
  onEditStatuses?: (project: Bucket) => void;
  onStartConversation?: (project: Bucket) => void;
  chat?: ProjectChatSlots;
}) {
  const { byId } = useAssignees();
  const region = useTimeRegion();
  const [reportOpen, setReportOpen] = useState(false);
  // Fields picked from the "+" line stay while this project is open, even
  // empty, and the one just picked opens its editor once, on mount: the task
  // details' behaviour (MOD-151), so revealing Lead keeps a revealed Start.
  const [revealed, setRevealed] = useState<ReadonlySet<Optional>>(() => new Set());
  const [opening, setOpening] = useState<Optional | null>(null);
  const reveal = (o: Optional) => {
    setRevealed((prev) => new Set(prev).add(o));
    setOpening(o);
  };
  // Tasks edit in the workspace isn't enough: a project can be shared view-only.
  const access = useProjectEditable(project.id, canEdit);
  const allowed = canEdit && access === true;
  const editable = allowed && !!onEdit;
  const edit = (patch: ProjectOverviewPatch) => onEdit?.(project.id, patch);

  const mine = useMemo(() => tasksOfProject(tasks, project.id), [tasks, project.id]);
  const facts = useMemo(() => projectFacts(tasks, project.id), [tasks, project.id]);
  const parts = useMemo(
    () => sectionProgress(tasks, project.id, sections),
    [tasks, project.id, sections],
  );
  const people = useMemo(
    () => projectPeople(tasks, project.id, project.leadId),
    [tasks, project.id, project.leadId],
  );
  const waits = useMemo(
    () => waitingIn(tasks, waiting, new Set([project.id])),
    [tasks, waiting, project.id],
  );
  const activity = useMemo(
    () => recentActivity(tasks, completions, project.id),
    [tasks, completions, project.id],
  );
  // "Done this month · 14 · 22h" (AC6.6): the same month and zone as the
  // time report, so the two always agree: the month of your saved time zone
  // (MOD-110), which turns over at that zone's midnight even while the
  // overview stays open.
  const today = useToday(region.timeZone);
  const month = useMemo(
    () => reportRange("this_month", nowOn(today), region.weekStartsOn, null, region.timeZone),
    [region.weekStartsOn, region.timeZone, today],
  );
  const doneThisMonth = useMemo(
    () => doneInRange(tasks, completions, project.id, month, region.timeZone),
    [tasks, completions, project.id, month, region.timeZone],
  );
  // Tracked totals move when anyone's time saves: the cue to read the hours again.
  const trackedStamp = mine.reduce((sum, t) => sum + (t.timeSpentSeconds || 0), 0);
  const monthSeconds = useProjectTime({
    workspaceId: project.workspaceId,
    projectId: project.id,
    from: month.from,
    to: month.to,
    zone: region.timeZone,
    stamp: trackedStamp,
  });
  const taskIds = useMemo(() => mine.map((t) => t.id), [mine]);
  const files = useProjectFiles(project.workspaceId, taskIds);
  const taskById = useMemo(() => new Map(mine.map((t) => [t.id, t])), [mine]);

  // You read "You" leading a line, "you" inside one and "Name (you)" in
  // People (MOD-137).
  const nameOf = (id: string | null | undefined) => {
    const person = id ? byId(id) : null;
    return person ? person.name : id ? "Former member" : "Someone";
  };
  const sentenceNameOf = (id: string | null | undefined) => {
    const person = id ? byId(id) : null;
    return person ? assigneeInSentence(person) : id ? "a former member" : "someone";
  };
  const listNameOf = (id: string | null | undefined) => {
    const person = id ? byId(id) : null;
    return person ? assigneeListName(person) : id ? "Former member" : "Someone";
  };
  const doneLine = `Done this month · ${doneThisMonth}${
    monthSeconds && monthSeconds > 0 ? ` · ${formatDurationSeconds(monthSeconds)}` : ""
  }`;

  const state: ProjectState = project.status ?? "active";
  const shows = (o: Optional) =>
    revealed.has(o) ||
    (o === "start" && !!project.startsOn) ||
    (o === "lead" && !!project.leadId) ||
    (o === "client" && !!(project.clientContactId || project.clientCompanyId));
  const quiet = editable ? OPTIONAL_FIELDS.filter((f) => !shows(f.key)) : [];

  const copyText = () => {
    const open = mine.filter((t) => !isClosedTask(t));
    const text = projectOverviewText(
      project,
      facts,
      open,
      {
        projectName: () => project.name,
        assigneeName: (id) => {
          const person = id ? byId(id) : null;
          return person ? person.fullName || person.name : null;
        },
      },
      { description: project.description ?? "", doneThisMonth: doneLine },
    );
    if (!navigator.clipboard) {
      toast.error("Couldn’t copy.");
      return;
    }
    void navigator.clipboard.writeText(text).then(
      () => toast("Copied"),
      () => toast.error("Couldn’t copy."),
    );
  };

  return (
    // The task details' rhythm (MOD-152): 16 px between blocks (round-2b
    // `.dbody`), and each section after the record starts on a hairline.
    <div className="pane-scroll flex h-full min-h-0 flex-col gap-4 overflow-y-auto px-1 pt-2.5 pb-4">
      {/* The view's own ⋯ in the panel's title row ("Project ▾ ……… ⋯", as the
          task's sit beside "Details ▾"): Statuses…, which left the ⋯ beside
          the centre's title (MOD-150; it changes round-2b's `.pmore`). The
          title still opens this view in one click (MOD-131), and a Board
          column's header keeps its own "Edit statuses…". */}
      {allowed && (onEditStatuses || onStartConversation) ? (
        <TitleActions>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton icon={Ellipsis} label="Project actions" tooltip={null} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {onEditStatuses ? (
                <DropdownMenuItem onSelect={() => onEditStatuses(project)}>
                  <CircleDashed aria-hidden />
                  Statuses…
                </DropdownMenuItem>
              ) : null}
              {onStartConversation ? (
                <DropdownMenuItem onSelect={() => onStartConversation(project)}>
                  <MessageSquare aria-hidden />
                  Start a conversation
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </TitleActions>
      ) : null}
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <NavRowDot color={bucketDotColor(project)} />
          {/* The task title's style, so the two views share one title (MOD-152). */}
          <DetailTitle asChild size="lead">
            <h3 className="min-w-0 flex-1 break-words">{project.name}</h3>
          </DetailTitle>
          {project.archivedAt ? <Chip>Archived</Chip> : null}
        </div>

        <div className="flex flex-col gap-px">
          <PropertyRow label="Status">
            <ProjectStateValue
              state={state}
              canEdit={allowed && !!onSetState}
              onChange={(s) => onSetState?.(project, s)}
            />
          </PropertyRow>
          {shows("start") ? (
            <PropertyRow label="Start">
              <ProjectDateValue
                day={project.startsOn}
                label="Start date"
                placeholder="Set a start"
                canEdit={editable}
                defaultOpen={opening === "start"}
                onChange={(day) => edit({ startsOn: day })}
              />
            </PropertyRow>
          ) : null}
          {project.targetOn || editable ? (
            <PropertyRow label="Target">
              <ProjectDateValue
                day={project.targetOn}
                label="Target date"
                placeholder="Set a target"
                canEdit={editable}
                onChange={(day) => edit({ targetOn: day })}
              />
            </PropertyRow>
          ) : null}
          {shows("lead") ? (
            <PropertyRow label="Lead">
              <ProjectLeadValue
                leadId={project.leadId ?? null}
                canEdit={editable}
                defaultOpen={opening === "lead"}
                onChange={(id) => edit({ leadId: id })}
              />
            </PropertyRow>
          ) : null}
          {shows("client") ? (
            <PropertyRow label="Client">
              <ProjectClientValue
                workspaceId={project.workspaceId}
                client={projectClient(project)}
                companies={project.clientCompanyId !== undefined}
                canEdit={editable}
                defaultOpen={opening === "client"}
                onChange={(next) => edit(clientPatch(project, next))}
              />
            </PropertyRow>
          ) : null}
          {/* The task details' "+" line and its menu (MOD-151). */}
          {quiet.length > 0 ? <AddPropertyLine items={quiet} onPick={reveal} /> : null}
        </div>

        <ProjectDescription
          text={project.description ?? ""}
          canEdit={editable}
          onSave={(text) => edit({ description: text })}
        />
        {/* Chat's slots: the linked conversation, then the project's decisions. */}
        {chat?.conversation ?? null}
        {chat?.decisions ?? null}
      </div>

      <Divided>
        {/* How far it is, under its own header with the count (structure
            frame 2's `.shead Progress`); the rest as meta (MOD-152). */}
        <section data-slot="project-progress" className="flex flex-col">
          <CollectionHeader
            as="h4"
            label="Progress"
            count={`${facts.done} of ${facts.total} done`}
          />
          <div className="flex flex-col gap-1.5 px-1">
            <Progress value={facts.done} max={facts.total} label="Done" />
            <p className="font-sans text-xs text-muted-foreground tabular-nums">
              {facts.open} open
              {facts.inProgress > 0 ? ` · ${facts.inProgress} in progress` : ""}
              {facts.backlog > 0 ? ` · Backlog ${facts.backlog}` : ""}
            </p>
            <p className="font-sans text-xs text-muted-foreground tabular-nums">{doneLine}</p>
          </div>
        </section>
      </Divided>

      {waits.length > 0 ? (
        <Divided>
          <section className="flex flex-col">
            <CollectionHeader as="h4" label="Waiting" count={waits.length} />
            <ul className="flex flex-col">
              {waits.map((w) => (
                <li key={w.task.id}>
                  <OverviewTaskButton task={w.task} onOpen={onOpenTask}>
                    <WaitingMeta
                      who={waitingWho(w.entries[0], sentenceNameOf)}
                      more={w.entries.length - 1}
                      day={formatDay(w.since)}
                    />
                  </OverviewTaskButton>
                </li>
              ))}
            </ul>
          </section>
        </Divided>
      ) : null}

      {parts.length > 0 ? (
        <Divided>
          <section className="flex flex-col">
            <CollectionHeader as="h4" label="Sections" count={parts.length} />
            <ul className="flex flex-col">
              {parts.map(({ section, done, total }) => (
                <li
                  key={section.id}
                  className="flex min-h-(--ctrl-h-sm) items-center gap-2 px-1 font-sans text-base"
                >
                  <span className="min-w-0 flex-1 break-words">{section.name}</span>
                  {section.endsOn ? (
                    <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                      {formatDate(`${section.endsOn}T12:00:00`)}
                    </span>
                  ) : null}
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {done} of {total}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </Divided>
      ) : null}

      {people.length > 0 ? (
        <Divided>
          <section className="flex flex-col">
            <CollectionHeader as="h4" label="People" count={people.length} />
            <ul className="flex flex-col">
              {people.map((p) => (
                <li
                  key={p.userId}
                  className="flex min-h-(--ctrl-h-sm) items-center gap-2 px-1 font-sans text-base"
                >
                  <AssigneeAvatar assignee={byId(p.userId)} assigneeId={p.userId} size="icon" />
                  <span className="min-w-0 flex-1 break-words">{listNameOf(p.userId)}</span>
                  {p.lead ? (
                    <span className="shrink-0 text-xs text-muted-foreground">Lead</span>
                  ) : null}
                  {p.open > 0 ? (
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {p.open} open
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        </Divided>
      ) : null}

      {files.files.length > 0 ? (
        <Divided>
          <section className="flex flex-col">
            <CollectionHeader
              as="h4"
              label="Files"
              count={files.partial ? `${files.files.length}+` : files.files.length}
            />
            <ul className="flex flex-col">
              {files.files.slice(0, 5).map((f) => {
                const task = taskById.get(f.entityId);
                return (
                  <li key={f.id}>
                    <button
                      type="button"
                      onClick={() => onOpenTask?.(f.entityId)}
                      disabled={!onOpenTask}
                      className={cn(ROW_BUTTON, "py-0.5")}
                    >
                      <Paperclip
                        className="size-icon-sm shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                      {/* The name on one line and its task under it, both cut
                          short: beside each other, a long name got a column
                          one letter wide (MOD-127). */}
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">{f.fileName}</span>
                        {task ? (
                          <span className="truncate text-xs text-muted-foreground">
                            {task.title || "Untitled"}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
              {files.files.length > 5 ? (
                <li className="px-1 pt-0.5 font-sans text-sm text-muted-foreground tabular-nums">
                  and {files.files.length - 5} more on its tasks
                </li>
              ) : null}
            </ul>
          </section>
        </Divided>
      ) : null}

      {activity.length > 0 ? (
        <Divided>
          <section className="flex flex-col">
            {/* "Recently", not "Lately" (MOD-139). */}
            <CollectionHeader as="h4" label="Recently" />
            <ul className="flex flex-col">
              {activity.map((a) => (
                <li key={`${a.kind}:${a.task.id}:${a.at}`}>
                  <button
                    type="button"
                    onClick={() => onOpenTask?.(a.task.id)}
                    disabled={!onOpenTask}
                    className={FIRST_LINE_ROW}
                  >
                    <span className="min-w-0 flex-1 break-words">
                      <span className="text-muted-foreground">
                        {nameOf(a.userId)} {a.kind === "done" ? "finished" : "added"}{" "}
                      </span>
                      {a.task.title || "Untitled"}
                    </span>
                    {/* "Today" at the top, on the first line (MOD-153). */}
                    <FirstLine className="text-xs text-muted-foreground tabular-nums">
                      {formatDay(a.at)}
                    </FirstLine>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </Divided>
      ) : null}

      <Divided>
        {/* The ways out, one under another (MOD-154: "we'll need to scroll down
            there anyway"): full-width quiet rows, icon and label, read like a
            panel's action list; the icons sit on the rows' status column above. */}
        <div data-slot="project-actions" className="flex flex-col">
          <Button
            size="sm"
            variant="ghost"
            className={ACTION_ROW}
            onClick={() => setReportOpen(true)}
          >
            <Clock aria-hidden />
            Time report
          </Button>
          <Button size="sm" variant="ghost" className={ACTION_ROW} onClick={copyText}>
            <Copy aria-hidden />
            Copy as text
          </Button>
          {onDuplicate && access === true ? (
            <Button
              size="sm"
              variant="ghost"
              className={ACTION_ROW}
              onClick={() => onDuplicate(project)}
            >
              <CopyPlus aria-hidden />
              Duplicate…
            </Button>
          ) : null}
          {allowed && onArchive ? (
            <Button
              size="sm"
              variant="ghost"
              className={ACTION_ROW}
              onClick={() => onArchive(project)}
            >
              <Archive aria-hidden />
              Archive…
            </Button>
          ) : null}
        </div>
      </Divided>
      <LazyTimeReportSheet
        open={reportOpen}
        onOpenChange={setReportOpen}
        workspaceId={project.workspaceId}
        scope={{ kind: "project", projectId: project.id, name: project.name }}
      />
    </div>
  );
}

const ROW_BUTTON = cn(
  "flex min-h-(--ctrl-h-sm) w-full items-center gap-2 rounded-md px-1 text-left font-sans text-base text-foreground",
  "transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
  "disabled:cursor-default disabled:hover:bg-transparent",
);

/** One of the actions at the foot (MOD-154): the rows' 4 px inset, the label left. */
const ACTION_ROW = "w-full justify-start gap-2 px-1";

/**
 * A section after the record (MOD-152): the task details' divider, the
 * hairline `Separator` before their Activity, then the section. The column's
 * 16 px gap sits on either side of it, so a section's last row is 33 px from
 * the next header and the line marks where each section starts.
 */
function Divided({ children }: { children: ReactNode }) {
  return (
    <>
      <Separator className="bg-hairline" />
      {children}
    </>
  );
}

/**
 * A row whose title wraps (Waiting, Recently; MOD-153): its status,
 * picture and time sit on the title's first line (`FirstLine`), not the
 * middle of the box, so where an item starts never moves with its length.
 * The padding centres that first line in the rung, so a one-line row is the
 * height it was (ItemCardTitle's way, round-2b's `.card .ct`).
 */
const FIRST_LINE_ROW = cn(ROW_BUTTON, "items-start py-(--row-first-line-pad)");

/**
 * A row's icon, picture or time on the title's first line: a box one of the
 * row's own lines tall, centred on it. The box takes the row's 14 px line
 * (`h-lh`), so small text goes on the span inside, never on the box.
 */
function FirstLine({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span className="flex h-lh shrink-0 items-center">
      {className ? <span className={className}>{children}</span> : children}
    </span>
  );
}

/** One task in an overview list: its status, its title, then its facts. */
function OverviewTaskButton({
  task,
  onOpen,
  children,
}: {
  task: Task;
  onOpen?: (id: string) => void;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen?.(task.id)}
      disabled={!onOpen}
      className={FIRST_LINE_ROW}
    >
      <FirstLine>
        <TaskStatusIcon category={taskCategoryOf(task)} className="shrink-0" />
      </FirstLine>
      {/* Never narrower than 10 characters (MOD-138's floor): a long
          "on …" beside it gives way instead. */}
      <span className="min-w-[min(10ch,100%)] flex-1 break-words">{task.title || "Untitled"}</span>
      {children}
    </button>
  );
}

/**
 * What a waiting task waits on and since when, on its title's first line.
 * Who or what is cut short once the title is down to its floor, so a long
 * label ("on the analytics export") no longer squeezes the title into a
 * column a few letters wide; "+1" (it waits on more) and the day are never
 * cut (MOD-152, now that Waiting leads the lists).
 */
function WaitingMeta({ who, more, day }: { who: string; more: number; day: string }) {
  return (
    <span className="flex h-lh min-w-0 items-center">
      <span className="flex min-w-0 text-xs text-muted-foreground">
        <span className="truncate" title={who}>
          {who}
        </span>
        <span className="shrink-0 whitespace-pre tabular-nums">
          {more > 0 ? ` +${more}` : ""} · {day}
        </span>
      </span>
    </span>
  );
}

/** Who or what a task waits on, in a few words ("on Anna", "on an email"). */
function waitingWho(
  entry: TaskWaitingEntry | undefined,
  nameOf: (id: string | null | undefined) => string,
): string {
  if (!entry) return "";
  switch (entry.kind) {
    case "person":
      return `on ${nameOf(entry.ref)}`;
    case "email":
      return entry.label ? `on “${entry.label}”` : "on an email";
    case "agent":
      return entry.label ? `on ${entry.label}` : "on an agent";
    default:
      return entry.label ? `on ${entry.label}` : "on something";
  }
}
