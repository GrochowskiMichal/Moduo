// HW-6 — the Page box (H86 a, studio group 5 frames `pagebox`, `scope-pick`
// and `when`): above the page dots in edit mode, opened from the page's name by
// the dots (or by adding a page). Name, what the page is about, and when Home
// opens on it. Fetched only when it first opens (its own chunk).
//
// - Name: names on demand (H7 b). Empty means the scope's name, then "Page N".
// - About: a project, client (a contact or a company), person (a workspace
//   member) or tag, searched in one list (H6 b); "Nothing" makes it plain.
// - When: any time, set times on chosen weekdays, or a status (H36 b).
// No motion (H62 b): it appears and goes at once.

import { Building2, Contact, Search, SquareCheck, Tag, User } from "lucide-react";
import { type ComponentType, useEffect, useId, useMemo, useRef, useState } from "react";

import { TimeInput } from "@/components/ui/date-field";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { ContactsModuleBundle } from "@/features/contacts/model";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { sessionResources, useResource } from "@/lib/resource-cache";
import { getRuntime } from "@/lib/runtime";
import { useStoreSnapshot, useWorkspaceStore } from "@/lib/sync/react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";

import { isKnownScopeKind } from "../engine/grid-engine";
import { type PagePatch, readWhen, weekdayShort, type WhenRule, writeWhen } from "../engine/pages";
import type { DashboardPage, PageScope, PageScopeKind } from "../engine/types";

/** The first "Set times" a page gets (the `when` frame): weekday mornings. */
const FIRST_TIMES: WhenRule = { kind: "times", days: [1, 2, 3, 4, 5], from: "07:00", to: "12:00" };
const FIRST_STATUS: WhenRule = { kind: "status", status: "focusing" };
/** How many matches the About search lists. */
const MAX_OPTIONS = 8;

const KIND_WORD: Record<PageScopeKind, string> = {
  client: "Client",
  project: "Project",
  person: "Person",
  tag: "Tag",
};

interface ScopeOption {
  scope: PageScope;
  word: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}

function iconFor(scope: PageScope): ScopeOption["icon"] {
  if (scope.kind === "client") return scope.entity === "contact" ? Contact : Building2;
  if (scope.kind === "project") return SquareCheck;
  if (scope.kind === "person") return User;
  return Tag;
}

function optionOf(scope: PageScope): ScopeOption {
  const word = isKnownScopeKind(scope.kind) ? KIND_WORD[scope.kind] : "";
  return { scope, word, icon: iconFor(scope) };
}

const byName = (a: ScopeOption, b: ScopeOption) =>
  (a.scope.label ?? "").localeCompare(b.scope.label ?? "");

/** Every scope the page could be about, from the reads in hand. */
function useScopeOptions(enabled: boolean): ScopeOption[] {
  const { selectedWorkspaceId: workspaceId, members, modulePermissions } = useWorkspace();
  const { userId } = useAuth();
  const store = useWorkspaceStore(
    getRuntime(),
    userId,
    workspaceId,
    enabled && modulePermissions.tasks !== "none",
  );
  const snap = useStoreSnapshot(store);
  // The same read the page's scopes use (hooks/use-page-scopes.ts).
  const contactsKey =
    enabled && modulePermissions.contacts !== "none" && userId && workspaceId
      ? `dashboard:scope-contacts:${userId}:${workspaceId}`
      : null;
  const contacts = useResource<ContactsModuleBundle>(contactsKey);
  useEffect(() => {
    const runtime = getRuntime();
    if (!contactsKey || !workspaceId || !runtime) return;
    void sessionResources.fetch(contactsKey, () => runtime.contacts.list(workspaceId));
  }, [contactsKey, workspaceId]);

  return useMemo(() => {
    const clients: ScopeOption[] = [
      ...(contacts.data?.companies ?? [])
        .filter((c) => !c.deletedAt)
        .map((c) => optionOf({ kind: "client", entity: "company", id: c.id, label: c.name })),
      ...(contacts.data?.contacts ?? [])
        .filter((c) => !c.deletedAt)
        .map((c) => optionOf({ kind: "client", entity: "contact", id: c.id, label: c.name })),
    ].sort(byName);
    const projects = snap.bundle.buckets
      .filter((b) => !b.isSystem && !b.deletedAt && !b.archivedAt)
      .map((b) => optionOf({ kind: "project", id: b.id, label: b.name }))
      .sort(byName);
    const people = members
      .filter((m) => m.isActive && !m.removedAt && m.displayName)
      .map((m) => optionOf({ kind: "person", id: m.userId, label: m.displayName ?? "" }))
      .sort(byName);
    const tags = snap.bundle.tags
      .map((t) => optionOf({ kind: "tag", id: t.id, label: t.name }))
      .sort(byName);
    return [...clients, ...projects, ...people, ...tags];
  }, [contacts.data, snap.bundle.buckets, snap.bundle.tags, members]);
}

/** Matches for a search; with none typed, the first two of each kind. */
export function matchOptions(all: readonly ScopeOption[], query: string): ScopeOption[] {
  const q = query.trim().toLowerCase();
  if (q) {
    return all.filter((o) => (o.scope.label ?? "").toLowerCase().includes(q)).slice(0, MAX_OPTIONS);
  }
  const seen = new Map<string, number>();
  return all.filter((o) => {
    const n = seen.get(o.scope.kind) ?? 0;
    seen.set(o.scope.kind, n + 1);
    return n < 2;
  });
}

const FIELD_LABEL = "mb-1.5 text-xs whitespace-nowrap text-subtle-foreground";
const OPTION =
  "flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm whitespace-nowrap";

export interface PageBoxProps {
  page: DashboardPage;
  /** Open on the search for what it's about (a new page, the `scope-pick` frame). */
  pickFirst?: boolean;
  onPatch: (patch: PagePatch) => void;
  onClose: () => void;
}

export function PageBox({ page, pickFirst = false, onPatch, onClose }: PageBoxProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const aboutRef = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(pickFirst);
  // Leaving the search (a pick, or Esc) puts focus on what it's about, so keys keep working.
  const wasPicking = useRef(pickFirst);
  useEffect(() => {
    if (wasPicking.current && !picking) aboutRef.current?.focus();
    wasPicking.current = picking;
  }, [picking]);
  const scope = page.scope && isKnownScopeKind(page.scope.kind) ? page.scope : null;
  const rule = readWhen(page.when);
  const whenMode = !rule ? "any" : rule.kind;
  const ids = useId();

  // The name field is focused when it opens (the search, on a new page).
  useEffect(() => {
    if (!pickFirst) nameRef.current?.focus();
  }, [pickFirst]);

  // A press outside closes it; the page's name by the dots toggles it itself.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target || boxRef.current?.contains(target)) return;
      if (target.closest("[data-page-name]")) return;
      onClose();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [onClose]);

  // Esc leaves the search first, then closes the box and goes back to the page's
  // name by the dots; never edit mode. On the document, so it works wherever focus is.
  const pickingRef = useRef(picking);
  pickingRef.current = picking;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      if (pickingRef.current) {
        setPicking(false);
        return;
      }
      onClose();
      document.querySelector<HTMLElement>("[data-page-name]")?.focus();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const setWhen = (next: WhenRule | null) => onPatch({ when: next ? writeWhen(next) : null });

  return (
    <div
      ref={boxRef}
      role="dialog"
      aria-label="This page"
      data-page-box=""
      className="absolute bottom-2 left-4 z-(--z-popover) grid w-(--home-page-box-w) gap-3.5 rounded-xl border border-hairline bg-popover p-4 text-popover-foreground shadow-lg"
    >
      <h4 className="text-sm font-semibold">This page</h4>

      <div>
        <label htmlFor={`${ids}-name`} className={cn(FIELD_LABEL, "block")}>
          Name
        </label>
        <NameField
          id={`${ids}-name`}
          inputRef={nameRef}
          value={page.name ?? ""}
          placeholder={scope?.label || "Named after what it's about"}
          onCommit={(name) => onPatch({ name })}
        />
      </div>

      <div>
        <p id={`${ids}-about`} className={FIELD_LABEL}>
          About
        </p>
        {picking ? (
          <ScopePicker
            labelledBy={`${ids}-about`}
            onPick={(next) => {
              onPatch({ scope: next });
              setPicking(false);
            }}
          />
        ) : (
          <button
            ref={aboutRef}
            type="button"
            aria-labelledby={`${ids}-about`}
            onClick={() => setPicking(true)}
            className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-sm ring-1 ring-border ring-inset hover:bg-state-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {scope ? (
              <>
                <ScopeIcon scope={scope} />
                <span className="truncate">
                  {scope.label || KIND_WORD[scope.kind as PageScopeKind]}
                </span>
                <span className="ml-auto text-xs text-subtle-foreground">
                  {KIND_WORD[scope.kind as PageScopeKind]}
                </span>
              </>
            ) : (
              <span className="truncate text-subtle-foreground">
                Anything: a client, project, person or tag
              </span>
            )}
          </button>
        )}
      </div>

      <div>
        <p className={FIELD_LABEL}>When</p>
        <SegmentedControl
          size="sm"
          aria-label="When Home opens on this page"
          value={whenMode}
          onValueChange={(mode) => {
            if (mode === whenMode) return;
            setWhen(mode === "times" ? FIRST_TIMES : mode === "status" ? FIRST_STATUS : null);
          }}
          items={[
            { value: "any", label: "Any time" },
            { value: "times", label: "Set times" },
            { value: "status", label: "When I'm…" },
          ]}
        />
        {rule?.kind === "times" ? <TimesFields rule={rule} onChange={setWhen} /> : null}
        {rule?.kind === "status" ? (
          <>
            <SegmentedControl
              className="mt-2.5"
              size="sm"
              aria-label="What you're doing"
              value={rule.status}
              onValueChange={(status) =>
                setWhen({ kind: "status", status: status === "meeting" ? "meeting" : "focusing" })
              }
              items={[
                { value: "focusing", label: "Focusing" },
                { value: "meeting", label: "In a meeting" },
              ]}
            />
            <p className="mt-2.5 text-xs text-subtle-foreground">
              Home opens on this page while you are. It never switches while you're looking.
            </p>
          </>
        ) : null}
      </div>
    </div>
  );
}

function ScopeIcon({ scope }: { scope: PageScope }) {
  const Icon = iconFor(scope);
  return <Icon className="size-icon-sm shrink-0 text-subtle-foreground" aria-hidden />;
}

/** The page's name: saved as you type (the dots follow), blank means the scope's name. */
function NameField({
  id,
  inputRef,
  value,
  placeholder,
  onCommit,
}: {
  id: string;
  inputRef: React.Ref<HTMLInputElement>;
  value: string;
  placeholder: string;
  onCommit: (name: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <Input
      id={id}
      ref={inputRef}
      size="sm"
      value={draft}
      placeholder={placeholder}
      maxLength={60}
      onChange={(e) => {
        setDraft(e.target.value);
        onCommit(e.target.value);
      }}
    />
  );
}

/** Search over clients, projects, people and tags (the `scope-pick` frame). */
function ScopePicker({
  labelledBy,
  onPick,
}: {
  labelledBy: string;
  onPick: (scope: PageScope | null) => void;
}) {
  const all = useScopeOptions(true);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const options = matchOptions(all, query);
  // The last row is "Nothing: a plain page".
  const count = options.length + 1;
  const at = Math.min(active, count - 1);
  const pick = (i: number) => onPick(i < options.length ? options[i]!.scope : null);

  return (
    <div>
      <label className="flex h-8 items-center gap-2 rounded-md px-2.5 ring-2 ring-ring ring-inset">
        <Search className="size-icon-sm shrink-0 text-subtle-foreground" aria-hidden />
        <input
          // biome-ignore lint/a11y/noAutofocus: the search is what the box opened for
          autoFocus
          role="combobox"
          aria-labelledby={labelledBy}
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={`${listId}-${at}`}
          value={query}
          placeholder="Search"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((at + (e.key === "ArrowDown" ? 1 : count - 1)) % count);
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(at);
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-subtle-foreground"
        />
      </label>
      <div id={listId} role="listbox" aria-labelledby={labelledBy} className="-mx-2 mt-1.5">
        {options.map((o, i) => (
          <button
            key={`${o.scope.kind}:${o.scope.id}`}
            id={`${listId}-${i}`}
            type="button"
            role="option"
            aria-selected={i === at}
            tabIndex={-1}
            onMouseEnter={() => setActive(i)}
            onClick={() => pick(i)}
            className={cn(OPTION, i === at && "bg-state-hover")}
          >
            <o.icon className="size-icon-sm shrink-0 text-subtle-foreground" aria-hidden />
            <span className="truncate">{o.scope.label}</span>
            <span className="ml-auto text-xs text-subtle-foreground">{o.word}</span>
          </button>
        ))}
        {query.trim() && options.length === 0 ? (
          <p className="px-2 py-1.5 text-sm text-subtle-foreground">Nothing by that name</p>
        ) : null}
        <button
          id={`${listId}-${options.length}`}
          type="button"
          role="option"
          aria-selected={at === options.length}
          tabIndex={-1}
          onMouseEnter={() => setActive(options.length)}
          onClick={() => pick(options.length)}
          className={cn(OPTION, "text-muted-foreground", at === options.length && "bg-state-hover")}
        >
          Nothing: a plain page
        </button>
      </div>
    </div>
  );
}

/** Set times: the weekdays and the window (the `when` frame). */
function TimesFields({
  rule,
  onChange,
}: {
  rule: Extract<WhenRule, { kind: "times" }>;
  onChange: (rule: WhenRule) => void;
}) {
  const toggle = (day: number) => {
    const days = rule.days.includes(day) ? rule.days.filter((d) => d !== day) : [...rule.days, day];
    // At least one day: the last one stays on.
    if (days.length > 0) onChange({ ...rule, days: days.sort((a, b) => a - b) });
  };
  return (
    <>
      <div className="mt-2.5 flex gap-1" role="group" aria-label="Days">
        {[1, 2, 3, 4, 5, 6, 7].map((day) => {
          const on = rule.days.includes(day);
          return (
            <button
              key={day}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(day)}
              className={cn(
                "grid h-7 w-8 place-items-center rounded-md text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on
                  ? "bg-state-active text-foreground"
                  : "text-muted-foreground ring-1 ring-border ring-inset hover:bg-state-hover",
              )}
            >
              {weekdayShort(day)}
            </button>
          );
        })}
      </div>
      <div className="mt-2.5 flex items-center gap-2 text-sm text-muted-foreground">
        <TimeInput
          aria-label="From"
          className="w-24"
          value={rule.from}
          step={30}
          live
          onValueChange={(from) => {
            if (from && from !== rule.to) onChange({ ...rule, from });
          }}
        />
        <span>to</span>
        <TimeInput
          aria-label="To"
          className="w-24"
          value={rule.to}
          step={30}
          live
          onValueChange={(to) => {
            if (to && to !== rule.from) onChange({ ...rule, to });
          }}
        />
      </div>
      <p className="mt-2.5 text-xs text-subtle-foreground">
        Home opens on this page at these times. It never switches while you're looking.
      </p>
    </>
  );
}
