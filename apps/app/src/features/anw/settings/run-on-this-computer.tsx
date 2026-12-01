// Settings → Delegated identity → Run on this computer (ANW-16, decisions
// 22–23, AC23–24). Desktop only. Turning it on checks Claude Code is here,
// creates this computer's runner key once ("D.I. runner · <device>", bound to
// the D.I.) and keeps it in the keychain. The project folder is picked in the
// native dialog and only the person's own instructions may read it.

import type { DiMandateLevel } from "@contracts/vocabularies";
import { useEffect, useRef, useState } from "react";

import { Button } from "../../../components/ui/button";
import { Eyebrow } from "../../../components/ui/eyebrow";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { Switch } from "../../../components/ui/switch";
import type { DelegatedIdentity, DiRunnerPort } from "../../../lib/runtime.types.anw";
import type { WorkspaceRuntime } from "../../../lib/runtime.types.workspace";
import { setClaudePath, setRunnerOn, useClaudePath, useRunnerOn } from "../runner/runner-setting";

/** The runner key's scopes: what the mandate lets the D.I. touch (the server caps it). */
export function runnerKeyScopes(mandate: DelegatedIdentity["mandate"]): Record<string, string> {
  const level = (l: DiMandateLevel) => (l === "watch" ? "view" : "edit");
  return Object.fromEntries(
    Object.entries(mandate).map(([module, l]) => [module, level(l as DiMandateLevel)]),
  );
}

function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return typeof error === "string" && error ? error : "Something went wrong.";
}

export function RunOnThisComputer({
  desktop,
  createApiKey,
  workspaceId,
  di,
}: {
  desktop: DiRunnerPort;
  createApiKey: WorkspaceRuntime["createApiKey"];
  workspaceId: string;
  di: DelegatedIdentity;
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

  useEffect(() => {
    let live = true;
    desktop.folder(di.id).then(
      (f) => {
        if (live) setFolder(f);
      },
      () => undefined,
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
        name: `D.I. runner · ${device}`.slice(0, 80),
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
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
