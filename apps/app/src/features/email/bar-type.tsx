// New → Email in the bar (specs/search-and-new.md §4.2, SN-10, AC29; frame #new-email). The
// line is the subject; `@ana` picks who it's to from Contacts (↓ ↵ on the rows, or a space
// takes the first) and a typed address is a recipient as it stands. Each recipient is a pill.
// With nothing typed, "Start from a template" lists Mail's templates (MV4-4). ↵ opens Mail's
// composer with all of it filled (6 a): Mail writes and sends, the bar only starts it. Mail
// lives on this computer, so on the web the type is greyed (new-body.tsx, Mail 59 b).

import { useNavigate } from "@tanstack/react-router";
import { AtSign, LayoutTemplate, Mail, Plus, User } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  moveActive,
  NEW_LINE_CLASS,
  NewFrame,
  type NewPill,
  type NewRow,
  NewRows,
  type NewTypeBodyProps,
} from "@/components/app/bar/new/new-frame";
import { ChipButton, ChipHint, PickerPill } from "@/components/ui/chip";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/providers/auth-provider";
import { useWorkspace } from "@/providers/workspace-provider";

import { useContactsDirectory } from "../contacts/hooks/use-contacts-directory";
import { barPrefill, requestBarCompose } from "./compose/bar-compose";
import { type EmailSettingsMirror, startEmailSettingsMirror } from "./settings/mirror";
import { refreshOnSettingsChanged } from "./settings/settings-changed";
import { useMailStore } from "./store/use-mail-store";
import { templateMeta, templatesFromItems, type V4Template } from "./v4/templates";

/** Someone an email can go to: a contact's name and address, or an address as typed. */
export type MailPerson = { name: string; email: string };

const ADDRESS = /(^|\s)([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})(?=\s|$)/g;
/** "@ana" at the end of the line, still being typed. */
const MENTION_END = /(^|\s)@(\S*)$/;
/** "@ana " anywhere: a finished mention (a space after it). */
const MENTION_DONE = /(^|\s)@(\S+)(?=\s)/;
/** An "@word" still in the line: someone it found nobody for. */
const MENTION_LEFT = /(^|\s)@\S/;

/** "Ana Kowalska <ana@acme.com>", or the bare address. */
export function addressLine(p: MailPerson): string {
  const name = p.name.trim();
  return name && name.toLowerCase() !== p.email.toLowerCase()
    ? `${name.replace(/[<>",]/g, "")} <${p.email}>`
    : p.email;
}

/** The people whose name (any word) or address starts with what was typed after "@". */
export function mailMatches(people: readonly MailPerson[], word: string, limit = 6): MailPerson[] {
  const w = word.trim().toLowerCase();
  return people
    .filter(
      (p) =>
        !w ||
        p.email.toLowerCase().startsWith(w) ||
        p.name
          .toLowerCase()
          .split(/\s+/)
          .some((part) => part.startsWith(w)),
    )
    .slice(0, limit);
}

/** The line read: addresses typed in it (unless kept as words) and the subject left over. */
export function readEmailLine(
  line: string,
  literal: ReadonlySet<string>,
): { addresses: string[]; subject: string } {
  const addresses: string[] = [];
  let subject = line;
  for (const m of line.matchAll(ADDRESS)) {
    const a = m[2]!;
    if (literal.has(a.toLowerCase())) continue;
    if (!addresses.some((x) => x.toLowerCase() === a.toLowerCase())) addresses.push(a);
    subject = subject.replace(a, " ");
  }
  return { addresses, subject: subject.replace(/\s+/g, " ").trim() };
}

/** Mail's templates, from the settings mirror Mail itself reads (they sync like snippets). */
function useMailTemplates(userId: string | null): V4Template[] {
  const [mirror, setMirror] = useState<EmailSettingsMirror | null>(null);
  useEffect(() => {
    if (!userId) return;
    const started = startEmailSettingsMirror(userId);
    setMirror(started?.mirror ?? null);
    const off = started ? refreshOnSettingsChanged(started.mirror) : () => {};
    return () => {
      off();
      started?.stop();
    };
  }, [userId]);
  const items = useSyncExternalStore(mirror?.subscribe ?? noSubscribe, mirror?.items ?? noItems);
  return useMemo(() => templatesFromItems(items), [items]);
}
const NO_ITEMS: never[] = [];
const noItems = () => NO_ITEMS;
const noSubscribe = () => () => {};

/** Contacts with an address, as Mail's recipients. */
function useMailPeople(): MailPerson[] {
  const { runtime } = useAuth();
  const { selectedWorkspaceId } = useWorkspace();
  const { bundle } = useContactsDirectory(runtime, selectedWorkspaceId);
  return useMemo(() => {
    const out: MailPerson[] = [];
    for (const c of bundle.contacts) {
      if (c.deletedAt) continue;
      const email = (c.email ?? c.emails[0]?.value ?? "").trim();
      if (email) out.push({ name: c.name || email, email });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }, [bundle.contacts]);
}

const sameAddress = (a: MailPerson, b: MailPerson) =>
  a.email.toLowerCase() === b.email.toLowerCase();

export function EmailNewBody({
  token,
  tabsRow,
  draft,
  onDraftChange,
  onDone,
  registerEscape,
}: NewTypeBodyProps) {
  const { userId } = useAuth();
  const navigate = useNavigate();
  const account = useMailStore((s) => s.accounts[0]?.address ?? null);
  const people = useMailPeople();
  const templates = useMailTemplates(userId);
  const [line, setLine] = useState(draft);
  const [to, setTo] = useState<MailPerson[]>([]);
  const [cc, setCc] = useState<MailPerson[]>([]);
  const [literal, setLiteral] = useState<ReadonlySet<string>>(new Set());
  const [active, setActive] = useState(-1);
  const [ccOpen, setCcOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const read = readEmailLine(line, literal);
  const typed = read.addresses.map((email) => ({ name: email, email }));
  const allTo = [...to, ...typed.filter((t) => !to.some((p) => sameAddress(p, t)))];
  const mention = MENTION_END.exec(line);
  const matches = mention
    ? mailMatches(people, mention[2]!).filter((p) => !allTo.some((t) => sameAddress(t, p)))
    : [];
  const showTemplates = !mention && line.trim() === "" && allTo.length === 0;
  const rows: NewRow[] = showTemplates
    ? templates.map((t) => ({
        key: t.id,
        icon: LayoutTemplate,
        label: t.name,
        meta: templateMeta(t) || null,
        side: "Template",
      }))
    : matches.map((p) => ({ key: p.email, icon: User, label: p.name, meta: p.email }));
  const shown = Math.min(active, rows.length - 1);

  // Esc on a highlighted row goes back to the line first.
  const activeRef = useRef(shown);
  useEffect(() => {
    activeRef.current = shown;
  }, [shown]);
  useEffect(() => {
    registerEscape(() => {
      if (activeRef.current < 0) return false;
      setActive(-1);
      return true;
    });
    return () => registerEscape(null);
  }, [registerEscape]);

  const type = (next: string) => {
    // "@ana " with a space after: the first match is picked and the mention leaves the line.
    const done = MENTION_DONE.exec(next);
    const hit = done
      ? mailMatches(people, done[2]!).find((p) => !to.some((t) => sameAddress(t, p)))
      : undefined;
    if (done && hit) {
      setTo((list) => [...list, hit]);
      next = `${next.slice(0, done.index)}${done[1]}${next.slice(done.index + done[0].length)}`
        .replace(/\s+/g, " ")
        .replace(/^\s/, "");
    }
    setLine(next);
    onDraftChange(next);
    setActive(-1);
  };

  const open = (template: V4Template | null) => {
    requestBarCompose(
      barPrefill({
        to: allTo.map(addressLine),
        cc: cc.map(addressLine),
        subject: read.subject,
      }),
      template,
    );
    onDraftChange("");
    void navigate({ to: "/email" });
    onDone();
  };

  const pickRow = (index: number) => {
    if (showTemplates) {
      const t = templates[index];
      if (t) open(t);
      return;
    }
    const p = matches[index];
    if (!p || !mention) return;
    setTo((list) => [...list, p]);
    // The "@ana" typed to find them leaves the line.
    const next = line.slice(0, mention.index + mention[1]!.length).trimEnd();
    const kept = next ? `${next} ` : "";
    setLine(kept);
    onDraftChange(kept);
    setActive(-1);
    inputRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const moved = moveActive(e.key, shown, rows.length);
    if (moved !== null) {
      e.preventDefault();
      setActive(moved);
      return;
    }
    if (e.key === "Backspace" && line === "" && to.length > 0) {
      e.preventDefault();
      setTo((list) => list.slice(0, -1));
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (shown >= 0) pickRow(shown);
    // While "@ana" is being typed, ↵ takes the first match (as a space would). An "@word"
    // that found nobody, here or earlier in the line, keeps ↵ from opening: it never lands
    // in the subject.
    else if (mention) pickRow(0);
    else if (!MENTION_LEFT.test(line)) open(null);
  };

  const focus = () => inputRef.current?.focus();
  const pills: NewPill[] = [
    ...to.map((p) => ({
      key: `to:${p.email}`,
      icon: <AtSign aria-hidden className="size-icon-sm" />,
      label: `To ${p.name}`,
      undo: () => setTo((list) => list.filter((x) => !sameAddress(x, p))),
    })),
    ...typed
      .filter((t) => !to.some((p) => sameAddress(p, t)))
      .map((p) => ({
        key: `typed:${p.email}`,
        icon: <Mail aria-hidden className="size-icon-sm" />,
        label: `To ${p.email}`,
        undo: () => setLiteral((s) => new Set([...s, p.email.toLowerCase()])),
      })),
    ...cc.map((p) => ({
      key: `cc:${p.email}`,
      icon: <AtSign aria-hidden className="size-icon-sm" />,
      label: `Cc ${p.name}`,
      undo: () => setCc((list) => list.filter((x) => !sameAddress(x, p))),
    })),
  ].map((p) => ({ ...p, undo: () => (p.undo(), focus()) }));

  const adds: ReactNode[] = [];
  if (allTo.length === 0)
    adds.push(
      <ChipButton
        key="to"
        offer
        icon={Plus}
        onClick={() => {
          type(line.trim() ? `${line.trimEnd()} @` : "@");
          focus();
        }}
      >
        To
        <ChipHint>@</ChipHint>
      </ChipButton>,
    );
  if (cc.length === 0)
    adds.push(
      <PickerPill
        key="cc"
        label="Cc"
        offer
        icon={Plus}
        value={null}
        open={ccOpen}
        onOpenChange={setCcOpen}
        contentClassName="max-h-72 min-w-56 overflow-y-auto"
        content={
          people.length ? (
            people.slice(0, 50).map((p) => (
              <DropdownMenuItem key={p.email} onSelect={() => setCc((list) => [...list, p])}>
                <User aria-hidden />
                <span className="truncate">{p.name}</span>
              </DropdownMenuItem>
            ))
          ) : (
            <DropdownMenuItem disabled>No contacts with an email yet</DropdownMenuItem>
          )
        }
      />,
    );

  return (
    <NewFrame
      slot="bar-new-email"
      token={token}
      tabsRow={tabsRow}
      destination={account ?? "Mail"}
      pills={pills}
      adds={adds}
      line={
        <input
          ref={inputRef}
          // The bar opened on Email: the line is where you type.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          value={line}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Email"
          placeholder={allTo.length ? "Subject" : "To, or ↵ for a blank email"}
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls="bar-new-email-rows"
          aria-activedescendant={shown >= 0 ? `bar-new-email-rows-${shown}` : undefined}
          className={NEW_LINE_CLASS}
        />
      }
    >
      <NewRows
        id="bar-new-email-rows"
        heading={showTemplates ? "Start from a template" : "To"}
        active={shown}
        onPick={pickRow}
        rows={rows}
      />
    </NewFrame>
  );
}
