/**
 * The consent screen an app's "Sign in with Moduo" lands on (AO-11, frames
 * K1–K5 in .design/auth-onboarding/prototypes/round-4.html; MCPO-4 before it).
 * Supabase Auth's OAuth 2.1 server sends the browser here with
 * `?authorization_id=…` (supabase/config.toml's authorization_url_path). The
 * person picks the workspaces the app may use, each at its level; Allow turns
 * that into one connection across them (workspace_api_keys_connect_oauth_grant,
 * AO-S4) and only then lets Supabase send the browser back to the app with its
 * code.
 *
 * Outside the app gate, like /join (Maciej OK'd the route, 2026-10-22): a
 * signed-out person is sent to the email-code sign-in and comes back here
 * through the pending-consent hand-off. This route has no WorkspaceProvider,
 * so it reads the person's workspaces from the runtime itself.
 *
 * Supabase Auth approves a returning app's sign-in by itself the moment this
 * page reads it (docs/gotchas/supabase.md): the redirect it answers with
 * already carries the code. The page holds it and follows it only after the
 * person's own Allow, so access is always seen before it changes.
 */

import { useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  AuthCard,
  AuthCardBody,
  AuthCardFooter,
  AuthCardHeader,
  AuthScreen,
  AuthStack,
  ContextCard,
} from "../../components/auth/auth-card";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { Label } from "../../components/ui/label";
import { SegmentedControl } from "../../components/ui/segmented-control";
import { Skeleton } from "../../components/ui/skeleton";
import { Switch } from "../../components/ui/switch";
import { ActsAsField } from "../../features/anw/acts-as-field";
import {
  type ActsAs,
  boundDiId,
  canBind,
  defaultActsAs,
  myAgents,
  readWorkspaceDis,
} from "../../features/anw/my-di";
import { expiryDays, scopesPayload } from "../../features/settings/api-keys";
import {
  allowBlocker,
  connectedLine,
  type ConsentMode,
  type ConsentRowState,
  type ConsentRowWorkspace,
  coversLine,
  freedWorkspaceIds,
  grantEntries,
  initialRows,
  reachedFor,
  reachesChat,
  readAgentPolicy,
  rowKind,
  usableNames,
} from "../../features/settings/consent-workspaces";
import {
  AllWorkspacesLevel,
  ConsentWorkspaceList,
  MoreOptions,
} from "../../features/settings/consent/consent-workspace-list";
import { goTo } from "../../features/settings/consent/go-to";
import {
  agreedDomain,
  appDisplayName,
  askedFrom,
  chooseTitle,
  consentTitle,
  deniedRedirect,
  draftSource,
  expiredMessage,
  initialDraft,
  initialReplaceIds,
  isCheckedApp,
  neverMoreNote,
  otherAccountLine,
  otherConnectionLine,
  replaceIdsToSend,
  replaceLabel,
  returnsTo,
  UNCHECKED_APP_NOTE,
} from "../../features/settings/oauth-consent";
import { KeyExpiryField } from "../../features/settings/sections/key-scope-fields";
import { setPendingConsent } from "../../features/workspaces/pending-consent";
import { mapWorkspace, storageKey } from "../../features/workspaces/workspace-mappers";
import type { OAuthConsentRequest } from "../../lib/runtime";
import type { DelegatedIdentity } from "../../lib/runtime.types.anw";
import { useAuth } from "../../providers/auth-provider";

/** Settings → API keys, where connected apps are listed (Connected apps). */
const SETTINGS_URL = "/settings?section=apikeys&sub=connected-apps";

/** The app's tile on the context card: its initial. */
function appInitial(appName: string): string {
  return (appName.trim().slice(0, 1) || "?").toUpperCase();
}

/** The card's shape while the sign-in is read: the same rows, quietly. */
function ConsentSkeleton() {
  return (
    <AuthScreen>
      <AuthCard width="lg" aria-busy="true" aria-label="Loading">
        <div className="flex flex-col gap-2">
          <Skeleton className="size-10" />
          <Skeleton className="h-6 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-36 w-full" />
        </div>
        <Skeleton className="h-9 w-full" />
      </AuthCard>
    </AuthScreen>
  );
}

type Phase =
  | { kind: "reading" }
  | { kind: "expired"; appName: string | null }
  | { kind: "ready"; request: OAuthConsentRequest; workspaces: ConsentRowWorkspace[] }
  | {
      kind: "leaving";
      appName: string;
      approved: boolean;
      url: string;
      /** The workspaces the app can use now (K4). */
      names: string[];
      returnAddress: string | null;
    };

export function OAuthConsentPage() {
  const { runtime, userId, userEmail, isSignedIn, loading } = useAuth();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { authorization_id?: string };
  const authorizationId = search.authorization_id?.trim() || null;
  const [phase, setPhase] = useState<Phase>({ kind: "reading" });

  // Signed out: the email-code sign-in, then back here (pending consent).
  useEffect(() => {
    if (!authorizationId) setPhase({ kind: "expired", appName: null });
  }, [authorizationId]);

  useEffect(() => {
    if (loading || isSignedIn || !authorizationId) return;
    setPendingConsent(authorizationId);
    void navigate({ to: "/auth", replace: true });
  }, [loading, isSignedIn, authorizationId, navigate]);

  // Read the sign-in once per page: reading it is what binds it to this
  // person (and, for a returning app, approves it on Auth's side).
  const readFor = useRef<string | null>(null);
  useEffect(() => {
    if (loading || !isSignedIn || !runtime || !userId) return;
    if (!authorizationId) {
      setPhase({ kind: "expired", appName: null });
      return;
    }
    if (readFor.current === authorizationId) return;
    readFor.current = authorizationId;
    void (async () => {
      try {
        const [request, rows] = await Promise.all([
          runtime.workspace.readOAuthRequest(authorizationId),
          runtime.workspace.list(),
        ]);
        if (!request) {
          setPhase({ kind: "expired", appName: null });
          return;
        }
        const workspaces = rows
          .map((row: Record<string, unknown>) => ({
            ws: mapWorkspace(row, userId),
            policy: readAgentPolicy(row.agent_policy),
          }))
          .filter(({ ws }) => !ws.isDeleted)
          .map(({ ws, policy }) => ({
            id: ws.id,
            name: ws.name,
            actor: { role: ws.role, perms: ws.perms },
            policy,
            icon: ws.icon ?? null,
            logoUrl: ws.logoUrl ?? null,
          }));
        setPhase({ kind: "ready", request, workspaces });
      } catch (err) {
        console.warn("[oauth-consent] read", err);
        setPhase({ kind: "expired", appName: null });
      }
    })();
  }, [loading, isSignedIn, runtime, userId, authorizationId]);

  if (loading || (!isSignedIn && authorizationId) || phase.kind === "reading") {
    return <ConsentSkeleton />;
  }

  if (phase.kind === "expired") {
    return (
      <AuthScreen>
        <AuthCard width="lg">
          <AuthCardHeader
            title="Sign-in link expired"
            description={<span role="alert">{expiredMessage(phase.appName)}</span>}
          />
          <AuthCardBody>
            <Button variant="outline" onClick={() => void navigate({ to: "/", replace: true })}>
              Go to Moduo
            </Button>
          </AuthCardBody>
        </AuthCard>
      </AuthScreen>
    );
  }

  if (phase.kind === "leaving") {
    const context = (
      <ContextCard
        tile={appInitial(phase.appName)}
        title={consentTitle(phase.appName)}
        description={askedFrom(phase.returnAddress)}
      />
    );
    return (
      <AuthScreen>
        <AuthStack context={context}>
          <AuthCard width="lg">
            {phase.approved ? (
              <>
                <AuthCardHeader
                  title={`${phase.appName} is connected`}
                  description={<span role="status">{connectedLine(phase.names)}</span>}
                />
                <AuthCardBody>
                  <Button variant="outline" onClick={() => goTo(SETTINGS_URL)}>
                    Manage in Settings
                  </Button>
                </AuthCardBody>
              </>
            ) : (
              <>
                <AuthCardHeader
                  title={`${phase.appName} wasn't connected`}
                  description={
                    <span role="status">
                      Nothing was shared. Taking you back to {phase.appName}.
                    </span>
                  }
                />
                <AuthCardBody>
                  <Button asChild variant="outline">
                    <a href={phase.url}>
                      <ArrowUpRight aria-hidden />
                      Back to {phase.appName}
                    </a>
                  </Button>
                </AuthCardBody>
              </>
            )}
          </AuthCard>
        </AuthStack>
      </AuthScreen>
    );
  }

  return (
    <ConsentForm
      request={phase.request}
      workspaces={phase.workspaces}
      userEmail={userEmail}
      rememberedWorkspaceId={readRemembered(userId)}
      onExpired={(appName) => setPhase({ kind: "expired", appName })}
      onLeave={(leave) => {
        setPhase({ kind: "leaving", ...leave });
        goTo(leave.url);
      }}
      onSignedOut={() => {
        if (authorizationId) setPendingConsent(authorizationId);
        void navigate({ to: "/auth", replace: true });
      }}
    />
  );
}

function readRemembered(userId: string | null): string | null {
  if (!userId) return null;
  try {
    return window.localStorage.getItem(storageKey(userId));
  } catch {
    return null;
  }
}

function errorCode(err: unknown): string | undefined {
  return typeof err === "object" && err && "code" in err && typeof err.code === "string"
    ? err.code
    : undefined;
}

const NO_AGENTS: DelegatedIdentity[] = [];

type Leave = {
  appName: string;
  approved: boolean;
  url: string;
  names: string[];
  returnAddress: string | null;
};

function ConsentForm({
  request,
  workspaces,
  userEmail,
  rememberedWorkspaceId,
  onExpired,
  onLeave,
  onSignedOut,
}: {
  request: OAuthConsentRequest;
  workspaces: ConsentRowWorkspace[];
  userEmail: string | null;
  rememberedWorkspaceId: string | null;
  onExpired: (appName: string | null) => void;
  onLeave: (leave: Leave) => void;
  onSignedOut: () => void;
}) {
  const { runtime, isSignedIn, userId } = useAuth();
  // The host only where the browser's own reading of the redirect agrees (MOD-576).
  const domain = agreedDomain(request);
  const appName = appDisplayName({ appName: request.appName, clientDomain: domain });
  const returnAddress = returnsTo(request.clientScheme, domain);
  const connection = request.connection;
  const others = request.others;

  const [ticked, setTicked] = useState<string[]>(() => initialReplaceIds(others));
  const [mode, setMode] = useState<ConsentMode>("pick");
  const [allLevel, setAllLevel] = useState<"view" | "edit">("edit");
  // A returning app starts from what it reaches now: its own connection, or
  // the one this Allow replaces (Claude registers anew on every Connect).
  const [rows, setRows] = useState<Record<string, ConsentRowState>>(() =>
    initialRows(
      workspaces,
      reachedFor({ connection, others }, initialReplaceIds(others)),
      rememberedWorkspaceId,
    ),
  );
  const start = useMemo(() => initialDraft(draftSource(connection, others)), [connection, others]);
  const [expiry, setExpiry] = useState<string>(start.expiry);
  const [includePrivateChat, setIncludePrivateChat] = useState(start.includePrivateChat);
  const [moreOpen, setMoreOpen] = useState(false);
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Acts as per workspace (CREW-5): what I picked, else the agent I bound last there.
  const [picked, setPicked] = useState<Record<string, ActsAs>>({});
  const [myAgentsBy, setMyAgentsBy] = useState<Record<string, DelegatedIdentity[]>>({});
  const [defaultsBy, setDefaultsBy] = useState<Record<string, ActsAs>>({});
  const [chatOff, setChatOff] = useState<string[]>([]);
  // Allow waits for the agent reads: sending before them would unbind rows.
  const [readsDone, setReadsDone] = useState(false);
  const submitting = useRef(false);
  const privateId = useId();
  const replaceId = useId();

  // Per workspace the app may reach: my agents (ANW-3, CREW-5), my keys for
  // the one I bound last (C15), and whether the plan has Chat. All best
  // effort; a failed read is "none", "never bound" and "has Chat".
  useEffect(() => {
    if (!runtime) return;
    let live = true;
    // Off too: a paused workspace Allow restates keeps acting as my D.I. there.
    const ids = workspaces.filter((ws) => rowKind(ws) !== "no_keys").map((ws) => ws.id);
    void Promise.all(
      ids.map(async (id) => {
        const [dis, keys, chat] = await Promise.all([
          readWorkspaceDis(runtime.anw, id).catch(() => [] as DelegatedIdentity[]),
          Promise.resolve()
            .then(() => runtime.workspace.listApiKeys(id))
            .catch(() => []),
          runtime.chat.isEnabled(id).catch(() => null),
        ]);
        const agents = myAgents(dis, userId ?? null);
        return {
          id,
          agents,
          actsAs: defaultActsAs(agents, keys, userId ?? null),
          chatOff: chat === false,
        };
      }),
    )
      .then((found) => {
        if (!live) return;
        setMyAgentsBy(
          Object.fromEntries(found.filter((f) => f.agents.length).map((f) => [f.id, f.agents])),
        );
        setDefaultsBy(Object.fromEntries(found.map((f) => [f.id, f.actsAs])));
        setChatOff(found.filter((f) => f.chatOff).map((f) => f.id));
      })
      .catch((err: unknown) => console.warn("[oauth-consent] workspace reads", err))
      .finally(() => {
        if (live) setReadsDone(true);
      });
    return () => {
      live = false;
    };
  }, [runtime, workspaces, userId]);

  const replacing = replaceIdsToSend(others, ticked);
  const reached = reachedFor({ connection, others }, replacing);
  const agentsIn = (workspaceId: string) => myAgentsBy[workspaceId] ?? NO_AGENTS;
  const actsAsIn = (workspaceId: string): ActsAs =>
    picked[workspaceId] ?? defaultsBy[workspaceId] ?? "me";
  const diFor = (workspaceId: string) => boundDiId(actsAsIn(workspaceId), agentsIn(workspaceId));
  const entries = grantEntries(workspaces, reached, { mode, allLevel, rows, diFor });
  const names = usableNames(workspaces, entries);
  const blocker = allowBlocker({
    appName,
    workspaces,
    entries,
    fullWorkspaceIds: request.fullWorkspaceIds,
    freedWorkspaceIds: freedWorkspaceIds(others, replacing),
  });
  const chatReached = reachesChat(entries);
  // One Acts as choice per chosen workspace where an agent of mine can take
  // it; a workspace whose owner turned agents off keeps its binding unasked.
  const policyOf = (id: string) => workspaces.find((w) => w.id === id)?.policy;
  const pickIn = entries
    .map((e) => e.workspaceId)
    .filter((id) => policyOf(id) !== "off" && agentsIn(id).some(canBind));
  const boundName = entries
    .map((e) => e.diId && agentsIn(e.workspaceId).find((a) => a.id === e.diId)?.name)
    .find((name): name is string => !!name);
  const actsAsName = boundName ?? null;
  const nameOf = (id: string) => workspaces.find((w) => w.id === id)?.name ?? null;

  const handleApprove = async () => {
    if (!runtime || blocker || !readsDone || busy || submitting.current) return;
    if (!isSignedIn) {
      onSignedOut();
      return;
    }
    submitting.current = true;
    setBusy("approve");
    setError(null);
    try {
      await runtime.workspace.connectOAuthApp({
        authorizationId: request.authorizationId,
        workspaces: entries.map((e) => ({
          workspaceId: e.workspaceId,
          scopes: scopesPayload(e.scopes),
          diId: e.diId,
        })),
        expiresInDays: expiryDays(expiry),
        // Connection-wide: a paused workspace that reads Chat keeps the setting too.
        includePrivateChat: reachesChat(entries, { restated: true }) && includePrivateChat,
        replaceIds: replacing,
      });
      // A returning app was approved on Auth's side when the page read it;
      // its redirect (with the code) is the one to follow now, and only now.
      const url =
        request.heldRedirect ??
        (await runtime.workspace.approveOAuthRequest(request.authorizationId));
      onLeave({ appName, approved: true, url, names, returnAddress });
    } catch (err) {
      submitting.current = false;
      setBusy(null);
      const code = errorCode(err);
      if (code === "P0002") return onExpired(appName);
      if (code === "42501" && /sign in/i.test(err instanceof Error ? err.message : "")) {
        return onSignedOut();
      }
      const message = err instanceof Error ? err.message : `Couldn't connect ${appName}.`;
      setError(message);
      toast.error(message);
    }
  };

  const handleDeny = async () => {
    if (!runtime || busy || submitting.current) return;
    submitting.current = true;
    setBusy("deny");
    setError(null);
    try {
      const url = request.heldRedirect
        ? deniedRedirect(request.heldRedirect)
        : await runtime.workspace.denyOAuthRequest(request.authorizationId);
      if (!url) throw new Error(`Couldn't tell ${appName}. Close this tab; nothing was shared.`);
      onLeave({ appName, approved: false, url, names: [], returnAddress });
    } catch (err) {
      submitting.current = false;
      setBusy(null);
      const message = err instanceof Error ? err.message : `Couldn't tell ${appName}.`;
      setError(message);
    }
  };

  const disabled = busy !== null;

  return (
    <AuthScreen>
      <AuthStack
        context={
          <ContextCard
            tile={appInitial(appName)}
            title={consentTitle(appName)}
            description={askedFrom(returnAddress)}
          />
        }
      >
        <AuthCard width="lg">
          <AuthCardHeader
            title={chooseTitle(appName)}
            description={
              userEmail ? (
                <>
                  {/* Call 17b: no Change here. Supabase ties a sign-in to the
                      person who first read it, so another account would only
                      reach "expired"; it connects again from the app instead. */}
                  Signed in as <b className="font-medium text-foreground">{userEmail}</b>.{" "}
                  {otherAccountLine(appName)}
                </>
              ) : null
            }
          />

          <AuthCardBody>
            {/* One workspace: no All/Pick switch, only its row. */}
            {workspaces.length > 1 ? (
              <SegmentedControl
                fullWidth
                aria-label="Which workspaces"
                items={[
                  { value: "all", label: "All workspaces" },
                  { value: "pick", label: "Pick workspaces" },
                ]}
                value={mode}
                onValueChange={(next) => setMode(next === "all" ? "all" : "pick")}
                disabled={disabled}
              />
            ) : null}
            {mode === "all" ? (
              <AllWorkspacesLevel
                value={allLevel}
                onChange={setAllLevel}
                covers={coversLine(names)}
                disabled={disabled}
              />
            ) : (
              <ConsentWorkspaceList
                workspaces={workspaces}
                rows={rows}
                onRow={(id, next) => setRows((now) => ({ ...now, [id]: next }))}
                fullWorkspaceIds={request.fullWorkspaceIds}
                chatOff={chatOff}
                disabled={disabled}
              />
            )}

            {others.length > 0 ? (
              <div className="flex flex-col gap-3 pt-1">
                {others.map((other, i) => (
                  <div key={other.id} className="flex items-start gap-3">
                    <Checkbox
                      id={`${replaceId}-${i}`}
                      aria-describedby={`${replaceId}-${i}-hint`}
                      className="mt-0.5"
                      checked={ticked.includes(other.id)}
                      disabled={disabled}
                      onCheckedChange={(on) =>
                        setTicked((now) =>
                          on === true ? [...now, other.id] : now.filter((id) => id !== other.id),
                        )
                      }
                    />
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <Label htmlFor={`${replaceId}-${i}`} className="text-sm text-foreground">
                        {replaceLabel(appName)}
                      </Label>
                      <span id={`${replaceId}-${i}-hint`} className="text-xs text-muted-foreground">
                        {otherConnectionLine(other, nameOf)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            <MoreOptions open={moreOpen} onOpen={setMoreOpen} disabled={disabled}>
              <KeyExpiryField
                value={expiry}
                onChange={setExpiry}
                hint={`After this, ${appName} has to sign in again.`}
                disabled={disabled}
              />
              {chatReached ? (
                <div className="flex items-center justify-between gap-4">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <Label htmlFor={privateId} className="text-sm text-foreground">
                      Include private channels I&apos;m in
                    </Label>
                    <span id={`${privateId}-hint`} className="text-xs text-muted-foreground">
                      Off: it reads public channels only. Direct messages stay out of reach of every
                      app.
                    </span>
                  </div>
                  <Switch
                    id={privateId}
                    aria-describedby={`${privateId}-hint`}
                    checked={includePrivateChat}
                    disabled={disabled}
                    onCheckedChange={(on) => setIncludePrivateChat(on === true)}
                  />
                </div>
              ) : null}
            </MoreOptions>

            {pickIn.map((id) => (
              <ActsAsField
                key={id}
                label={
                  pickIn.length > 1 ? `Acts as in ${nameOf(id) ?? "this workspace"}` : "Acts as"
                }
                agents={agentsIn(id)}
                me={userId ? { id: userId, name: userEmail ?? "Me" } : null}
                meLine={`Changes show as you, via ${appName}`}
                value={actsAsIn(id)}
                onChange={(next) => setPicked((prev) => ({ ...prev, [id]: next }))}
                disabled={disabled}
              />
            ))}
          </AuthCardBody>

          <AuthCardBody>
            <p className="m-0 text-xs text-muted-foreground">
              {neverMoreNote(appName, actsAsName)}
              {isCheckedApp(request.clientScheme, domain) ? null : ` ${UNCHECKED_APP_NOTE}`}
            </p>
            {blocker || error ? (
              <p
                className={`m-0 text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}
                role={error ? "alert" : undefined}
              >
                {error ?? blocker}
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleDeny()}
                disabled={disabled}
              >
                {busy === "deny" ? "Cancelling…" : "Cancel"}
              </Button>
              <Button
                type="button"
                onClick={() => void handleApprove()}
                disabled={disabled || blocker !== null || !readsDone}
              >
                {busy === "approve" ? "Connecting…" : "Allow"}
              </Button>
            </div>
          </AuthCardBody>

          <AuthCardFooter>
            <p className="m-0">Remove access any time in Settings, under Connected apps.</p>
          </AuthCardFooter>
        </AuthCard>
      </AuthStack>
    </AuthScreen>
  );
}
