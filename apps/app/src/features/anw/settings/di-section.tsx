// Settings → Delegated identity (ANW-2, specs/anw-v1.md §Product behavior 1,
// AC3). My D.I.: create it with a mandate per module, change the mandate,
// pause, resume, revoke, and (ANW-15, AC22) what others may ask of it.
// Every other member's D.I. is listed read-only with
// whom it acts for. The server derives the name and holds every rule (only the
// principal changes theirs, one live D.I. per person); this section shows its
// words when it refuses. Rendered only while ANW is on (the nav hides it).

import type { DiRequestPolicy } from "@contracts/vocabularies";
import { useCallback, useEffect, useRef, useState } from "react";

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
import { Avatar, AvatarFallback } from "../../../components/ui/avatar";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Eyebrow } from "../../../components/ui/eyebrow";
import { SegmentedControl } from "../../../components/ui/segmented-control";
import { getRuntime } from "../../../lib/runtime";
import type {
  AnwRuntime,
  DelegatedIdentity,
  DiIdentity,
  DiMandate,
  DiRunnerPort,
} from "../../../lib/runtime.types.anw";
import type { WorkspaceRuntime } from "../../../lib/runtime.types.workspace";
import { useAuth } from "../../../providers/auth-provider";
import { useWorkspace } from "../../../providers/workspace-provider";
import { SettingsSectionShell } from "../../settings/sections/section-shell";
import type { WorkspaceMember } from "../../workspaces/types";
import { CloudFallback } from "./cloud-fallback";
import { HandsOffGroup } from "./hands-off";
import { RunOnThisComputer } from "./run-on-this-computer";

/** The mandate a new D.I. starts with: Pencil for Tasks and Calendar, Watch for the rest. */
export const DEFAULT_MANDATE: DiMandate = {
  tasks: "pencil",
  calendar: "pencil",
  notes: "watch",
  contacts: "watch",
  chat: "watch",
};

/** The modules in the order the section lists them. */
const MODULES: { key: keyof DiMandate; label: string }[] = [
  { key: "tasks", label: "Tasks" },
  { key: "calendar", label: "Calendar" },
  { key: "notes", label: "Notes" },
  { key: "contacts", label: "Contacts" },
  { key: "chat", label: "Chat" },
];

const LEVELS = [
  { value: "watch", label: "Watch" },
  { value: "pencil", label: "Pencil" },
  { value: "act", label: "Act" },
] as const;

const LEVEL_LABEL: Record<DiMandate[keyof DiMandate], string> = {
  watch: "Watch",
  pencil: "Pencil",
  act: "Act",
};

/** Requests from others (specs/anw-v1.md §Product behavior 10, AC22), in the order shown. */
const REQUESTS: { value: DiRequestPolicy; label: string }[] = [
  { value: "answer", label: "Answer only" },
  { value: "propose", label: "May propose" },
  { value: "act", label: "May act" },
  { value: "off", label: "Off" },
];

/** What each choice lets others do, under the control. */
function requestsHint(value: DiRequestPolicy, name: string): string {
  switch (value) {
    case "answer":
      return "Others can ask it things; it reads and replies, nothing more.";
    case "propose":
      return "Others can also have it propose changes, for you to approve.";
    case "act":
      return `Other people and their D.I.s can make ${name} change your things.`;
    case "off":
      return "It tells others it only takes requests from you.";
  }
}

/** "Tasks: Pencil · Calendar: Pencil · …" for a read-only row. */
export function mandateSummary(mandate: DiMandate): string {
  return MODULES.map((m) => `${m.label}: ${LEVEL_LABEL[mandate[m.key]]}`).join(" · ");
}

function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong.";
}

export function DiSection() {
  const { userId } = useAuth();
  const { selectedWorkspaceId, members } = useWorkspace();
  return (
    <DiSectionView
      runtime={getRuntime()}
      workspaceId={selectedWorkspaceId ?? null}
      userId={userId ?? null}
      members={members}
    />
  );
}

type ViewProps = {
  /** The D.I. record's calls only: item reads (ANW-6 leases, ANW-9 proposals), questions and the Board aren't this section's. */
  runtime: {
    anw: Omit<
      AnwRuntime,
      | "itemProposals"
      | "calendarProposals"
      | "getProposal"
      | "itemLease"
      | "watchLease"
      | "getQuestion"
      | "board"
    >;
    /** Desktop only: Claude Code on this computer (ANW-16). */
    diRunner?: DiRunnerPort;
    workspace?: Pick<WorkspaceRuntime, "createApiKey">;
  } | null;
  workspaceId: string | null;
  userId: string | null;
  members: readonly Pick<WorkspaceMember, "userId" | "displayName">[];
};

/** The model and effort controls' save, when this runtime has one (CREW-6). */
function identitySetter(anw: Pick<AnwRuntime, "setDiIdentity">) {
  const set = anw.setDiIdentity;
  return set ? (diId: string, patch: DiIdentity) => set.call(anw, diId, patch) : undefined;
}

export function DiSectionView({ runtime, workspaceId, userId, members }: ViewProps) {
  const anw = runtime?.anw ?? null;
  // The list, tagged with the workspace it was read for.
  const [loaded, setLoaded] = useState<{
    workspaceId: string;
    dis: DelegatedIdentity[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  // Bumped after a refused op, so the list is read again (another tab may
  // have created or revoked it).
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    if (!anw || !workspaceId) return;
    let active = true;
    anw.listDis(workspaceId).then(
      (dis) => {
        if (active) setLoaded({ workspaceId, dis });
      },
      (e: unknown) => {
        if (active) setError(errorText(e));
      },
    );
    return () => {
      active = false;
    };
  }, [anw, workspaceId, reloads]);

  /** Runs one op; puts its answer in the list (a revoked one leaves it). */
  const run = useCallback(
    async (call: () => Promise<DelegatedIdentity>) => {
      if (busyRef.current || !workspaceId) return;
      busyRef.current = true;
      setBusy(true);
      setError(null);
      try {
        const next = await call();
        setLoaded((prev) => {
          const rest = (prev?.workspaceId === workspaceId ? prev.dis : []).filter(
            (d) => d.id !== next.id,
          );
          return {
            workspaceId,
            dis: next.state === "revoked" ? rest : [next, ...rest],
          };
        });
      } catch (e) {
        setError(errorText(e));
        setReloads((n) => n + 1);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [workspaceId],
  );

  if (!anw || !workspaceId) return null;
  const dis = loaded?.workspaceId === workspaceId ? loaded.dis : null;
  const mine = dis?.find((d) => d.principalId === userId) ?? null;
  const others = dis?.filter((d) => d.principalId !== userId) ?? [];
  const nameOf = (id: string) =>
    members.find((m) => m.userId === id)?.displayName?.trim() || "A member";

  return (
    <SettingsSectionShell
      title="Delegated identity"
      description="A D.I. works for one person under its own name, never beyond what that person can do."
    >
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {dis === null ? null : mine ? (
        <MyDi
          di={mine}
          busy={busy}
          onMandate={(patch) => run(() => anw.setDiMandate(mine.id, patch))}
          onPause={() => run(() => anw.pauseDi(mine.id))}
          onResume={() => run(() => anw.resumeDi(mine.id))}
          onRevoke={() => run(() => anw.revokeDi(mine.id))}
          onRequests={(value) => run(() => anw.setDiRequests(mine.id, value))}
        />
      ) : (
        <CreateDi
          busy={busy}
          onCreate={(mandate) => run(() => anw.createDi(workspaceId, mandate))}
        />
      )}

      {mine && runtime?.diRunner && runtime.workspace ? (
        <RunOnThisComputer
          desktop={runtime.diRunner}
          createApiKey={(input) => runtime.workspace!.createApiKey(input)}
          workspaceId={workspaceId}
          di={mine}
          setIdentity={identitySetter(anw)}
        />
      ) : null}

      {mine && anw.cloud ? (
        <CloudFallback cloud={anw.cloud} diId={mine.id} diName={mine.name} />
      ) : null}

      <HandsOffGroup
        handsOff={anw.handsOff}
        mine={mine}
        listed={dis !== null}
        workspaceId={workspaceId}
      />

      {others.length > 0 ? (
        <section className="flex flex-col gap-2">
          <Eyebrow>Others in this workspace</Eyebrow>
          <ul aria-label="Other members' D.I.s" className="flex flex-col">
            {others.map((d) => (
              <li key={d.id} className="flex flex-col gap-0.5 border-t border-border py-2">
                <span className="flex items-center gap-2">
                  <span className="text-sm text-foreground">{d.name}</span>
                  {d.state === "paused" ? <Badge variant="secondary">Paused</Badge> : null}
                </span>
                <span className="text-xs text-muted-foreground">
                  Acts for {nameOf(d.principalId)}
                </span>
                <span className="text-xs text-muted-foreground">{mandateSummary(d.mandate)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </SettingsSectionShell>
  );
}

/** One segmented Watch / Pencil / Act control per module. */
function MandateFields({
  mandate,
  disabled,
  onChange,
}: {
  mandate: DiMandate;
  disabled: boolean;
  onChange: (module: keyof DiMandate, level: DiMandate[keyof DiMandate]) => void;
}) {
  return (
    <div className="flex flex-col">
      {MODULES.map((m) => (
        <div
          key={m.key}
          className="flex items-center justify-between gap-4 border-t border-border py-1.5"
        >
          <span className="text-sm text-foreground">{m.label}</span>
          <SegmentedControl
            size="sm"
            aria-label={`${m.label} mandate`}
            value={mandate[m.key]}
            disabled={disabled}
            items={LEVELS.map((l) => ({ value: l.value, label: l.label }))}
            onValueChange={(value) => {
              const level = LEVELS.find((l) => l.value === value)?.value;
              if (level && level !== mandate[m.key]) onChange(m.key, level);
            }}
          />
        </div>
      ))}
      <p className="pt-2 text-xs text-muted-foreground">
        Watch reads. Pencil proposes changes for you to approve. Act changes things itself.
      </p>
    </div>
  );
}

function CreateDi({ busy, onCreate }: { busy: boolean; onCreate: (mandate: DiMandate) => void }) {
  const [draft, setDraft] = useState<DiMandate>(DEFAULT_MANDATE);
  return (
    <section className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Your D.I. acts for you in this workspace under its own name
      </p>
      <MandateFields
        mandate={draft}
        disabled={busy}
        onChange={(module, level) => setDraft((prev) => ({ ...prev, [module]: level }))}
      />
      <div>
        <Button disabled={busy} onClick={() => onCreate(draft)}>
          Create my D.I.
        </Button>
      </div>
    </section>
  );
}

function MyDi({
  di,
  busy,
  onMandate,
  onPause,
  onResume,
  onRevoke,
  onRequests,
}: {
  di: DelegatedIdentity;
  busy: boolean;
  onMandate: (patch: Partial<DiMandate>) => void;
  onPause: () => void;
  onResume: () => void;
  onRevoke: () => void;
  onRequests: (value: DiRequestPolicy) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const paused = di.state === "paused";
  return (
    <section aria-label="My D.I." className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Avatar aria-hidden>
          <AvatarFallback>D.I.</AvatarFallback>
        </Avatar>
        <h3 className="text-base text-foreground">{di.name}</h3>
        {paused ? <Badge variant="secondary">Paused</Badge> : null}
      </div>

      <div className="flex flex-col gap-1">
        <Eyebrow>Mandate</Eyebrow>
        <MandateFields
          mandate={di.mandate}
          disabled={busy}
          onChange={(module, level) => onMandate({ [module]: level })}
        />
      </div>

      <RequestsField di={di} disabled={busy} onChange={onRequests} />

      <div className="flex items-center gap-2">
        {paused ? (
          <Button variant="outline" disabled={busy} onClick={onResume}>
            Resume
          </Button>
        ) : (
          <Button variant="outline" disabled={busy} onClick={onPause}>
            Pause
          </Button>
        )}
        <Button variant="ghost" disabled={busy} onClick={() => setConfirming(true)}>
          Revoke
        </Button>
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke {di.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              It stops acting for you at once. Its history keeps its name. You can create a new one
              later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onRevoke}>
              Revoke {di.name}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

/** Requests from others: one segmented control; May act is opt-in behind a warning. */
function RequestsField({
  di,
  disabled,
  onChange,
}: {
  di: DelegatedIdentity;
  disabled: boolean;
  onChange: (value: DiRequestPolicy) => void;
}) {
  const [confirmingAct, setConfirmingAct] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <Eyebrow>Requests from others</Eyebrow>
      <div className="flex items-center justify-between gap-4 border-t border-border py-1.5">
        <span className="text-sm text-foreground">What others may ask of it</span>
        <SegmentedControl
          size="sm"
          aria-label="Requests from others"
          value={di.requestsFromOthers}
          disabled={disabled}
          items={REQUESTS.map((r) => ({ value: r.value, label: r.label }))}
          onValueChange={(value) => {
            const next = REQUESTS.find((r) => r.value === value)?.value;
            if (!next || next === di.requestsFromOthers) return;
            if (next === "act") setConfirmingAct(true);
            else onChange(next);
          }}
        />
      </div>
      <p className="pt-1 text-xs text-muted-foreground">
        {requestsHint(di.requestsFromOthers, di.name)} Your own messages are always instructions.
      </p>

      <AlertDialog open={confirmingAct} onOpenChange={setConfirmingAct}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Let others' requests change things?</AlertDialogTitle>
            <AlertDialogDescription>
              Other people and their D.I.s can make {di.name} change your things, within its
              mandate. The history says who asked.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => onChange("act")}>Allow May act</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
