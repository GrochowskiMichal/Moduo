// Settings → Delegated identity → Run on this computer (ANW-16, decisions
// 22–23, AC23–24). Desktop only. Turning it on checks Claude Code is here,
// creates this computer's runner key once ("Agent runner · <device> · <name>",
// bound to the agent) and keeps it in the keychain. The project folder is picked
// in the native dialog and only the person's own instructions may read it. The
// seat (CREW-6) is kept on this computer; model and effort on the agent.

import {
  DI_EFFORTS,
  DI_MODELS,
  type DiEffort,
  type DiMandateLevel,
  type DiModel,
} from "@contracts/vocabularies";
import { useEffect, useRef, useState } from "react";

import { Button } from "../../../components/ui/button";
import { Eyebrow } from "../../../components/ui/eyebrow";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { SegmentedControl } from "../../../components/ui/segmented-control";
import { Switch } from "../../../components/ui/switch";
import type {
  ClaudeSeat,
  DelegatedIdentity,
  DiIdentity,
  DiRunnerPort,
} from "../../../lib/runtime.types.anw";
import type { WorkspaceRuntime } from "../../../lib/runtime.types.workspace";
import { setClaudePath, setRunnerOn, useClaudePath, useRunnerOn } from "../runner/runner-setting";

/** The runner key's scopes: what the mandate lets the D.I. touch (the server caps it). */
export function runnerKeyScopes(mandate: DelegatedIdentity["mandate"]): Record<string, string> {
  const level = (l: DiMandateLevel) => (l === "watch" ? "view" : "edit");
  return Object.fromEntries(
    Object.entries(mandate).map(([module, l]) => [module, level(l as DiMandateLevel)]),
  );
}

/** Default, the profiles found, and the picked seat when its folder is gone. */
function seatItems(seats: ClaudeSeat[], seat: string) {
  const items = [
    { value: "default", label: "Default" },
    ...seats.map((s) => ({ value: s.id, label: s.path })),
  ];
  if (!items.some((i) => i.value === seat)) {
    items.push({ value: seat, label: `~/.claude-${seat} (missing)` });
  }
  return items;
}

const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return typeof error === "string" && error ? error : "Something went wrong.";
}

export function RunOnThisComputer({
  desktop,
  createApiKey,
  workspaceId,
  di,
  setIdentity,
}: {
  desktop: DiRunnerPort;
  createApiKey: WorkspaceRuntime["createApiKey"];
  workspaceId: string;
  di: DelegatedIdentity;
  setIdentity?: (diId: string, patch: DiIdentity) => Promise<unknown>;
}) {
  const on = useRunnerOn(di.id);
  const path = useClaudePath();
  const [version, setVersion] = useState<string | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [pathDraft, setPathDraft] = useState(path ?? "");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [seats, setSeats] = useState<ClaudeSeat[]>([]);
  const [seat, setSeat] = useState("default");
  const [picked, setPicked] = useState<{ model?: DiModel; effort?: DiEffort }>({});

  useEffect(() => {
    let live = true;
    desktop.folder(di.id).then(
      (f) => {
        if (live) setFolder(f);
      },
      () => undefined,
    );
    Promise.all([desktop.seats(), desktop.seat(di.id)]).then(
      ([found, current]) => {
        if (!live) return;
        setSeats(found);
        setSeat(current);
      },
      (e: unknown) => {
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [desktop, di.id]);

  async function run(call: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await call();
    } catch (e) {
      setError(errorText(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function turnOn() {
    let v: string;
    try {
      v = await desktop.check(path);
    } catch (e) {
      setMissing(true);
      throw e;
    }
    setMissing(false);
    setVersion(v);
    if (!(await desktop.hasKey(di.id))) {
      const device = await desktop.device();
      const key = await createApiKey({
        workspaceId,
        name: `Agent runner · ${device} · ${di.name}`.slice(0, 80),
        scopes: runnerKeyScopes(di.mandate),
        expiresInDays: null,
        diId: di.id,
      });
      await desktop.setKey(di.id, key.secret);
    }
    setRunnerOn(di.id, true);
  }

  return (
    <section aria-label="Run on this computer" className="flex flex-col gap-2">
      <Eyebrow>Run on this computer</Eyebrow>
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="anw-runner-on" className="text-sm text-foreground">
          Wake {di.name} with Claude Code on this computer
        </Label>
        <Switch
          id="anw-runner-on"
          checked={on}
          disabled={busy || di.state !== "active"}
          onCheckedChange={(next) => run(next ? turnOn : async () => setRunnerOn(di.id, false))}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Uses your own Claude Code sign-in, which Moduo never reads. A session can use only Moduo
        within {di.name}'s mandate and stops at its time limit (20 minutes unless set otherwise).
        {version ? ` Claude Code ${version}.` : ""}
      </p>
      {missing ? (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setClaudePath(pathDraft);
            void run(turnOn);
          }}
        >
          <div className="flex flex-1 flex-col gap-1">
            <Label htmlFor="anw-runner-path">Path to Claude Code</Label>
            <Input
              id="anw-runner-path"
              value={pathDraft}
              placeholder="/opt/homebrew/bin/claude"
              onChange={(e) => setPathDraft(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline" disabled={busy}>
            Check again
          </Button>
        </form>
      ) : null}
      <div className="flex items-center justify-between gap-4 border-t border-border py-1.5">
        <span className="flex flex-col gap-0.5">
          <span className="text-sm text-foreground">Project folder</span>
          <span className="text-xs text-muted-foreground">
            {folder
              ? `${di.name} may read ${folder} when you ask it, never for others' requests.`
              : "None: sessions read nothing on this computer."}
          </span>
        </span>
        <span className="flex items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const picked = await desktop.pickFolder(di.id);
                if (picked) setFolder(picked);
              })
            }
          >
            {folder ? "Change" : "Choose folder"}
          </Button>
          {folder ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await desktop.clearFolder(di.id);
                  setFolder(null);
                })
              }
            >
              Clear
            </Button>
          ) : null}
        </span>
      </div>
      <div className="flex flex-col gap-2 border-t border-border py-1.5">
        <span className="text-sm text-foreground">How it runs on this Mac</span>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Seat</span>
          <SegmentedControl
            aria-label="Seat"
            size="sm"
            disabled={busy}
            value={seat}
            items={seatItems(seats, seat)}
            onValueChange={(next) =>
              run(async () => {
                await desktop.setSeat(di.id, next);
                setSeat(next);
              })
            }
          />
        </div>
        {setIdentity ? (
          <span className="flex flex-wrap items-center gap-2">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Model</span>
              <SegmentedControl
                aria-label="Model"
                size="sm"
                disabled={busy}
                value={picked.model ?? di.model ?? "auto"}
                items={DI_MODELS.map((m) => ({ value: m, label: title(m) }))}
                onValueChange={(next) =>
                  run(async () => {
                    const model = next as DiModel;
                    await setIdentity(di.id, { model });
                    setPicked((p) => ({ ...p, model }));
                  })
                }
              />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Effort</span>
              <SegmentedControl
                aria-label="Effort"
                size="sm"
                disabled={busy}
                value={picked.effort ?? di.effort ?? "auto"}
                items={DI_EFFORTS.map((e) => ({ value: e, label: title(e) }))}
                onValueChange={(next) =>
                  run(async () => {
                    const effort = next as DiEffort;
                    await setIdentity(di.id, { effort });
                    setPicked((p) => ({ ...p, effort }));
                  })
                }
              />
            </div>
          </span>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
