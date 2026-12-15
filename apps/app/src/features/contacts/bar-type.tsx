// New → Person and New → Company in the bar (specs/search-and-new.md §4.2, SN-10; frames
// #new-person, #new-company). The line is the name; an email, a phone (Person) or a web
// address (Company) and #tags in it become pills, each a click away from being words again.
// Under it, what else you can add (Email, Phone, Company, Tags; Website, Tags), each gone once
// set (AC24), and the duplicate guard: what's already in Contacts shows as you type; ↓ ↵
// opens one instead, ↵ alone still adds (AC30). ⌘↵ adds and keeps the bar.

import { Building2, Globe, Hash, Mail, Phone, Plus, User } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import {
  moveActive,
  NEW_LINE_CLASS,
  NewFrame,
  type NewPill,
  NewRows,
  type NewTypeBodyProps,
} from "@/components/app/bar/new/new-frame";
import { ChipButton, ChipHint, PickerPill } from "@/components/ui/chip";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { undoToast } from "@/lib/undo-toast";
import { useAuth } from "@/providers/auth-provider";
import { useWorkspace } from "@/providers/workspace-provider";

import { openReferenceFull } from "../spine/references/open";
import { createOrAttachByName, type TagContext } from "../tags/store";
import { announceContactsChanged } from "./contacts-changed";
import { findCompanyDuplicates, findDuplicates, siteDomain } from "./dedupe";
import { useContactsDirectory } from "./hooks/use-contacts-directory";
import type { Company } from "./model";

// ── Reading the line ────────────────────────────────────────────────────────

const EMAIL = /(^|\s)([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})(?=\s|$)/;
const PHONE = /(^|\s)(\+?\(?\d[\d\s().-]{5,}\d)(?=\s|$)/;
const TAG = /(^|\s)#([\p{L}\p{N}_-]+)/gu;

const digits = (s: string) => s.replace(/\D/g, "").length;

/** Take the first match of `re` out of `text`: its value and the text without it. */
function cut(text: string, re: RegExp): { value: string | null; rest: string } {
  const m = re.exec(text);
  if (!m) return { value: null, rest: text };
  const start = m.index + m[1]!.length;
  return {
    value: m[2]!.trim(),
    rest: `${text.slice(0, start)} ${text.slice(m.index + m[0].length)}`,
  };
}

/** The #tags in a line, and the line without them. */
function cutTags(text: string): { tags: string[]; rest: string } {
  const tags: string[] = [];
  for (const m of text.matchAll(TAG)) {
    const t = m[2]!;
    if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
  }
  return { tags, rest: tags.length ? text.replace(TAG, " ") : text };
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

export type PersonLine = {
  name: string;
  email: string | null;
  phone: string | null;
  tags: string[];
};

/** Kinds whose pill was clicked: their words stay words for this draft. */
export type Literal = Partial<Record<"email" | "phone" | "website" | "tags", boolean>>;

/** "Anna Kowalska anna.k@acme.com +48 600 100 200 #client" → its parts. */
export function readPersonLine(line: string, literal: Literal = {}): PersonLine {
  let rest = line;
  let email: string | null = null;
  let phone: string | null = null;
  let tags: string[] = [];
  if (!literal.email) ({ value: email, rest } = cut(rest, EMAIL));
  if (!literal.phone) {
    const hit = cut(rest, PHONE);
    if (hit.value && digits(hit.value) >= 7) ({ value: phone, rest } = hit);
  }
  if (!literal.tags) ({ tags, rest } = cutTags(rest));
  return { name: squash(rest), email, phone, tags };
}

export type CompanyLine = { name: string; website: string | null; tags: string[] };

/** "https://www.Acme.com/about" → "Acme.com": a site as a name, its case kept. */
function siteName(website: string | null): string {
  if (!website) return "";
  return website
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/[/?#].*$/, "");
}

/** "Acme Studio acme.com #client" → its parts. */
export function readCompanyLine(line: string, literal: Literal = {}): CompanyLine {
  let rest = line;
  let website: string | null = null;
  let tags: string[] = [];
  if (!literal.website) {
    const words = rest.split(/\s+/);
    const at = words.findIndex((w) => siteDomain(w) !== null);
    if (at >= 0) {
      website = words[at]!;
      words.splice(at, 1);
      rest = words.join(" ");
    }
  }
  if (!literal.tags) ({ tags, rest } = cutTags(rest));
  // "Booking.com": the website is also the name, when nothing else is (as typed, without
  // its scheme, www. or path).
  const name = squash(rest) || siteName(website);
  return { name, website, tags };
}

// ── The bodies ──────────────────────────────────────────────────────────────

/** The directory, the place, and a writer for the tags and the toast; shared by both. */
function useContactsNew() {
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId: workspaceId } = useWorkspace();
  const { bundle } = useContactsDirectory(runtime, workspaceId);
  return { runtime, userId, workspaceId, bundle };
}

/** Put the typed #tags on the new item once it exists. */
function tagWhenMade(
  ctx: TagContext,
  tags: readonly string[],
  entityType: "contact" | "company",
  id: Promise<string | null>,
): void {
  for (const tag of tags) createOrAttachByName(ctx, tag, { entityType, entityId: id });
}

/** The line's keys: ↓↑ into the matches, ↵ opens the highlighted one or adds, ⌘↵ adds and keeps. */
function useLineKeys(a: {
  count: number;
  open: (index: number) => void;
  make: (more: boolean) => void;
  registerEscape: NewTypeBodyProps["registerEscape"];
}) {
  const [active, setActive] = useState(-1);
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  const { registerEscape } = a;
  // Esc on a highlighted match goes back to the line first.
  useEffect(() => {
    registerEscape(() => {
      if (activeRef.current < 0) return false;
      setActive(-1);
      return true;
    });
    return () => registerEscape(null);
  }, [registerEscape]);
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const moved = moveActive(e.key, active, a.count);
    if (moved !== null && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      setActive(moved);
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const more = e.metaKey || e.ctrlKey;
    if (active >= 0 && active < a.count && !more) a.open(active);
    else a.make(more);
  };
  return { active: Math.min(active, a.count - 1), setActive, onKeyDown };
}

/** A part's add: a quiet dashed offer showing the typing that sets it. */
function AddOffer({ label, hint, onClick }: { label: string; hint?: string; onClick: () => void }) {
  return (
    <ChipButton offer icon={Plus} onClick={onClick}>
      {label}
      {hint ? <ChipHint>{hint}</ChipHint> : null}
    </ChipButton>
  );
}

function tagPills(tags: readonly string[], undo: () => void): NewPill[] {
  return tags.map((t) => ({
    key: `tag:${t}`,
    icon: <Hash aria-hidden className="size-icon-sm" />,
    label: t,
    undo,
  }));
}

export function PersonNewBody({
  token,
  tabsRow,
  draft,
  onDraftChange,
  onDone,
  registerEscape,
}: NewTypeBodyProps) {
  const { runtime, userId, workspaceId, bundle } = useContactsNew();
  const [line, setLine] = useState(draft);
  const [literal, setLiteral] = useState<Literal>({});
  const [company, setCompany] = useState<Company | null>(null);
  const [companyOpen, setCompanyOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const busy = useRef(false);

  const read = readPersonLine(line, literal);
  const name = read.name || read.email || "";
  const matches = name || read.email ? findDuplicates(read, bundle.contacts) : [];
  const companyName = (id: string | null) =>
    id ? (bundle.companies.find((c) => c.id === id)?.name ?? null) : null;

  const type = (next: string) => {
    setLine(next);
    onDraftChange(next);
    keys.setActive(-1);
  };
  const focus = () => inputRef.current?.focus();
  const insert = (words: string) => {
    type(`${line.trimEnd()}${words}`);
    focus();
  };

  const open = (index: number) => {
    const hit = matches[index];
    if (!hit) return;
    openReferenceFull({ type: "contact", id: hit.id });
    onDone();
  };

  const make = (more: boolean) => {
    if (busy.current || !runtime || !workspaceId || !name) return;
    busy.current = true;
    const contacts = runtime.contacts;
    const saved = contacts
      .createContact({
        workspaceId,
        name,
        email: read.email,
        phone: read.phone,
        companyId: company?.id ?? null,
      })
      .then(
        (row) => {
          announceContactsChanged();
          return row.id;
        },
        (e: unknown) => {
          toast.error("Couldn't add the person.", {
            description: e instanceof Error ? e.message : undefined,
          });
          return null;
        },
      );
    tagWhenMade({ runtime, workspaceId, userId }, read.tags, "contact", saved);
    const toastId = undoToast(name, {
      description: company ? `Person at ${company.name}` : "Person",
      onUndo: () =>
        void saved.then(async (id) => {
          if (!id) return;
          await contacts.deleteContact({ workspaceId, contactId: id }).then(
            () => announceContactsChanged(),
            () => toast.error(`Couldn't undo ${name}.`),
          );
        }),
      link: {
        label: "Open",
        onClick: () => void saved.then((id) => id && openReferenceFull({ type: "contact", id })),
      },
    });
    void saved.then((id) => {
      if (!id) toast.dismiss(toastId);
    });
    if (!more) return onDone();
    busy.current = false;
    // ⌘↵: the next one starts empty; the company carries over (the same team, often).
    type("");
    setLiteral({});
    focus();
  };

  const keys = useLineKeys({ count: matches.length, open, make, registerEscape });

  const pills: NewPill[] = [];
  if (read.email)
    pills.push({
      key: "email",
      icon: <Mail aria-hidden className="size-icon-sm" />,
      label: read.email,
      undo: () => setLiteral((l) => ({ ...l, email: true })),
    });
  if (read.phone)
    pills.push({
      key: "phone",
      icon: <Phone aria-hidden className="size-icon-sm" />,
      label: read.phone,
      undo: () => setLiteral((l) => ({ ...l, phone: true })),
    });
  if (company)
    pills.push({
      key: "company",
      icon: <Building2 aria-hidden className="size-icon-sm" />,
      label: company.name,
      undo: () => setCompany(null),
    });
  pills.push(...tagPills(read.tags, () => setLiteral((l) => ({ ...l, tags: true }))));

  const companies = [...bundle.companies]
    .filter((c) => !c.deletedAt)
    .sort((a, b) => a.name.localeCompare(b.name));
  const adds: ReactNode[] = [];
  if (!read.email) adds.push(<AddOffer key="email" label="Email" onClick={focus} />);
  if (!read.phone) adds.push(<AddOffer key="phone" label="Phone" onClick={focus} />);
  if (!company)
    adds.push(
      <PickerPill
        key="company"
        label="Company"
        offer
        icon={Plus}
        value={null}
        open={companyOpen}
        onOpenChange={setCompanyOpen}
        contentClassName="max-h-72 min-w-56 overflow-y-auto"
        content={
          companies.length ? (
            companies.map((c) => (
              <DropdownMenuItem key={c.id} onSelect={() => setCompany(c)}>
                <Building2 aria-hidden />
                <span className="truncate">{c.name}</span>
              </DropdownMenuItem>
            ))
          ) : (
            <DropdownMenuItem disabled>No companies yet</DropdownMenuItem>
          )
        }
      />,
    );
  if (read.tags.length === 0)
    adds.push(<AddOffer key="tags" label="Tags" hint="#" onClick={() => insert(" #")} />);

  return (
    <NewFrame
      slot="bar-new-person"
      token={token}
      tabsRow={tabsRow}
      destination="People"
      pills={pills.map((p) => ({ ...p, undo: () => (p.undo(), focus()) }))}
      adds={adds}
      line={
        <input
          ref={inputRef}
          // The bar opened on Person: the line is where you type.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          value={line}
          onChange={(e) => type(e.target.value)}
          onKeyDown={keys.onKeyDown}
          aria-label="Person"
          placeholder="Name, email, phone"
          role="combobox"
          aria-expanded={matches.length > 0}
          aria-controls="bar-new-person-matches"
          aria-activedescendant={
            keys.active >= 0 ? `bar-new-person-matches-${keys.active}` : undefined
          }
          className={NEW_LINE_CLASS}
        />
      }
    >
      <NewRows
        id="bar-new-person-matches"
        heading="Already in Contacts"
        active={keys.active}
        onPick={open}
        rows={matches.map((c) => ({
          key: c.id,
          icon: User,
          label: c.name || c.email || "Unnamed",
          meta: [companyName(c.companyId), c.email].filter(Boolean).join(", ") || null,
          side: "Open instead",
        }))}
      />
    </NewFrame>
  );
}

export function CompanyNewBody({
  token,
  tabsRow,
  draft,
  onDraftChange,
  onDone,
  registerEscape,
}: NewTypeBodyProps) {
  const { runtime, userId, workspaceId, bundle } = useContactsNew();
  const [line, setLine] = useState(draft);
  const [literal, setLiteral] = useState<Literal>({});
  const inputRef = useRef<HTMLInputElement | null>(null);
  const busy = useRef(false);

  const read = readCompanyLine(line, literal);
  const name = read.name;
  const matches = name || read.website ? findCompanyDuplicates(read, bundle.companies) : [];
  const people = (id: string) => bundle.contacts.filter((c) => c.companyId === id && !c.deletedAt);

  const type = (next: string) => {
    setLine(next);
    onDraftChange(next);
    keys.setActive(-1);
  };
  const focus = () => inputRef.current?.focus();

  const open = (index: number) => {
    const hit = matches[index];
    if (!hit) return;
    openReferenceFull({ type: "company", id: hit.id });
    onDone();
  };

  const make = (more: boolean) => {
    if (busy.current || !runtime || !workspaceId || !name) return;
    busy.current = true;
    const contacts = runtime.contacts;
    const domain = siteDomain(read.website);
    const saved = contacts
      .createCompany({
        workspaceId,
        name,
        website: read.website,
        // Its domain is the email-domain key that files new people under it (AC7).
        ...(domain ? { domains: [domain] } : {}),
      })
      .then(
        (row) => {
          announceContactsChanged();
          return row.id;
        },
        (e: unknown) => {
          toast.error("Couldn't add the company.", {
            description: e instanceof Error ? e.message : undefined,
          });
          return null;
        },
      );
    tagWhenMade({ runtime, workspaceId, userId }, read.tags, "company", saved);
    // A new company has no people yet: deleting it takes nothing else with it.
    const toastId = undoToast(name, {
      description: "Company",
      onUndo: () =>
        void saved.then(async (id) => {
          if (!id) return;
          await contacts.deleteCompany({ workspaceId, companyId: id }).then(
            () => announceContactsChanged(),
            () => toast.error(`Couldn't undo ${name}.`),
          );
        }),
      link: {
        label: "Open",
        onClick: () => void saved.then((id) => id && openReferenceFull({ type: "company", id })),
      },
    });
    void saved.then((id) => {
      if (!id) toast.dismiss(toastId);
    });
    if (!more) return onDone();
    busy.current = false;
    type("");
    setLiteral({});
    focus();
  };

  const keys = useLineKeys({ count: matches.length, open, make, registerEscape });

  const pills: NewPill[] = [];
  if (read.website)
    pills.push({
      key: "website",
      icon: <Globe aria-hidden className="size-icon-sm" />,
      label: read.website,
      undo: () => setLiteral((l) => ({ ...l, website: true })),
    });
  pills.push(...tagPills(read.tags, () => setLiteral((l) => ({ ...l, tags: true }))));

  const adds: ReactNode[] = [];
  if (!read.website)
    adds.push(<AddOffer key="website" label="Website" hint="acme.com" onClick={focus} />);
  if (read.tags.length === 0)
    adds.push(
      <AddOffer
        key="tags"
        label="Tags"
        hint="#"
        onClick={() => {
          type(`${line.trimEnd()} #`);
          focus();
        }}
      />,
    );

  return (
    <NewFrame
      slot="bar-new-company"
      token={token}
      tabsRow={tabsRow}
      destination="Companies"
      pills={pills.map((p) => ({ ...p, undo: () => (p.undo(), focus()) }))}
      adds={adds}
      line={
        <input
          ref={inputRef}
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          value={line}
          onChange={(e) => type(e.target.value)}
          onKeyDown={keys.onKeyDown}
          aria-label="Company"
          placeholder="Company name"
          role="combobox"
          aria-expanded={matches.length > 0}
          aria-controls="bar-new-company-matches"
          aria-activedescendant={
            keys.active >= 0 ? `bar-new-company-matches-${keys.active}` : undefined
          }
          className={NEW_LINE_CLASS}
        />
      }
    >
      <NewRows
        id="bar-new-company-matches"
        heading="Already in Contacts"
        active={keys.active}
        onPick={open}
        rows={matches.map((c) => {
          const n = people(c.id).length;
          return {
            key: c.id,
            icon: Building2,
            label: c.name,
            meta: [
              siteDomain(c.website) ?? c.domains[0] ?? null,
              n ? `${n} ${n === 1 ? "person" : "people"}` : null,
            ]
              .filter(Boolean)
              .join(", "),
            side: "Open instead",
          };
        })}
      />
    </NewFrame>
  );
}
