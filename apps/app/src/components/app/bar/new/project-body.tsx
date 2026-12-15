// New → Project in the bar (specs/search-and-new.md §4.3, SN-8; frame #new-project). The line
// is the name; "@name" there sets the lead and "do 20.12." the target date, each a pill that
// a click turns back into words. Under it, what else you can add: Lead, Due, Colour, each
// gone once set (AC24). An empty line offers "Start from": blank or one of Tasks' project
// templates. ↵ makes it and closes with Open and Undo; ⌘↵ makes it and keeps the bar.

import { CornerDownRight, FolderClosed, LayoutTemplate, type LucideIcon, Plus } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { openReferenceFull } from "../../../../features/spine/references/open";
import { useAssignees } from "../../../../features/tasks/assignees";
import { DuePill } from "../../../../features/tasks/capture/capture-pills";
import { endPosition } from "../../../../features/tasks/helpers";
import type { Bucket } from "../../../../features/tasks/model";
import { parseCapture } from "../../../../features/tasks/parse/capture-parser";
import { BUCKET_COLOR_OPTIONS } from "../../../../features/tasks/sidebar";
import { applyProjectTemplate, newCopyId } from "../../../../features/tasks/templates/ops";
import { useTemplates } from "../../../../features/tasks/templates/templates-store";
import { useStoreSnapshot, useWorkspaceStore } from "../../../../lib/sync/react";
import { formatDay } from "../../../../lib/time-format";
import { undoToast } from "../../../../lib/undo-toast";
import { cn } from "../../../../lib/utils";
import { useAuth } from "../../../../providers/auth-provider";
import { useWorkspace } from "../../../../providers/workspace-provider";
import type { LabelColor } from "../../../tag-colors";
import { PersonAvatar } from "../../../ui/avatar";
import { buttonVariants } from "../../../ui/button";
import { ChipButton, ChipHint, PickerPill } from "../../../ui/chip";
import { DropdownMenuItem } from "../../../ui/dropdown-menu";

export type ProjectNewBodyProps = {
  token: ReactNode;
  tabsRow: ReactNode;
  draft: string;
  onDraftChange: (draft: string) => void;
  onDone: () => void;
  registerEscape: (handler: (() => boolean) | null) => void;
};

type Lead = { userId: string; name: string };

const dayDate = (day: string) => new Date(`${day}T00:00:00`);

/** What the name says: the lead after "@", the target date, and the name without them. */
export function readProjectLine(
  line: string,
  people: readonly Lead[],
  literal: { lead: boolean; due: boolean },
): { name: string; lead: Lead | null; dueDay: string | null } {
  let name = line;
  let lead: Lead | null = null;
  if (!literal.lead) {
    const at = /(^|\s)@(\S+)/.exec(line);
    const word = at?.[2]?.toLowerCase();
    lead = word ? (people.find((p) => p.name.toLowerCase().startsWith(word)) ?? null) : null;
    // Cut the matched words where they were found, not their first look-alike ("x@ana.com").
    if (lead && at) name = `${line.slice(0, at.index)} ${line.slice(at.index + at[0].length)}`;
  }
  let dueDay: string | null = null;
  if (!literal.due) {
    const parsed = parseCapture(name);
    if (parsed.dueDate && parsed.matched) {
      dueDay = parsed.dueDate.slice(0, 10);
      name = parsed.title;
    }
  }
  return { name: name.replace(/\s+/g, " ").trim(), lead, dueDay };
}

export function ProjectNewBody({
  token,
  tabsRow,
  draft,
  onDraftChange,
  onDone,
}: ProjectNewBodyProps) {
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId: workspaceId } = useWorkspace();
  const store = useWorkspaceStore(runtime, userId, workspaceId, true);
  const snapshot = useStoreSnapshot(store);
  const { assignees } = useAssignees();
  const { templates } = useTemplates(runtime, workspaceId);
  const projectTemplates = useMemo(
    () => templates.filter((t) => t.kind === "project" && !t.deletedAt),
    [templates],
  );
  const people = useMemo(
    () => assignees.map((a) => ({ userId: a.userId, name: a.fullName || a.name })),
    [assignees],
  );

  const [line, setLine] = useState(draft);
  const [literal, setLiteral] = useState({ lead: false, due: false });
  const [picked, setPicked] = useState<{
    lead?: Lead | null;
    dueDay?: string | null;
    color?: LabelColor | null;
  }>({});
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [open, setOpen] = useState<"lead" | "due" | "colour" | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const busy = useRef(false);

  const read = readProjectLine(line, people, literal);
  const lead = picked.lead !== undefined ? picked.lead : read.lead;
  const dueDay = picked.dueDay !== undefined ? picked.dueDay : read.dueDay;
  const color = picked.color ?? null;
  const template = projectTemplates.find((t) => t.id === templateId) ?? null;
  const name = read.name || template?.name || "";

  const type = (next: string) => {
    setLine(next);
    onDraftChange(next);
  };

  const make = (more: boolean) => {
    if (busy.current || !runtime || !workspaceId || !store || !userId) return;
    if (!name) return;
    busy.current = true;
    const id = newCopyId();
    const fields = {
      ...(lead ? { leadId: lead.userId } : {}),
      ...(dueDay ? { targetOn: dueDay } : {}),
      ...(color ? { color } : {}),
    };
    let saved: Promise<boolean>;
    if (template) {
      saved = applyProjectTemplate({ runtime, store, workspaceId, userId }, template.id, {
        id,
        name,
        startsOn: null,
        areaId: null,
        keepPeople: true,
      }).then(async (outcome) => {
        if (!outcome.ok) {
          toast.error(outcome.message);
          return false;
        }
        if (Object.keys(fields).length > 0) {
          await runtime.tasks
            .updateProject({ workspaceId, projectId: id, patch: fields })
            .catch(() => {
              toast.error(`Made ${name}, but couldn't set its lead, date or colour.`);
            });
        }
        return true;
      });
    } else {
      const buckets = snapshot.loaded ? snapshot.bundle.buckets : [];
      const position = endPosition(buckets.filter((b) => !b.deletedAt));
      const now = new Date().toISOString();
      const optimistic: Bucket = {
        id,
        workspaceId,
        ownerId: userId,
        name,
        isSystem: false,
        group: null,
        position,
        areaId: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        ...fields,
      };
      const write = store.begin([{ table: "buckets", insert: optimistic }]);
      saved = runtime.tasks
        .createProject({ workspaceId, id, fields: { name, position, ...fields } })
        .then((row) => {
          write.settle({ buckets: [row] });
          return true;
        })
        .catch(() => {
          write.fail();
          toast.error("Couldn't make the project.");
          return false;
        });
    }
    const open = { label: "Open", onClick: () => openReferenceFull({ type: "project", id }) };
    // A template's project comes with its tasks: deleting it would send them to people's
    // Inboxes, so it offers Open only. A blank one is taken back without a trace: deleted,
    // then purged from Recently deleted.
    const toastId = template
      ? toast(name, { description: `Project from ${template.name}`, action: open })
      : undoToast(name, {
          description: "Project",
          // It leaves the lists at once; the server follows once the create has landed.
          onUndo: () => {
            const gone = store.begin([{ table: "buckets", remove: id }]);
            void saved.then(async (ok) => {
              if (!ok) return gone.settle();
              await runtime.tasks.deleteProject({ workspaceId, projectId: id }).then(
                async () => {
                  // Deleted: it leaves this device's copy whatever the purge does.
                  store.forget("buckets", [id]);
                  gone.settle();
                  await runtime.tasks
                    .purgeTrash({ workspaceId, entityType: "bucket", entityId: id })
                    .catch(() => toast(`${name} is in Recently deleted.`));
                },
                () => {
                  gone.fail();
                  toast.error(`Couldn't undo ${name}.`);
                },
              );
            });
          },
          link: open,
        });
    // Not made after all: its toast goes, the error says why.
    void saved.then((ok) => {
      if (!ok) toast.dismiss(toastId);
    });
    if (!more) {
      onDone();
      return;
    }
    // ⌘↵: one press made one project; the next line can go at once.
    busy.current = false;
    // ⌘↵: the next one starts empty, its lead and colour kept (never its date).
    type("");
    setLiteral({ lead: false, due: false });
    setPicked((p) => ({ lead: p.lead ?? lead, color: p.color }));
    setTemplateId(null);
    inputRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    make(e.metaKey || e.ctrlKey);
  };

  const pills: Array<{ key: string; icon?: ReactNode; label: ReactNode; undo: () => void }> = [];
  if (lead) {
    pills.push({
      key: "lead",
      icon: <PersonAvatar name={lead.name} id={lead.userId} />,
      label: lead.name,
      undo: () =>
        picked.lead !== undefined
          ? setPicked((p) => ({ ...p, lead: undefined }))
          : setLiteral((l) => ({ ...l, lead: true })),
    });
  }
  if (dueDay) {
    pills.push({
      key: "due",
      label: `Due ${formatDay(dayDate(dueDay))}`,
      undo: () =>
        picked.dueDay !== undefined
          ? setPicked((p) => ({ ...p, dueDay: undefined }))
          : setLiteral((l) => ({ ...l, due: true })),
    });
  }
  if (color) {
    pills.push({
      key: "colour",
      icon: <span data-label={color} className="tag-dot size-2 rounded-full" aria-hidden />,
      label: BUCKET_COLOR_OPTIONS.find((o) => o.value === color)?.label ?? color,
      undo: () => setPicked((p) => ({ ...p, color: null })),
    });
  }

  return (
    <div className="flex flex-col" data-slot="bar-new-project">
      <div className="flex min-w-0 items-start gap-2 px-3 pt-2.5 pb-1">
        {token}
        <input
          ref={inputRef}
          // The bar opened on Project: the line is where you type.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          value={line}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Project name"
          placeholder="Project name"
          className="min-h-(--ctrl-h-lg) min-w-0 flex-1 bg-transparent py-2 font-display text-xl text-foreground outline-none placeholder:text-muted-foreground"
        />
        <span
          data-slot="capture-destination"
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "pointer-events-none shrink-0 gap-1.5 text-muted-foreground",
          )}
        >
          <CornerDownRight aria-hidden />
          Projects
        </span>
      </div>
      {tabsRow}
      {pills.length > 0 ? (
        <div data-slot="bar-pills" className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5">
          {pills.map((p) => (
            <ChipButton
              key={p.key}
              active
              icon={p.icon}
              title="Keep it as words"
              onClick={() => {
                p.undo();
                inputRef.current?.focus();
              }}
            >
              {p.label}
            </ChipButton>
          ))}
        </div>
      ) : null}
      <div data-slot="bar-adds" className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5 pb-2.5">
        {lead ? null : (
          <PickerPill
            label="Lead"
            hint="@"
            offer
            icon={Plus}
            value={null}
            open={open === "lead"}
            onOpenChange={(next) => setOpen(next ? "lead" : null)}
            contentClassName="min-w-56"
            content={people.map((p) => (
              <DropdownMenuItem
                key={p.userId}
                onSelect={() => setPicked((x) => ({ ...x, lead: p }))}
              >
                <PersonAvatar name={p.name} id={p.userId} />
                <span className="truncate">{p.name}</span>
              </DropdownMenuItem>
            ))}
          />
        )}
        {dueDay ? null : (
          <DuePill
            dueDay={null}
            open={open === "due"}
            setOpen={(next) => setOpen(next ? "due" : null)}
            onChange={(change) => {
              if (change.field === "due") setPicked((x) => ({ ...x, dueDay: change.value }));
            }}
            offer
          >
            Due
            <ChipHint>do 20.12.</ChipHint>
          </DuePill>
        )}
        {color ? null : (
          <PickerPill
            label="Colour"
            offer
            icon={Plus}
            value={null}
            open={open === "colour"}
            onOpenChange={(next) => setOpen(next ? "colour" : null)}
            content={BUCKET_COLOR_OPTIONS.map((o) => (
              <DropdownMenuItem
                key={o.value}
                onSelect={() => setPicked((x) => ({ ...x, color: o.value }))}
              >
                <span data-label={o.value} className="tag-dot size-2 rounded-full" aria-hidden />
                {o.label}
              </DropdownMenuItem>
            ))}
          />
        )}
      </div>
      {line.trim() === "" || template ? (
        <div
          data-slot="bar-start-from"
          className="flex flex-col border-t border-hairline px-1.5 py-1.5"
        >
          <p className="px-1.5 pb-1 text-xs text-muted-foreground">Start from</p>
          <StartRow
            icon={FolderClosed}
            on={!template}
            onPick={() => {
              setTemplateId(null);
              inputRef.current?.focus();
            }}
          >
            Blank project
          </StartRow>
          {projectTemplates.map((t) => (
            <StartRow
              key={t.id}
              icon={LayoutTemplate}
              on={t.id === templateId}
              note="Template"
              onPick={() => {
                setTemplateId(t.id);
                inputRef.current?.focus();
              }}
            >
              {t.name}
            </StartRow>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** One "Start from" row (frame #new-project): blank, or one of Tasks' project templates. */
function StartRow({
  icon: Icon,
  on,
  note,
  onPick,
  children,
}: {
  icon: LucideIcon;
  on: boolean;
  note?: string;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      className="flex h-(--row-h) items-center gap-2 rounded-md px-1.5 text-start text-sm text-foreground hover:bg-state-hover aria-pressed:bg-state-active"
    >
      <Icon aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
      <span className="truncate">{children}</span>
      {note ? <span className="text-xs text-muted-foreground">{note}</span> : null}
    </button>
  );
}
