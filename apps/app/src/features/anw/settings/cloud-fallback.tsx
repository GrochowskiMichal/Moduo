// Settings → Delegated identity → Cloud fallback (ANW-18, specs/anw-v1.md
// §Product behavior 13, decision 26, AC26). The person pastes a Claude Code
// routine's trigger URL and token; the anw-wake function encrypts the token,
// and nothing shows it again. The prompt to give the routine is here to copy.

import { useEffect, useRef, useState } from "react";

import { Button } from "../../../components/ui/button";
import { Eyebrow } from "../../../components/ui/eyebrow";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import type { AnwCloudRuntime, CloudTriggerStatus } from "../../../lib/runtime.types.anw";

/** What the routine is told to do with each call. */
export function routinePrompt(diName: string): string {
  return [
    `You are ${diName}, a delegated identity in Moduo.`,
    "Each run's input lists the wakes waiting for you, with their threads and messages.",
    `Use the Moduo connector bound to ${diName}: call anw_wakes_pending, answer each wake in its thread,`,
    "stay within the mandate, and finish when nothing is left. Never act outside Moduo.",
  ].join("\n");
}

function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong.";
}

export function CloudFallback({
  cloud,
  diId,
  diName,
}: {
  cloud: AnwCloudRuntime;
  diId: string;
  diName: string;
}) {
  const [status, setStatus] = useState<CloudTriggerStatus | null>(null);
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let active = true;
    cloud.status(diId).then(
      (s) => {
        if (active) setStatus(s);
      },
      (e: unknown) => {
        if (active) setError(errorText(e));
      },
    );
    return () => {
      active = false;
    };
  }, [cloud, diId, reloads]);

  async function run(call: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await call();
      setUrl("");
      setToken("");
      setReloads((n) => n + 1);
    } catch (e) {
      setError(errorText(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const prompt = routinePrompt(diName);
  return (
    <section aria-label="Cloud fallback" className="flex flex-col gap-2">
      <Eyebrow>Cloud fallback</Eyebrow>
      <p className="text-xs text-muted-foreground">
        When your computer is off, a Claude Code routine answers for {diName}: at most once every 15
        minutes, up to {status?.dailyBudget ?? 10} times a day.
      </p>
      {status?.saved ? (
        <div className="flex items-center justify-between gap-4 border-t border-border py-1.5">
          <span className="text-sm text-foreground">
            Routine on {status.host} · {status.usedToday} of {status.dailyBudget} used today
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => run(() => cloud.remove(diId))}
          >
            Remove
          </Button>
        </div>
      ) : null}
      <div className="flex flex-col gap-1">
        <Label htmlFor="anw-cloud-prompt">Prompt to give the routine</Label>
        <pre
          id="anw-cloud-prompt"
          className="whitespace-pre-wrap rounded-md border border-border bg-muted p-2 text-xs text-foreground"
        >
          {prompt}
        </pre>
        <p className="text-xs text-muted-foreground">
          Attach the Moduo connector bound to {diName} to the routine.
        </p>
        <div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void navigator.clipboard?.writeText(prompt).then(() => setCopied(true));
            }}
          >
            {copied ? "Copied" : "Copy prompt"}
          </Button>
        </div>
      </div>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => cloud.save(diId, url.trim(), token.trim()));
        }}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="anw-cloud-url">Trigger URL</Label>
          <Input
            id="anw-cloud-url"
            value={url}
            placeholder="https://api.anthropic.com/…"
            onChange={(e) => setUrl(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="anw-cloud-token">Token</Label>
          <Input
            id="anw-cloud-token"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <div>
          <Button type="submit" disabled={busy || !url.trim() || !token.trim()}>
            {status?.saved ? "Replace routine" : "Save routine"}
          </Button>
        </div>
      </form>
    </section>
  );
}
