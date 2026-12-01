// Assign (@) in Mail v4 (specs/mail-v4.md §9, AC49; #assign): "Assign to a teammate",
// the teammate and the due date, your note, the excerpt you picked ("Excerpt Tomasz
// gets"), what happens to the email, and Cancel or Assign ⌘↵. Someone without Mail gets
// the task all the same, never the email (36 a). Nothing is made until Assign.

import { CalendarDays } from "lucide-react";
import { useState } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { DateField } from "@/components/ui/date-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { firstName, isPermissionRefusal } from "./panel-model";
import { V4Excerpt, V4Sheet, V4SheetFailed } from "./sheet-kit";
import type { V4AssignInput, V4Teammate } from "./work-port";

const PRONOUNS = {
  he: { who: "he writes", whose: "his", done: "he's" },
  she: { who: "she writes", whose: "her", done: "she's" },
  they: { who: "they write", whose: "their", done: "they're" },
} as const;

/** "Tomasz gets a task with this note and excerpt. The email stays on your computer: he
 *  writes to Dana from his own mail. You'll see here when he's done." */
export function assignLine(to: V4Teammate, sender: string): string {
  const p = PRONOUNS[to.pronoun ?? "they"];
  const name = firstName(to.name);
  return `${name} gets a task with this note and excerpt. The email stays on your computer: ${p.who} to ${sender} from ${p.whose} own mail. You'll see here when ${p.done} done.`;
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function V4AssignSheet(props: {
  teammates: readonly V4Teammate[];
  /** The sender's first name ("Dana"). */
  sender: string;
  excerpt: string;
  today: Date;
  onAssign: (input: V4AssignInput) => Promise<void>;
  onClose: () => void;
}) {
  const [who, setWho] = useState(props.teammates[0]?.id ?? "");
  const [due, setDue] = useState<Date | null>(props.today);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<"refused" | "failed" | null>(null);
  const to = props.teammates.find((t) => t.id === who) ?? null;
  const name = to ? firstName(to.name) : "Your teammate";
  const submit = () => {
    if (!to) return;
    setBusy(true);
    setFailed(null);
    props
      .onAssign({ to, note, excerpt: props.excerpt, dueDate: due ? dayKey(due) : null })
      .catch((err: unknown) => setFailed(isPermissionRefusal(err) ? "refused" : "failed"))
      .finally(() => setBusy(false));
  };
  if (props.teammates.length === 0) {
    return (
      <V4Sheet
        data="assign"
        title="Assign to a teammate"
        description="Give a teammate a task with your note and the excerpt you picked."
        action="Assign"
        canSubmit={false}
        busy={false}
        onSubmit={() => {}}
        onClose={props.onClose}
      >
        <p data-assign-empty className="text-sm text-muted-foreground">
          No teammates in this workspace yet.
        </p>
      </V4Sheet>
    );
  }
  return (
    <V4Sheet
      data="assign"
      title="Assign to a teammate"
      description="Give a teammate a task with your note and the excerpt you picked."
      action="Assign"
      canSubmit={!!to}
      busy={busy}
      onSubmit={submit}
      onClose={props.onClose}
    >
      <div className="flex gap-2">
        <Select value={who} onValueChange={setWho}>
          <SelectTrigger aria-label="Teammate" className="min-w-0 flex-1">
            <SelectValue placeholder="Teammate" />
          </SelectTrigger>
          <SelectContent>
            {props.teammates.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                <span className="flex items-center gap-2">
                  <PersonAvatar name={t.name} id={t.id} size="sm" />
                  {t.name}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {/* The date sits at the teammate's height, as #assign draws the pair. */}
        <div className="flex [&>button]:h-(--ctrl-h)!">
          <DateField
            value={due}
            onChange={setDue}
            variant="outline"
            placeholder="Due"
            aria-label="Due date"
            icon={<CalendarDays aria-hidden className="size-icon-sm" />}
            className="w-36 justify-start"
          />
        </div>
      </div>
      <Input
        aria-label="Note"
        placeholder="Add a note"
        value={note}
        autoFocus
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-muted-foreground">Excerpt {name} gets</span>
        <V4Excerpt text={props.excerpt} />
      </div>
      {to ? (
        <p data-assign-line className="text-xs text-subtle-foreground">
          {assignLine(to, props.sender)}
        </p>
      ) : null}
      {failed === "refused" ? (
        <V4SheetFailed text="You can't add tasks in this workspace." />
      ) : failed ? (
        <V4SheetFailed text={`Couldn't assign to ${name}. Your note is kept.`} onRetry={submit} />
      ) : null}
    </V4Sheet>
  );
}
