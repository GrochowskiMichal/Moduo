// Settings → Delegated identity → Hands-off and limits (ANW-19, specs/anw-v1.md
// decision 27, AC27–AC30). The person turns hands-off on (the server creates
// the playbook note) and edits every limit, each checked against its range here
// and again by the server's CHECK. Owners and admins also set the workspace's
// lease length and can pause every D.I. at once; the others only see the pause.

import { useEffect, useRef, useState } from "react";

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
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Eyebrow } from "../../../components/ui/eyebrow";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { Switch } from "../../../components/ui/switch";
import type {
  AnwHandsOffRuntime,
  AnwWorkspaceState,
  DelegatedIdentity,
  DiHandsOff,
  DiLimits,
} from "../../../lib/runtime.types.anw";

type NumberLimit = Exclude<keyof DiLimits, "summaryAt">;

/** Every number limit with its range (the server's CHECK holds the same). */
export const LIMIT_FIELDS: {
  key: NumberLimit;
  label: string;
  unit: string;
  min: number;
  max: number;
}[] = [
  { key: "scheduleMinutes", label: "Wake every", unit: "minutes", min: 5, max: 240 },
  { key: "maxWakesPerHour", label: "Wakes per hour", unit: "at most", min: 1, max: 30 },
  { key: "maxSessionsPerDay", label: "Sessions per day", unit: "at most", min: 1, max: 300 },
  { key: "maxThreadTurns", label: "Turns per thread", unit: "then asks", min: 2, max: 100 },
  { key: "runTimeoutMinutes", label: "Session timeout", unit: "minutes", min: 5, max: 120 },
  { key: "cloudRunsPerDay", label: "Cloud runs per day", unit: "at most", min: 0, max: 50 },
  { key: "cloudMinGapMinutes", label: "Between cloud runs", unit: "minutes", min: 5, max: 120 },
];

export const LEASE_RANGE = { min: 5, max: 120 } as const;

/** The number in a field, or the words saying why it isn't one in range. */
export function checkLimit(raw: string, min: number, max: number): number | string {
  const text = raw.trim();
  const n = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  return Number.isInteger(n) && n >= min && n <= max
    ? n
    : `Use a whole number from ${min} to ${max}.`;
}

/** "HH:MM", 24-hour; null when it isn't one. */
export function checkTime(raw: string): string | null {
  const text = raw.trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : null;
}

function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong.";
}

/**
 * One field: a draft while typing, checked and saved on blur or Enter. A value
 * out of range shows why and isn't sent.
 */
function LimitField({
  id,
  label,
  unit,
  value,
  type,
  disabled,
  check,
  onSave,
}: {
  id: string;
  label: string;
  unit?: string;
  value: string;
  type: "number" | "time";
  disabled: boolean;
  check: (raw: string) => string | number | { error: string };
  onSave: (value: string | number) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  // A newly saved value from the server replaces the draft (during render).
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }

  function commit() {
    const got = check(draft);
    if (typeof got === "object") {
      setError(got.error);
      return;
    }
    setError(null);
    if (String(got) !== value) onSave(got);
  }

  return (
    <div className="flex flex-col gap-0.5 border-t border-border py-1.5">
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor={id} className="text-sm text-foreground">
          {label}
        </Label>
        <span className="flex items-center gap-2">
          <Input
            id={id}
            type={type}
            inputMode={type === "number" ? "numeric" : undefined}
            className="w-24"
            value={draft}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
            }}
          />
          {unit ? <span className="w-16 text-xs text-muted-foreground">{unit}</span> : null}
        </span>
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Runs one call at a time, showing a refusal's words. */
function useOneAtATime() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  async function run<T>(call: () => Promise<T>, done: (value: T) => void) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      done(await call());
    } catch (e) {
      setError(errorText(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}

/** My D.I.'s Hands-off toggle and limits. */
export function HandsOffLimits({
  handsOff,
  diId,
  diName,
}: {
  handsOff: AnwHandsOffRuntime;
  diId: string;
  diName: string;
}) {
  const [state, setState] = useState<{ diId: string; value: DiHandsOff } | null>(null);
  const { busy, error, run } = useOneAtATime();
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    handsOff.get(diId).then(
      (value) => {
        if (active) setState({ diId, value });
      },
      (e: unknown) => {
        if (active) setLoadError(errorText(e));
      },
    );
    return () => {
      active = false;
    };
  }, [handsOff, diId]);

  const value = state?.diId === diId ? state.value : null;
  const settle = (next: DiHandsOff) => setState({ diId, value: next });

  return (
    <section aria-label="Hands-off and limits" className="flex flex-col gap-1">
      <Eyebrow>Hands-off and limits</Eyebrow>
      {loadError ? (
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
      ) : null}
      {value ? (
        <>
          <div className="flex items-center justify-between gap-4 border-t border-border py-1.5">
            <Label htmlFor="anw-hands-off" className="text-sm text-foreground">
              Hands-off
            </Label>
            <Switch
              id="anw-hands-off"
              checked={value.handsOff}
              disabled={busy}
              onCheckedChange={(on) => void run(() => handsOff.setHandsOff(diId, on), settle)}
            />
          </div>
          <p className="pb-1 text-xs text-muted-foreground">
            {value.handsOff
              ? `${diName} wakes itself when something changed, follows its playbook note and posts a daily summary. Write "stop" in a thread to end it there.`
              : `${diName} works only when someone asks it. On, it wakes itself on a schedule and follows a playbook note you write.`}
          </p>
          {LIMIT_FIELDS.map((f) => (
            <LimitField
              key={f.key}
              id={`anw-limit-${f.key}`}
              label={f.label}
              unit={f.unit}
              type="number"
              value={String(value.limits[f.key])}
              disabled={busy}
              check={(raw) => {
                const got = checkLimit(raw, f.min, f.max);
                return typeof got === "number" ? got : { error: got };
              }}
              onSave={(n) =>
                void run(() => handsOff.setLimits(diId, { [f.key]: n as number }), settle)
              }
            />
          ))}
          <LimitField
            id="anw-limit-summaryAt"
            label="Daily summary at"
            type="time"
            value={value.limits.summaryAt}
            disabled={busy}
            check={(raw) => checkTime(raw) ?? { error: "Use a time like 08:00." }}
            onSave={(t) =>
              void run(() => handsOff.setLimits(diId, { summaryAt: String(t) }), settle)
            }
          />
        </>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}

/** The section's ANW-19 part: my D.I.'s limits, then the workspace's (once the list is read). */
export function HandsOffGroup({
  handsOff,
  mine,
  listed,
  workspaceId,
}: {
  handsOff: AnwHandsOffRuntime | undefined;
  mine: Pick<DelegatedIdentity, "id" | "name"> | null;
  listed: boolean;
  workspaceId: string;
}) {
  if (!handsOff || !listed) return null;
  return (
    <>
      {mine ? <HandsOffLimits handsOff={handsOff} diId={mine.id} diName={mine.name} /> : null}
      <WorkspaceLimits handsOff={handsOff} workspaceId={workspaceId} />
    </>
  );
}

/** The workspace's lease length and "Pause all D.I.s": owners and admins change them. */
export function WorkspaceLimits({
  handsOff,
  workspaceId,
}: {
  handsOff: AnwHandsOffRuntime;
  workspaceId: string;
}) {
  const [state, setState] = useState<{ workspaceId: string; value: AnwWorkspaceState } | null>(
    null,
  );
  const [confirming, setConfirming] = useState(false);
  const { busy, error, run } = useOneAtATime();

  useEffect(() => {
    let active = true;
    handsOff.workspaceState(workspaceId).then(
      (value) => {
        if (active) setState({ workspaceId, value });
      },
      () => {
        // Nothing to show: the section reads the same as before ANW-19.
      },
    );
    return () => {
      active = false;
    };
  }, [handsOff, workspaceId]);

  const value = state?.workspaceId === workspaceId ? state.value : null;
  if (!value) return null;
  const settle = (next: AnwWorkspaceState) => setState({ workspaceId, value: next });
  const paused = value.pausedAllAt !== null;

  if (!value.canAdmin) {
    return paused ? (
      <p className="text-sm text-muted-foreground">
        An owner or admin paused every D.I. in this workspace.
      </p>
    ) : null;
  }

  return (
    <section aria-label="Workspace D.I. limits" className="flex flex-col gap-1">
      <Eyebrow>This workspace</Eyebrow>
      <LimitField
        id="anw-lease-minutes"
        label="Lease length"
        unit="minutes"
        type="number"
        value={String(value.leaseMinutes)}
        disabled={busy}
        check={(raw) => {
          const got = checkLimit(raw, LEASE_RANGE.min, LEASE_RANGE.max);
          return typeof got === "number" ? got : { error: got };
        }}
        onSave={(n) => void run(() => handsOff.setLeaseMinutes(workspaceId, n as number), settle)}
      />
      <div className="flex items-center justify-between gap-4 border-t border-border py-1.5">
        <span className="flex items-center gap-2 text-sm text-foreground">
          Every D.I.
          {paused ? <Badge variant="secondary">All paused</Badge> : null}
        </span>
        {paused ? (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void run(() => handsOff.pauseAll(workspaceId, false), settle)}
          >
            Resume all D.I.s
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirming(true)}>
            Pause all D.I.s
          </Button>
        )}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Pause every D.I. in this workspace?</AlertDialogTitle>
            <AlertDialogDescription>
              Running sessions stop now and no D.I. wakes until an owner or admin resumes them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void run(() => handsOff.pauseAll(workspaceId, true), settle)}
            >
              Pause all D.I.s
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
