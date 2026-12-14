// Mail v4's Contact view (specs/mail-v4.md §8; #contact, #unknown, 2a:panel-bot,
// 2a:panel-loading, 2a:panel-error, 2a:panel-offline, 2a:panel-long): who the email is
// from, the open work with them, the next meeting, recent mail and their company; for a
// sender who isn't a contact, Add as contact, their company and the mail with them; for
// an automated sender, their mail and what to do with it (B10).

import {
  AlertCircle,
  CalendarDays,
  Layers,
  Link2,
  Mail,
  Plus,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { CompleteToggle } from "@/components/ui/complete-toggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { PanelBanner, PanelBody, PanelRow, PanelSection } from "./panel-kit";
import { dayLabel, firstName, thisWeek, type V4PanelPerson } from "./panel-model";

/** How many open tasks show before "Show all 40". */
const TOP_WORK = 5;

export type V4ContactState =
  | { kind: "none" }
  /** A New email with no one in To yet (call 159). */
  | { kind: "writing" }
  /** The email is open but has no one else to show (a draft to no one, a row it can't
   *  read, mail only you wrote whose recipients the row doesn't carry). */
  | { kind: "nobody" }
  | { kind: "loading" }
  | { kind: "error"; name: string }
  | { kind: "person"; person: V4PanelPerson; mail: readonly MailThreadRow[] };

export type V4ContactActions = {
  onAddContact?: (email: string, name: string) => void;
  onOpenContact?: (contactId: string) => void;
  onOpenTask?: (taskId: string) => void;
  onOpenThread: (threadId: string) => void;
  onGroupSender?: (email: string, name: string) => void;
  onUnsubscribe?: () => void;
  onBlock?: () => void;
  onRetry: () => void;
};

/** The name, then a contact's role above the address, or a stranger's "Not in your
 *  contacts" below it (#contact, #unknown). */
function Head({
  person,
  line,
  lineLast = false,
}: {
  person: V4PanelPerson;
  line: string | null;
  lineLast?: boolean;
}) {
  const extra = line ? (
    <span className="truncate text-xs text-muted-foreground">{line}</span>
  ) : null;
  return (
    <div className="flex min-w-0 items-center gap-3">
      {/* The hue the list gives the sender, so the person reads the same in both. */}
      <PersonAvatar name={person.name} id={person.email.toLowerCase()} size="lg" />
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-md font-semibold text-foreground">{person.name}</span>
        {lineLast ? null : extra}
        <span className="truncate text-xs text-muted-foreground">{person.email}</span>
        {lineLast ? extra : null}
      </div>
    </div>
  );
}

function MailRows({
  rows,
  nowMs,
  onOpen,
}: {
  rows: readonly MailThreadRow[];
  nowMs: number;
  onOpen: (threadId: string) => void;
}) {
  return (
    <>
      {rows.map((r) => (
        <PanelRow
          key={r.threadId}
          label={r.subject || "(no subject)"}
          meta={mailWhen(r.lastDateMs, nowMs)}
          onClick={() => onOpen(r.threadId)}
        />
      ))}
    </>
  );
}

/** "10:31" today, "Mon" this week, "12 Nov" before. */
function mailWhen(ms: number, nowMs: number): string {
  const label = dayLabel(ms, nowMs);
  if (label !== "Today") return label;
  const d = new Date(ms);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function Automated({
  person,
  mail,
  nowMs,
  a,
}: {
  person: V4PanelPerson;
  mail: readonly MailThreadRow[];
  nowMs: number;
  a: V4ContactActions;
}) {
  const week = thisWeek(mail, nowMs);
  return (
    <>
      <div className="flex min-w-0 items-center gap-3">
        <PersonAvatar name={person.name} size="lg" data-label="gray" />
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-md font-semibold text-foreground">{person.name}</span>
          <span className="truncate text-xs text-muted-foreground">{person.email}</span>
          <span className="truncate text-xs text-muted-foreground">Automated sender</span>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Mail from automated senders isn't offered as a contact.
      </p>
      {mail.length ? (
        <PanelSection
          title={`From ${person.name}`}
          aside={week > 0 ? `${week} this week` : String(mail.length)}
        >
          <MailRows rows={mail.slice(0, 2)} nowMs={nowMs} onOpen={a.onOpenThread} />
        </PanelSection>
      ) : null}
      <PanelSection title="For this sender">
        {a.onGroupSender ? (
          <PanelRow
            icon={<Layers />}
            label={`Group emails from ${person.name}`}
            onClick={() => a.onGroupSender?.(person.email, person.name)}
          />
        ) : null}
        {a.onUnsubscribe || a.onBlock ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="-mx-1 flex min-h-(--row-h-sm) w-full items-center gap-2 rounded-md px-1 py-1 text-left text-sm text-foreground transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-active"
              >
                <Mail aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">Unsubscribe or block</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {a.onUnsubscribe ? (
                <DropdownMenuItem onSelect={a.onUnsubscribe}>Unsubscribe</DropdownMenuItem>
              ) : null}
              {a.onBlock ? (
                <DropdownMenuItem onSelect={a.onBlock}>Block {person.name}</DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </PanelSection>
    </>
  );
}

function Unknown({
  person,
  mail,
  nowMs,
  a,
  after,
}: {
  person: V4PanelPerson;
  mail: readonly MailThreadRow[];
  nowMs: number;
  a: V4ContactActions;
  /** Under the name: "Link to {project}" (call 169). */
  after?: ReactNode;
}) {
  return (
    <>
      <Head person={person} line="Not in your contacts" lineLast />
      {after}
      {a.onAddContact ? (
        <Button
          size="sm"
          className="self-start"
          onClick={() => a.onAddContact?.(person.email, person.name)}
        >
          <Plus aria-hidden />
          Add as contact
        </Button>
      ) : null}
      {person.company ? (
        <PanelSection title="Same company">
          <PanelRow
            icon={<Users />}
            label={
              person.companyPeople
                ? `${person.company}, ${person.companyPeople} people`
                : person.company
            }
            meta={companyMeta(person)}
          />
        </PanelSection>
      ) : null}
      {mail.length ? (
        <PanelSection title={`Emails with ${firstName(person.name)}`} aside={mail.length}>
          <MailRows rows={mail.slice(0, 2)} nowMs={nowMs} onOpen={a.onOpenThread} />
        </PanelSection>
      ) : null}
    </>
  );
}

const companyMeta = (p: V4PanelPerson) =>
  p.companyKind === "team" ? "Your team" : p.companyKind === "client" ? "Client" : null;

function Known({
  person,
  mail,
  nowMs,
  offline,
  a,
  after,
}: {
  person: V4PanelPerson;
  mail: readonly MailThreadRow[];
  nowMs: number;
  offline: boolean;
  a: V4ContactActions;
  /** Under the name: "Link to {project}" (call 169). */
  after?: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const more = person.openCount > TOP_WORK && !all;
  const work = more ? person.openWork.slice(0, TOP_WORK) : person.openWork;
  const role = [person.role, person.company].filter(Boolean).join(", ") || null;
  return (
    <>
      {offline ? (
        <PanelBanner icon={<WifiOff aria-hidden />}>
          Offline, showing what's on this computer
        </PanelBanner>
      ) : null}
      <Head person={person} line={role} />
      {after}
      <PanelSection title={`Open work with ${firstName(person.name)}`} aside={person.openCount}>
        {person.openCount > 0 ? (
          work.map((w) => (
            <PanelRow
              key={w.id}
              lead={
                <CompleteToggle done={false} disabled onToggle={() => {}} aria-label={w.title} />
              }
              label={w.title}
              meta={w.due}
              onClick={a.onOpenTask ? () => a.onOpenTask?.(w.id) : undefined}
            />
          ))
        ) : (
          <p className="text-xs text-subtle-foreground">
            Nothing open. Press <Kbd>t</Kbd> on an email to make a task.
          </p>
        )}
        {more ? (
          <Button
            size="sm"
            variant="ghost"
            className="self-start text-muted-foreground hover:text-foreground"
            onClick={() => setAll(true)}
          >
            Show all {person.openCount}
          </Button>
        ) : null}
      </PanelSection>
      {person.nextMeeting ? (
        <PanelSection title="Next meeting">
          <PanelRow
            icon={<CalendarDays />}
            label={person.nextMeeting.title}
            meta={person.nextMeeting.when}
          />
        </PanelSection>
      ) : null}
      {mail.length ? (
        <PanelSection title="Recent mail" aside={mail.length}>
          <MailRows rows={mail.slice(0, 2)} nowMs={nowMs} onOpen={a.onOpenThread} />
        </PanelSection>
      ) : null}
      {person.company ? (
        <PanelSection title="Company">
          <PanelRow icon={<Users />} label={person.company} meta={companyMeta(person)} />
        </PanelSection>
      ) : null}
      {a.onOpenContact && person.contactId ? (
        <OpenInContacts id={person.contactId} onOpen={a.onOpenContact} />
      ) : null}
    </>
  );
}

/** "Link to {project}" (call 169): offered once, quietly; `l` then ↵ links it, × puts
 *  it away. Never linked on its own. */
export type V4LinkSuggestion = { label: string; onLink: () => void; onDismiss: () => void };

function LinkSuggestion({ s }: { s: V4LinkSuggestion }) {
  return (
    <div data-link-suggestion className="flex min-w-0 items-center gap-1">
      <PanelRow
        className="mr-0 flex-1"
        icon={<Link2 />}
        label={`Link to ${s.label}`}
        meta={<Kbd>l</Kbd>}
        onClick={s.onLink}
      />
      <Button
        size="icon"
        variant="ghost"
        aria-label="Not now"
        className="text-muted-foreground"
        onClick={s.onDismiss}
      >
        <X aria-hidden />
      </Button>
    </div>
  );
}

function OpenInContacts({ id, onOpen }: { id: string; onOpen: (contactId: string) => void }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      className="self-start text-muted-foreground hover:text-foreground"
      onClick={() => onOpen(id)}
    >
      Open in Contacts
    </Button>
  );
}

export function V4ContactView({
  state,
  nowMs,
  offline,
  actions,
  suggestion = null,
}: {
  state: V4ContactState;
  nowMs: number;
  offline: boolean;
  actions: V4ContactActions;
  suggestion?: V4LinkSuggestion | null;
}) {
  if (state.kind === "none") {
    return (
      <PanelBody view="contact">
        <p className="pt-10 text-center text-xs text-muted-foreground">
          Open an email to see who it's from.
        </p>
      </PanelBody>
    );
  }
  if (state.kind === "writing") {
    return (
      <PanelBody view="contact">
        <p className="pt-10 text-center text-xs text-muted-foreground">
          Add someone in To to see them here.
        </p>
      </PanelBody>
    );
  }
  if (state.kind === "nobody") {
    return (
      <PanelBody view="contact">
        <p className="pt-10 text-center text-xs text-muted-foreground">
          No one else to show for this email.
        </p>
      </PanelBody>
    );
  }
  if (state.kind === "loading") {
    return (
      <PanelBody view="contact" className="gap-3">
        <div aria-busy className="flex items-center gap-3">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3 w-3/5" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        </div>
        <Skeleton className="h-3 w-2/3" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-3/5" />
      </PanelBody>
    );
  }
  if (state.kind === "error") {
    return (
      <PanelBody view="contact">
        <div role="alert" className="flex flex-col items-center gap-2 px-2 pt-8 text-center">
          <AlertCircle aria-hidden className="size-icon text-muted-foreground" />
          <h3 className="text-sm font-medium text-foreground">
            Couldn't load {firstName(state.name)}'s details
          </h3>
          <p className="text-sm text-muted-foreground">
            Contacts didn't answer. The email is fine.
          </p>
          <Button size="sm" variant="secondary" onClick={actions.onRetry}>
            Retry
          </Button>
        </div>
      </PanelBody>
    );
  }
  const { person, mail } = state;
  const after = suggestion ? <LinkSuggestion s={suggestion} /> : null;
  return (
    <PanelBody view="contact">
      {person.automated ? (
        <Automated person={person} mail={mail} nowMs={nowMs} a={actions} />
      ) : person.contact ? (
        <Known
          key={person.email}
          person={person}
          mail={mail}
          nowMs={nowMs}
          offline={offline}
          a={actions}
          after={after}
        />
      ) : (
        <Unknown person={person} mail={mail} nowMs={nowMs} a={actions} after={after} />
      )}
    </PanelBody>
  );
}
