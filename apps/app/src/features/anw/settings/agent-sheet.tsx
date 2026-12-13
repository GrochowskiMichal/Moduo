// Settings → Crew → New agent / Edit agent (CREW-4, specs/anw-crew.md
// §Product behavior 2, frame 2A, M5 and M6). The left side previews the agent;
// the right side holds Who it is, What it may do and, folded under More, the
// per-module mandate (Custom) and whatever the section mounts there for an
// existing agent (runner, cloud fallback, hands-off and limits). Everything is
// a draft until Save; Pause, Resume and Remove act at once. The server holds
// every rule and its words show under the field they're about.

import {
  DI_COLORS,
  DI_FACES,
  DI_MANDATE_PRESETS,
  DI_NAME_MAX,
  DI_NAME_MIN,
  DI_ROLE_MAX,
  type DiColor,
  type DiFace,
  type DiRequestPolicy,
} from "@contracts/vocabularies";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../../components/ui/alert-dialog";
import { DiAvatar } from "../../../components/ui/avatar";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Eyebrow } from "../../../components/ui/eyebrow";
import { Input } from "../../../components/ui/input";
import { PropertyRow } from "../../../components/ui/property-row";
import { SegmentedControl } from "../../../components/ui/segmented-control";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "../../../components/ui/sheet";
import type { DelegatedIdentity, DiIdentity, DiMandate } from "../../../lib/runtime.types.anw";
import type { WorkspaceApiKey } from "../../../lib/runtime.types.workspace";
import { cn } from "../../../lib/utils";
import { nextColor, suggestFace, suggestName } from "../crew-names";
import {
  mandateChanges,
  MandateFields,
  type MandatePreset,
  PRESET_LABEL,
  presetOf,
  PRESETS,
  RequestsField,
} from "./di-section";

/** What Save sends: for a new agent the whole identity and mandate, for an edit only what changed. */
export type AgentChanges = {
  identity: DiIdentity;
  mandate: Partial<DiMandate>;
  requests?: DiRequestPolicy;
};

const COLOR_LABEL: Record<DiColor, string> = {
  blue: "Blue",
  green: "Green",
  amber: "Amber",
  violet: "Violet",
  teal: "Teal",
  pink: "Pink",
};

const MODEL_LABEL = { auto: "Auto", opus: "Opus", sonnet: "Sonnet", haiku: "Haiku" } as const;
const EFFORT_LABEL = { auto: "Auto", low: "Low", medium: "Medium", high: "High" } as const;

/** The model chip: "Auto", "Sonnet", "Opus · High". */
export function modelChip(agent: Pick<DelegatedIdentity, "model" | "effort">): string {
  const model = MODEL_LABEL[agent.model ?? "auto"];
  const effort = agent.effort ?? "auto";
  return effort === "auto" ? model : `${model} · ${EFFORT_LABEL[effort]}`;
}

/** A name error the server or the length check gave belongs under Name. */
function isNameError(message: string): boolean {
  return /name|characters/i.test(message);
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The agent edited; null for a new one. */
  agent: DelegatedIdentity | null;
  /** The workspace's live agents, for the suggested name, face and colour. */
  crew: readonly DelegatedIdentity[];
  userId: string;
  /** "Mike's crew" under the preview; null when the person can't be named. */
  crewName: string | null;
  /** Keys and apps acting as the agent; null when they can't be read here. */
  connections: readonly WorkspaceApiKey[] | null;
  /** On the web: the line that says agents run from the desktop app. */
  desktop: boolean;
  busy: boolean;
  /** Resolves to the server's words when it refuses, or null once saved. */
  onSave: (changes: AgentChanges) => Promise<string | null>;
  onPause: () => void;
  onResume: () => void;
  onRemove: () => void;
  /** An existing agent's advanced groups (M6), shown under More. */
  more?: ReactNode;
};

export function AgentSheet({ open, onOpenChange, agent, ...rest }: Props) {
  const title = agent ? `Edit ${agent.name}` : "New agent";
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-3xl">
        <SheetHeader className="sr-only">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>
            {agent ? "Change who it is and what it may do." : "Create an agent that works for you."}
          </SheetDescription>
        </SheetHeader>
        {open ? <AgentForm agent={agent} onOpenChange={onOpenChange} {...rest} /> : null}
      </SheetContent>
    </Sheet>
  );
}

type Draft = {
  name: string;
  role: string;
  color: DiColor | null;
  face: DiFace;
  mandate: DiMandate;
  /** Custom was picked, or the mandate matches no preset. */
  custom: boolean;
  requests: DiRequestPolicy;
};

function initialDraft(
  agent: DelegatedIdentity | null,
  crew: readonly DelegatedIdentity[],
  userId: string,
): Draft {
  if (agent) {
    return {
      name: agent.name,
      role: agent.role ?? "",
      color: agent.color ?? null,
      face: agent.face ?? DI_FACES[0],
      mandate: { ...agent.mandate },
      custom: presetOf(agent.mandate) === "custom",
      requests: agent.requestsFromOthers,
    };
  }
  const mine = crew.filter((d) => d.principalId === userId);
  return {
    name: suggestName(crew.map((d) => d.name)),
    role: "",
    color: nextColor(mine.map((d) => d.color)),
    face: suggestFace(mine.map((d) => d.face)),
    mandate: { ...DI_MANDATE_PRESETS.builder },
    custom: false,
    requests: "answer",
  };
}

/** The whole identity, mandate and (when not the default) requests of a new agent. */
function newAgentChanges(draft: Draft, name: string, role: string | null): AgentChanges {
  const identity: DiIdentity = { name, face: draft.face };
  if (role) identity.role = role;
  if (draft.color) identity.color = draft.color;
  const changes: AgentChanges = { identity, mandate: { ...draft.mandate } };
  if (draft.requests !== "answer") changes.requests = draft.requests;
  return changes;
}

/** The identity fields that differ from the agent's. */
function identityPatch(
  agent: DelegatedIdentity,
  draft: Draft,
  name: string,
  role: string | null,
): DiIdentity {
  const before: DiIdentity = {
    name: agent.name,
    role: agent.role ?? null,
    color: agent.color ?? null,
    face: agent.face ?? DI_FACES[0],
  };
  const after: DiIdentity = { name, role, color: draft.color, face: draft.face };
  const patch: Record<string, unknown> = {};
  for (const k of Object.keys(after) as (keyof DiIdentity)[]) {
    if (after[k] !== before[k]) patch[k] = after[k];
  }
  return patch as DiIdentity;
}

/** What Save sends for this draft, or the words saying why it can't go. */
function changesFor(
  agent: DelegatedIdentity | null,
  draft: Draft,
): { changes: AgentChanges } | { error: string } {
  const name = draft.name.trim();
  if (name.length < DI_NAME_MIN || name.length > DI_NAME_MAX) {
    return { error: `${DI_NAME_MIN} to ${DI_NAME_MAX} characters` };
  }
  const role = draft.role.trim() || null;
  if (!agent) return { changes: newAgentChanges(draft, name, role) };
  const changes: AgentChanges = {
    identity: identityPatch(agent, draft, name, role),
    mandate: mandateChanges(agent.mandate, draft.mandate),
  };
  if (draft.requests !== agent.requestsFromOthers) changes.requests = draft.requests;
  return { changes };
}

/** Save's state: the draft goes, or its refusal lands under Name or in the footer. */
function useSave(
  agent: DelegatedIdentity | null,
  onSave: Props["onSave"],
  onOpenChange: Props["onOpenChange"],
) {
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  async function save(draft: Draft) {
    if (savingRef.current) return;
    const result = changesFor(agent, draft);
    if ("error" in result) {
      setNameError(result.error);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setNameError(null);
    setFormError(null);
    try {
      const refused = await onSave(result.changes);
      if (refused === null) onOpenChange(false);
      else if (isNameError(refused)) setNameError(refused);
      else setFormError(refused);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return { save, saving, nameError, formError, clearNameError: () => setNameError(null) };
}

function AgentForm({
  agent,
  onOpenChange,
  crew,
  userId,
  crewName,
  connections,
  desktop,
  busy,
  onSave,
  onPause,
  onResume,
  onRemove,
  more,
}: Omit<Props, "open">) {
  const [draft, setDraft] = useState<Draft>(() => initialDraft(agent, crew, userId));
  // A Custom mandate is shown as its levels, under More.
  const [moreOpen, setMoreOpen] = useState(() => draft.custom);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const { save, saving, nameError, formError, clearNameError } = useSave(
    agent,
    onSave,
    onOpenChange,
  );

  const set = (patch: Partial<Draft>) => setDraft((prev) => ({ ...prev, ...patch }));
  const preset: MandatePreset = draft.custom ? "custom" : presetOf(draft.mandate);
  const shownName = draft.name.trim() || "New agent";
  const locked = busy || saving;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <AgentPreview
        agent={agent}
        draft={draft}
        shownName={shownName}
        preset={preset}
        crewName={crewName}
        userId={userId}
        disabled={locked}
        onFace={(face) => set({ face })}
      />

      <div className="flex min-h-0 flex-col">
        <div className="pane-scroll flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-6 pr-12">
          <WhoItIs
            draft={draft}
            disabled={locked}
            nameError={nameError}
            onChange={(patch) => {
              if ("name" in patch) clearNameError();
              set(patch);
            }}
          />
          <WhatItMayDo
            draft={draft}
            preset={preset}
            shownName={shownName}
            disabled={locked}
            onChange={set}
            onCustom={() => {
              set({ custom: true });
              setMoreOpen(true);
            }}
          />
          {desktop ? null : (
            <section className="flex flex-col gap-2">
              <Eyebrow>How it runs</Eyebrow>
              <p className="text-sm text-muted-foreground">
                Runs on a computer with Moduo's desktop app.
              </p>
            </section>
          )}
          {agent && connections ? (
            <ConnectionsGroup agentName={agent.name} connections={connections} />
          ) : null}
          <MoreGroup
            open={moreOpen}
            onToggle={() => setMoreOpen((v) => !v)}
            draft={draft}
            disabled={locked}
            onLevel={(module, level) =>
              setDraft((prev) => ({
                ...prev,
                custom: true,
                mandate: { ...prev.mandate, [module]: level },
              }))
            }
          >
            {more}
          </MoreGroup>
        </div>

        <FormFooter
          agent={agent}
          locked={locked}
          saving={saving}
          formError={formError}
          onPause={onPause}
          onResume={onResume}
          onRemove={() => setConfirmingRemove(true)}
          onCancel={() => onOpenChange(false)}
          onSave={() => void save(draft)}
        />
      </div>

      {agent ? (
        <RemoveDialog
          name={agent.name}
          open={confirmingRemove}
          onOpenChange={setConfirmingRemove}
          onRemove={onRemove}
        />
      ) : null}
    </div>
  );
}

/** The left side: the agent as it will look, and the face strip. */
function AgentPreview({
  agent,
  draft,
  shownName,
  preset,
  crewName,
  userId,
  disabled,
  onFace,
}: {
  agent: DelegatedIdentity | null;
  draft: Draft;
  shownName: string;
  preset: MandatePreset;
  crewName: string | null;
  userId: string;
  disabled: boolean;
  onFace: (face: DiFace) => void;
}) {
  const sub = [draft.role.trim(), crewName].filter(Boolean).join(" · ");
  return (
    <div className="flex flex-col gap-6 border-border bg-muted/40 p-6 sm:border-r">
      <span className="text-xs text-muted-foreground">
        Crew › {agent ? agent.name : "New agent"}
      </span>
      <div className="flex flex-col items-start gap-3">
        <DiAvatar
          size="lg"
          name={shownName}
          personId={userId}
          agent={{ face: draft.face, color: draft.color }}
        />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate font-display text-lg text-foreground">{shownName}</span>
          {sub ? <span className="truncate text-sm text-muted-foreground">{sub}</span> : null}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="secondary">{PRESET_LABEL[preset]}</Badge>
          {agent ? <Badge variant="outline">{modelChip(agent)}</Badge> : null}
          {agent?.state === "paused" ? <Badge variant="secondary">Paused</Badge> : null}
        </div>
      </div>
      <FaceStrip
        face={draft.face}
        color={draft.color}
        personId={userId}
        disabled={disabled}
        onPick={onFace}
      />
    </div>
  );
}

/** Name, Role (optional) and Colour. */
function WhoItIs({
  draft,
  disabled,
  nameError,
  onChange,
}: {
  draft: Draft;
  disabled: boolean;
  nameError: string | null;
  onChange: (patch: Partial<Draft>) => void;
}) {
  const ids = useId();
  const nameId = `${ids}-name`;
  const nameErrorId = `${ids}-name-error`;
  const roleId = `${ids}-role`;
  return (
    <section className="flex flex-col gap-2">
      <Eyebrow>Who it is</Eyebrow>
      <PropertyRow label="Name" htmlFor={nameId} align="start">
        <div className="flex w-full flex-col gap-1">
          <Input
            id={nameId}
            value={draft.name}
            maxLength={DI_NAME_MAX + 8}
            disabled={disabled}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? nameErrorId : undefined}
            onChange={(e) => onChange({ name: e.target.value })}
          />
          {nameError ? (
            <p id={nameErrorId} role="alert" className="text-xs text-destructive">
              {nameError}
            </p>
          ) : null}
        </div>
      </PropertyRow>
      <PropertyRow
        label={
          <span className="flex flex-col">
            Role
            <span className="text-xs text-muted-foreground">Optional</span>
          </span>
        }
        htmlFor={roleId}
        align="start"
      >
        <Input
          id={roleId}
          value={draft.role}
          maxLength={DI_ROLE_MAX}
          placeholder="What it's for, e.g. Inbox triage"
          disabled={disabled}
          onChange={(e) => onChange({ role: e.target.value })}
        />
      </PropertyRow>
      <PropertyRow label="Colour">
        <ColourField
          value={draft.color}
          disabled={disabled}
          onChange={(color) => onChange({ color })}
        />
      </PropertyRow>
    </section>
  );
}

/** Preset and Requests from others. */
function WhatItMayDo({
  draft,
  preset,
  shownName,
  disabled,
  onChange,
  onCustom,
}: {
  draft: Draft;
  preset: MandatePreset;
  shownName: string;
  disabled: boolean;
  onChange: (patch: Partial<Draft>) => void;
  onCustom: () => void;
}) {
  return (
    <section className="flex flex-col gap-2">
      <Eyebrow>What it may do</Eyebrow>
      <PropertyRow label="Preset">
        <SegmentedControl
          size="sm"
          aria-label="Preset"
          value={preset}
          disabled={disabled}
          items={PRESETS.map((p) => ({ value: p.value, label: p.label }))}
          onValueChange={(value) => {
            if (value === "custom") return onCustom();
            const picked = DI_MANDATE_PRESETS[value as keyof typeof DI_MANDATE_PRESETS];
            if (picked) onChange({ mandate: { ...picked }, custom: false });
          }}
        />
      </PropertyRow>
      <div className="flex flex-col gap-1.5 pt-1">
        <span className="text-sm text-muted-foreground">Requests from others</span>
        <RequestsField
          value={draft.requests}
          name={shownName}
          disabled={disabled}
          onChange={(requests) => onChange({ requests })}
        />
      </div>
    </section>
  );
}

/** The keys and apps that act as the agent (AC8). */
function ConnectionsGroup({
  agentName,
  connections,
}: {
  agentName: string;
  connections: readonly WorkspaceApiKey[];
}) {
  return (
    <section className="flex flex-col gap-2">
      <Eyebrow>Connections</Eyebrow>
      {connections.length ? (
        <ul aria-label="Connections" className="flex flex-col">
          {connections.map((k) => (
            <li
              key={k.id}
              className="flex items-center justify-between gap-4 border-t border-border py-1.5"
            >
              <span className="truncate text-sm text-foreground">{k.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {k.oauthClientId ? "App" : "API key"}
                {k.lastUsedAt ? "" : " · Not used yet"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          None yet. A key or an app that acts as {agentName} shows here.
        </p>
      )}
    </section>
  );
}

/** More (M6): the per-module mandate, then the groups the section mounts. */
function MoreGroup({
  open,
  onToggle,
  draft,
  disabled,
  onLevel,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  draft: Draft;
  disabled: boolean;
  onLevel: (module: keyof DiMandate, level: DiMandate[keyof DiMandate]) => void;
  children?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex items-center gap-1.5 self-start rounded-md text-sm text-muted-foreground transition-colors duration-(--motion-fade) hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronDown
          aria-hidden
          className={cn(
            "size-icon-sm transition-transform duration-(--motion-fast)",
            open ? "" : "-rotate-90",
          )}
        />
        More: Hands-off, limits, playbook
      </button>
      {open ? (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-1">
            <Eyebrow>Per module</Eyebrow>
            <MandateFields mandate={draft.mandate} disabled={disabled} onChange={onLevel} />
          </div>
          {children}
        </div>
      ) : null}
    </section>
  );
}

/** Pause or Resume and Remove for an existing agent; Cancel and Save. */
function FormFooter({
  agent,
  locked,
  saving,
  formError,
  onPause,
  onResume,
  onRemove,
  onCancel,
  onSave,
}: {
  agent: DelegatedIdentity | null;
  locked: boolean;
  saving: boolean;
  formError: string | null;
  onPause: () => void;
  onResume: () => void;
  onRemove: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const paused = agent?.state === "paused";
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border p-4">
      {agent ? (
        <>
          <Button
            variant="outline"
            size="sm"
            disabled={locked}
            onClick={paused ? onResume : onPause}
          >
            {paused ? "Resume" : "Pause"}
          </Button>
          <Button variant="ghost" size="sm" disabled={locked} onClick={onRemove}>
            Remove
          </Button>
        </>
      ) : null}
      {formError ? (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      ) : null}
      <div className="ml-auto flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" disabled={locked} onClick={onSave}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}

/** "Remove Kestrel?": what removing ends, asked first. */
export function RemoveDialog({
  name,
  open,
  onOpenChange,
  onRemove,
}: {
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRemove: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its connections stop, its open proposals and questions are cancelled, and its history
            keeps the name.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onRemove}>
            Remove {name}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The six avatar hues as one radio group (DI_COLORS, M2). */
function ColourField({
  value,
  disabled,
  onChange,
}: {
  value: DiColor | null;
  disabled: boolean;
  onChange: (color: DiColor) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Colour" className="flex items-center gap-1.5">
      {DI_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={color === value}
          aria-label={COLOR_LABEL[color]}
          data-label={color}
          disabled={disabled}
          onClick={() => onChange(color)}
          className={cn(
            "tag-dot size-4 rounded-full transition-transform duration-(--motion-fast) hover:scale-110 disabled:opacity-50",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            color === value && "ring-2 ring-ring",
          )}
        />
      ))}
    </div>
  );
}

/** The drawn faces, five at a time around the current one, with arrows (M1). */
function FaceStrip({
  face,
  color,
  personId,
  disabled,
  onPick,
}: {
  face: DiFace;
  color: DiColor | null;
  personId: string;
  disabled: boolean;
  onPick: (face: DiFace) => void;
}) {
  const n = DI_FACES.length;
  const at = Math.max(0, DI_FACES.indexOf(face));
  const step = (by: number) => DI_FACES[(at + by + n) % n]!;
  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Previous face"
        disabled={disabled}
        onClick={() => onPick(step(-1))}
      >
        <ChevronLeft aria-hidden />
      </Button>
      {[-2, -1, 0, 1, 2].map((by) => {
        const f = step(by);
        return (
          <button
            key={f}
            type="button"
            aria-label={`Face ${f.slice(1)}`}
            aria-pressed={by === 0}
            disabled={disabled}
            onClick={() => onPick(f)}
            className={cn(
              "rounded-full transition-opacity duration-(--motion-fade) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              by === 0 ? "ring-2 ring-ring" : "opacity-60 hover:opacity-100",
            )}
          >
            <DiAvatar
              name={`Face ${f.slice(1)}`}
              personId={personId}
              agent={{ face: f, color }}
              size="sm"
            />
          </button>
        );
      })}
      <Button
        variant="ghost"
        size="icon"
        aria-label="Next face"
        disabled={disabled}
        onClick={() => onPick(step(1))}
      >
        <ChevronRight aria-hidden />
      </Button>
    </div>
  );
}
