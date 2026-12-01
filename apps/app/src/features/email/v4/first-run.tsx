// Mail v4's first run (specs/mail-v4.md §15, §1, §11, AC65; #first-run, 2a:first-error,
// 2a:first-offline): no account on this computer yet. The centre card says "Bring your
// email into Moduo" and that mail stays on your computer, then Gmail, Microsoft, iCloud
// and Other (IMAP) as real buttons, and offers the Screener once. Gmail starts Google's
// own sign-in at once (the connect dialog's `oauthConnect`); the others need an address
// or a password, so they open today's connect dialog on that provider. A sign-in that
// fails quotes the provider with Try again on its button; offline, nothing can connect:
// "Connect when you're online." The right panel shows Today; the bar's New opens Connect.

import { AlertCircle, Mail, WifiOff } from "lucide-react";
import { useContext, useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { getRuntime } from "@/lib/runtime";
import { cn } from "@/lib/utils";

import { useAuth } from "../../../providers/auth-provider";
import { WorkspaceContext } from "../../workspaces/workspace-context";
import {
  mailEngineMode,
  mailFixtureScenario,
  sanitizeMailBehavior,
  writeMailBehavior,
} from "../engine/behavior";
import { DEFAULT_HISTORY_DEPTH } from "../history-depth";
import type { MailStore } from "../store/mail-store";
import { useMailStore } from "../store/use-mail-store";
import { connectErrorCopy } from "../ui/connect-error";
import { errText, oauthConnect } from "../ui/email-connect-dialog";
import type { MailConnectProvider } from "../ui/mail-states";
import { saveMailDisplay } from "./display";
import { offlineNow } from "./offline";

export type FirstRunFailure = { provider: MailConnectProvider; reason: string };

const PROVIDERS: { id: MailConnectProvider; label: string; who: string }[] = [
  { id: "gmail", label: "Gmail", who: "Google" },
  { id: "outlook", label: "Microsoft", who: "Microsoft" },
  { id: "icloud", label: "iCloud", who: "Apple" },
  { id: "custom", label: "Other (IMAP)", who: "The server" },
];

/** "Google didn't let Moduo sign in: “Access blocked by your organisation's admin.”";
 *  a cancelled or unfinished sign-in, or a bare code, says only what happened (S6). */
export function failureLine(f: FirstRunFailure): string {
  const who = PROVIDERS.find((p) => p.id === f.provider)?.who ?? "The provider";
  const reason = f.reason.trim();
  const copy = connectErrorCopy(reason);
  if (copy.alone) return copy.message;
  // A code Moduo knows reads in its words; anything else is the provider's, quoted.
  if (copy.message !== reason) return `${who} didn't let Moduo sign in. ${copy.message}`;
  return reason
    ? `${who} didn't let Moduo sign in: “${reason}”`
    : `${who} didn't let Moduo sign in.`;
}

function useOffline(): boolean {
  const [offline, setOffline] = useState(offlineNow);
  useEffect(() => {
    const read = () => setOffline(offlineNow());
    window.addEventListener("online", read);
    window.addEventListener("offline", read);
    return () => {
      window.removeEventListener("online", read);
      window.removeEventListener("offline", read);
    };
  }, []);
  return offline;
}

function Banner({ warn, children }: { warn?: boolean; children: React.ReactNode }) {
  const Icon = warn ? AlertCircle : WifiOff;
  return (
    <div
      role={warn ? "alert" : "status"}
      className={cn(
        "flex max-w-120 items-center gap-2.5 rounded-md border px-3 py-2 text-left text-sm text-foreground",
        warn ? "border-warning bg-card" : "border-border bg-muted",
      )}
    >
      <Icon aria-hidden className={cn("size-icon-sm shrink-0", warn && "text-warning")} />
      <span className="min-w-0 flex-1">{children}</span>
    </div>
  );
}

export function V4FirstRun({
  failed,
  offline,
  busy,
  screener,
  onPick,
  onScreener,
  onCancel,
}: {
  failed: FirstRunFailure | null;
  offline: boolean;
  /** The provider whose sign-in is open in the browser. */
  busy: MailConnectProvider | null;
  screener: boolean;
  onPick: (provider: MailConnectProvider) => void;
  onScreener: (on: boolean) => void;
  /** Stops waiting for the browser's sign-in (a closed tab never answers). */
  onCancel?: () => void;
}) {
  const screenerId = useId();
  return (
    <section
      aria-label="Bring your email into Moduo"
      data-first-run
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center"
    >
      <h2 className="font-display text-md font-semibold text-foreground">
        Bring your email into Moduo
      </h2>
      <p className="max-w-md text-sm text-muted-foreground">
        Your mail stays on your computer. Moduo links it to your tasks, calendar and contacts.
      </p>
      {offline ? <Banner>Connect when you're online.</Banner> : null}
      {failed && !offline ? <Banner warn>{failureLine(failed)}</Banner> : null}
      <div role="group" aria-label="Choose a provider" className="grid grid-cols-2 gap-2">
        {PROVIDERS.map((p) => {
          const retry = failed?.provider === p.id && !offline;
          return (
            <Button
              key={p.id}
              variant="outline"
              size="lg"
              // Google's sign-in waits in the browser (up to 3 minutes); the others stay open.
              disabled={offline || busy === p.id}
              aria-label={retry ? `${p.label}, try again` : p.label}
              onClick={() => onPick(p.id)}
              className={cn(
                "w-52 gap-2 bg-control-raised px-3 text-sm",
                retry ? "justify-start" : "justify-center",
              )}
            >
              <Mail aria-hidden className="text-muted-foreground" />
              {busy === p.id ? "Opening browser…" : p.label}
              {retry ? (
                <span aria-hidden className="ml-auto font-normal text-muted-foreground">
                  Try again
                </span>
              ) : null}
            </Button>
          );
        })}
      </div>
      {busy && onCancel ? (
        <Button variant="ghost" size="sm" onClick={onCancel} className="text-muted-foreground">
          Cancel
        </Button>
      ) : null}
      <div className="flex max-w-120 items-start gap-2 text-left text-sm text-foreground">
        <Checkbox
          id={screenerId}
          checked={screener}
          onCheckedChange={(v) => onScreener(v === true)}
          className="mt-0.5"
        />
        <label htmlFor={screenerId} className="font-normal">
          Screen new senders: mail from people you haven't written to waits until you allow it
        </label>
      </div>
    </section>
  );
}

type OAuthStart = (provider: "gmail") => Promise<unknown>;

/** After a sign-in: the new account into the store, so its first sync shows at once (the
 *  controller reads the accounts only when it starts). */
async function readAccounts(store: MailStore): Promise<void> {
  const engine = store.getState().engine;
  if (!engine) return;
  const [accounts, counts] = await Promise.all([engine.listAccounts(), engine.counts()]).catch(
    () => [null, null] as const,
  );
  if (accounts && counts) store.setState({ accounts, counts });
}

/** Google's sign-in through the runtime, or the lab's stand-in on the fixture engine. */
function useOAuthStart(): OAuthStart {
  const { runtime } = useAuth();
  const workspaceId = useContext(WorkspaceContext)?.selectedWorkspaceId ?? null;
  return async (provider) => {
    if (mailEngineMode() === "fixture") {
      const lab = await import("../testing/fake-connect");
      return lab.fixtureOAuth(mailFixtureScenario());
    }
    const rt = runtime ?? getRuntime();
    if (!rt) throw new Error("Moduo isn't ready yet. Try again in a moment.");
    return oauthConnect(rt, {
      workspaceId,
      historyDepth: DEFAULT_HISTORY_DEPTH,
      provider,
    });
  };
}

/** First run on the page: its sign-in, failure, offline and Screener, wired. */
export function V4FirstRunPage({
  store,
  onConnect,
  start: injected,
}: {
  store: MailStore;
  /** Today's connect dialog, opened on a provider. */
  onConnect?: (provider: MailConnectProvider) => void;
  /** Tests: stands in for the provider's sign-in. */
  start?: OAuthStart;
}) {
  const offline = useOffline();
  const runtimeStart = useOAuthStart();
  const start = injected ?? runtimeStart;
  const [failed, setFailed] = useState<FirstRunFailure | null>(null);
  const [busy, setBusy] = useState<MailConnectProvider | null>(null);
  /** The sign-in being waited for; a cancelled one's answer is ignored (S6). */
  const attempt = useRef(0);
  const screener = useMailStore((s) => s.behavior.screener, store);
  const { userId } = useAuth();
  const pick = (provider: MailConnectProvider) => {
    if (provider !== "gmail") {
      setFailed(null);
      onConnect?.(provider);
      return;
    }
    const mine = ++attempt.current;
    setBusy(provider);
    setFailed(null);
    void start(provider).then(
      () => {
        if (attempt.current === mine) setBusy(null);
        // An account that came in anyway (even after Cancel) still shows.
        void readAccounts(store);
      },
      (e: unknown) => {
        if (attempt.current !== mine) return;
        setBusy(null);
        setFailed({ provider, reason: errText(e) });
      },
    );
  };
  const cancel = () => {
    attempt.current += 1;
    setBusy(null);
  };
  const setScreener = (on: boolean) => {
    const behavior = sanitizeMailBehavior({ ...store.getState().behavior, screener: on });
    store.setState({ behavior });
    writeMailBehavior(behavior);
    saveMailDisplay(userId, { screener: on });
  };
  return (
    <V4FirstRun
      failed={failed}
      offline={offline}
      busy={busy}
      screener={screener}
      onPick={pick}
      onScreener={setScreener}
      onCancel={cancel}
    />
  );
}
