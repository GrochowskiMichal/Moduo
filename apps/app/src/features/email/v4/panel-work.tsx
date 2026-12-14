// Mail v4's Task and Details views (specs/mail-v4.md §8, §9; #task, #details,
// 2a:panel-notask, 2a:panel-taskoffline): the email's task with its facts, the email it
// came from, and "When you complete this task: Also mark the email as Done"; Details,
// everything the email touches, your private note on it, History when an agent acted,
// and Link to… (l).

import {
  CalendarDays,
  CheckSquare,
  CornerUpLeft,
  FolderClosed,
  Link2,
  MessageSquare,
  NotebookPen,
  User,
  WifiOff,
  Zap,
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CompleteToggle } from "@/components/ui/complete-toggle";
import { Kbd } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";

import { PanelBody, PanelRow, PanelSection } from "./panel-kit";
import type { V4PanelFacts, V4PanelTask } from "./panel-model";

/** The email a task came from, as its card shows it. */
export type V4TaskSource = {
  subject: string;
  /** "Ana: “Could we see two more crops…”". */
  excerpt: string | null;
  /** "10:42" when a reply came after the task was made ("New reply"). */
  newReplyAt: string | null;
};

export type V4TaskState =
  | { kind: "none" }
  | { kind: "no-task" }
  | { kind: "task"; task: V4PanelTask; source: V4TaskSource };

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="-mx-1 flex min-h-(--row-h-sm) items-center gap-2 rounded-md px-1 py-1 text-sm text-foreground transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-active">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex-1" />
      {children}
    </div>
  );
}

export function V4TaskView({
  state,
  alsoDone,
  onAlsoDone,
  onComplete,
  onOpenTask,
  onMakeTask,
  makeKey,
  selfName,
  alsoDoneHidden,
}: {
  state: V4TaskState;
  /** Mail on the web (MV4-13): there is no mail here to mark, so "Also mark the email as
   *  Done" isn't shown (call 126 b). */
  alsoDoneHidden?: boolean;
  /** Your name, for your avatar when the task is yours. */
  selfName: string;
  alsoDone: boolean;
  onAlsoDone: (on: boolean) => void;
  onComplete?: () => void;
  onOpenTask?: () => void;
  onMakeTask?: () => void;
  makeKey: string;
}) {
  if (state.kind === "none") {
    return (
      <PanelBody view="task">
        <p className="pt-10 text-center text-xs text-muted-foreground">
          Open an email to see its task.
        </p>
      </PanelBody>
    );
  }
  if (state.kind === "no-task") {
    return (
      <PanelBody view="task">
        <div className="flex flex-col items-center gap-2 px-2 pt-6 text-center">
          <h3 className="text-sm font-medium text-foreground">No task for this email</h3>
          <p className="text-sm text-muted-foreground">
            Make one and it stays connected: a new reply flags it, finishing it offers Done.
          </p>
          {onMakeTask ? (
            <Button size="sm" onClick={onMakeTask}>
              <CheckSquare aria-hidden />
              Make a task
              <Kbd>{makeKey}</Kbd>
            </Button>
          ) : null}
        </div>
      </PanelBody>
    );
  }
  const { task, source } = state;
  return (
    <TaskBody
      {...{ task, source, alsoDone, onAlsoDone, onComplete, onOpenTask, selfName, alsoDoneHidden }}
    />
  );
}

function TaskBody({
  task,
  source,
  alsoDone,
  onAlsoDone,
  onComplete,
  onOpenTask,
  selfName,
  alsoDoneHidden,
}: {
  task: V4PanelTask;
  source: V4TaskSource;
  alsoDoneHidden?: boolean;
  alsoDone: boolean;
  onAlsoDone: (on: boolean) => void;
  onComplete?: () => void;
  onOpenTask?: () => void;
  selfName: string;
}) {
  const alsoId = useId();
  return (
    <PanelBody view="task">
      {task.offline ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md bg-state-active px-2.5 py-2 text-xs text-muted-foreground"
        >
          <WifiOff aria-hidden className="size-icon-sm shrink-0" />
          <span className="flex-1">Made offline. It goes to Tasks when you're back online.</span>
        </div>
      ) : null}
      <div className="flex items-start gap-2">
        <CompleteToggle
          className="mt-0.5"
          done={task.done}
          disabled={!onComplete}
          onToggle={() => onComplete?.()}
          aria-label={task.done ? "Mark the task not done" : "Complete the task"}
        />
        <h3 className="min-w-0 flex-1 text-md font-semibold break-words text-foreground">
          {task.title}
        </h3>
      </div>
      <section aria-label="Task facts" className="flex flex-col">
        {task.status ? (
          <Fact label="Status">
            <span className="text-xs text-foreground">{task.status}</span>
          </Fact>
        ) : null}
        <Fact label="Due">
          <span className="text-xs text-foreground">{task.due ?? "No date"}</span>
        </Fact>
        {task.assignee ? (
          <Fact label="Assignee">
            <PersonAvatar name={task.assignee.you ? selfName : task.assignee.name} size="sm" />
            <span className="text-xs text-foreground">{task.assignee.name}</span>
          </Fact>
        ) : null}
        <Fact label="Project">
          <span className="text-xs text-foreground">{task.project ?? "Inbox"}</span>
        </Fact>
      </section>
      <PanelSection title="From email">
        <div className="flex flex-col gap-1 rounded-md border border-border bg-card px-3 py-2.5 text-sm">
          {source.newReplyAt ? (
            <div className="flex items-center gap-1.5">
              <span className="inline-flex h-5 items-center gap-1 rounded-sm bg-tag-chip-surface px-2 text-2xs font-medium whitespace-nowrap text-foreground [&>svg]:size-icon-xs">
                <CornerUpLeft aria-hidden />
                New reply
              </span>
              <span className="text-xs text-subtle-foreground">{source.newReplyAt}</span>
            </div>
          ) : null}
          <span className="font-medium text-foreground">{source.subject}</span>
          {source.excerpt ? (
            <span className="text-xs text-muted-foreground">{source.excerpt}</span>
          ) : null}
        </div>
      </PanelSection>
      {alsoDoneHidden ? null : (
        <PanelSection title="When you complete this task">
          <label
            htmlFor={alsoId}
            className="-mx-1 flex min-h-(--row-h-sm) cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm text-foreground transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-active"
          >
            <Checkbox
              id={alsoId}
              checked={alsoDone}
              onCheckedChange={(v) => onAlsoDone(v === true)}
            />
            <span className="flex-1">Also mark the email as Done</span>
          </label>
        </PanelSection>
      )}
      {onOpenTask ? (
        <Button
          size="sm"
          variant="ghost"
          className="self-start text-muted-foreground hover:text-foreground"
          onClick={onOpenTask}
        >
          Open in Tasks
        </Button>
      ) : null}
    </PanelBody>
  );
}

/** "Your note on this email": kept on this computer, saved as you leave the field. */
function PrivateNote({
  value,
  noteKey,
  onSave,
}: {
  value: string;
  noteKey: string;
  onSave: (text: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }
  const latest = useRef({ draft, value, onSave });
  useLayoutEffect(() => {
    latest.current = { draft, value, onSave };
  });
  // What this field last saved, so leaving right after a save doesn't save it twice.
  const savedText = useRef(value);
  const save = (text: string) => {
    if (text === latest.current.value || text === savedText.current) return;
    savedText.current = text;
    onSave(text);
  };
  // Leaving the email (or the view) keeps what was typed.
  useEffect(
    () => () => {
      const l = latest.current;
      if (l.draft !== l.value && l.draft !== savedText.current) l.onSave(l.draft);
    },
    [],
  );
  return (
    <PanelSection title="Your note on this email">
      <Textarea
        aria-label="Your note on this email"
        data-private-note={noteKey}
        rows={1}
        value={draft}
        placeholder="A note only you see"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => save(draft)}
        className="field-sizing-content min-h-(--ctrl-h) resize-none text-sm"
      />
      <span className="text-2xs text-subtle-foreground">
        Only you see this. Press <Kbd>n</Kbd> to make a real note in Notes instead.
      </span>
    </PanelSection>
  );
}

export function V4DetailsView({
  facts,
  open,
  note,
  onLink,
  onOpenTask,
  onOpenNote,
  linkKey,
}: {
  facts: V4PanelFacts;
  /** The linked note opens in Note. */
  onOpenNote?: () => void;
  /** An email is open. */
  open: boolean;
  /** The private note; absent when the engine can't keep one. */
  note: { key: string; text: string; onSave: (text: string) => void } | null;
  onLink?: () => void;
  onOpenTask?: () => void;
  linkKey: string;
}) {
  if (!open) {
    return (
      <PanelBody view="details">
        <p className="pt-10 text-center text-xs text-muted-foreground">
          Open an email to see what it's linked to.
        </p>
      </PanelBody>
    );
  }
  const { task, project, people, event, chat, history } = facts;
  const linked = facts.note;
  return (
    <PanelBody view="details">
      {task ? (
        <PanelSection title="Task">
          <PanelRow
            lead={
              <CompleteToggle
                done={task.done}
                disabled
                onToggle={() => {}}
                aria-label={task.title}
              />
            }
            label={task.title}
            meta={task.dueShort}
            onClick={onOpenTask}
          />
        </PanelSection>
      ) : null}
      {project ? (
        <PanelSection title="Project">
          <PanelRow
            icon={<FolderClosed />}
            label={project.name}
            meta={project.emails !== null ? `${project.emails} emails` : null}
          />
        </PanelSection>
      ) : null}
      {people.length ? (
        <PanelSection title="People">
          {people.map((p) => (
            <PanelRow
              key={p.email}
              lead={<PersonAvatar name={p.name} id={p.email.toLowerCase()} size="sm" />}
              label={p.name}
              meta={p.kind}
            />
          ))}
        </PanelSection>
      ) : null}
      {event ? (
        <PanelSection title="Event">
          <PanelRow icon={<CalendarDays />} label={event.title} meta={event.when} />
        </PanelSection>
      ) : null}
      {linked ? (
        <PanelSection title="Note">
          <PanelRow icon={<NotebookPen />} label={linked.title} meta="Notes" onClick={onOpenNote} />
        </PanelSection>
      ) : null}
      {chat ? (
        <PanelSection title="Chat">
          <PanelRow
            icon={<MessageSquare />}
            label={`${chat.channel}: “${chat.excerpt}”`}
            meta={chat.when}
          />
        </PanelSection>
      ) : null}
      {note ? (
        <PrivateNote key={note.key} value={note.text} noteKey={note.key} onSave={note.onSave} />
      ) : null}
      {history.some((h) => h.agent) ? (
        <PanelSection title="History">
          {history.map((h) => (
            <PanelRow
              key={`${h.label}:${h.when}`}
              icon={h.agent ? <Zap /> : <User />}
              label={h.label}
              meta={h.when}
              wrap
            />
          ))}
        </PanelSection>
      ) : null}
      {onLink ? (
        <Button
          size="sm"
          variant="ghost"
          className="self-start text-muted-foreground hover:text-foreground"
          onClick={onLink}
        >
          <Link2 aria-hidden />
          Link to…
          <Kbd>{linkKey}</Kbd>
        </Button>
      ) : null}
    </PanelBody>
  );
}
