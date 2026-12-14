import type { MadeFor, TasksRole } from "@contracts/vocabularies";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { AuthScreen } from "@/components/auth/auth-card";
import { startTrial, type TrialAnswer } from "@/features/billing/checkout";
import { type PlanStateAnswer, readPlanState } from "@/features/billing/plan-state";
import { invitesSentToast, seatsLine, WHO_COPY, YOU_COPY } from "@/features/onboarding/copy";
import {
  type InviteRoom,
  inviteRoom,
  inviteStep,
  runIsLast,
  stepCount,
  trialLine,
} from "@/features/onboarding/flow";
import type { InviteRow } from "@/features/onboarding/invite-rows";
import { InviteStep, type SendResults } from "@/features/onboarding/invite-step";
import { JoinerOnboarding } from "@/features/onboarding/joiner-onboarding";
import { NeedsPlanStep } from "@/features/onboarding/needs-plan-step";
import { type You, YouStep } from "@/features/onboarding/photo-step";
import { RunStep } from "@/features/onboarding/run-step";
import { saveYou } from "@/features/onboarding/save-you";
import { sendInvites } from "@/features/onboarding/send-invites";
import { type WhoAnswer, WhoStep } from "@/features/onboarding/who-step";
import {
  currentPreferences,
  type TasksOnboardingPrefs,
  updatePreferences,
} from "@/lib/preferences";
import { useAuth } from "@/providers/auth-provider";

/**
 * How long Who's it for waits for the trial's answer before moving on: the
 * line it feeds sits on the last step, and a slow server lands it there late
 * rather than holding the person here.
 */
const TRIAL_WAIT_MS = 3000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type OwnWorkspace = { id: string; name: string };

/** The workspace the person owns among `workspace.list()`'s rows, if any. */
function ownWorkspace(rows: unknown[], userId: string | null): OwnWorkspace | null {
  for (const row of rows as Array<{ id?: unknown; name?: unknown; owner_id?: unknown }>) {
    if (typeof row?.id !== "string" || typeof row.name !== "string") continue;
    if (row.owner_id === userId) return { id: row.id, name: row.name };
  }
  return null;
}

/**
 * O3 is the last step for just me (O5), and for a person with no workspace
 * of their own to invite to.
 */
function runEnds(madeFor: MadeFor, workspace: OwnWorkspace | null): boolean {
  return runIsLast(madeFor) || !workspace;
}

/** Addresses with an invite pending in the workspace; none when the read fails. */
async function pendingInvites(
  runtime: { workspace: { listInvites(workspaceId: string): Promise<unknown[]> } },
  workspaceId: string,
): Promise<string[]> {
  try {
    const rows = (await runtime.workspace.listInvites(workspaceId)) as Array<{
      email?: unknown;
      status?: unknown;
      expires_at?: unknown;
    }>;
    const now = Date.now();
    return rows
      .filter(
        (row) =>
          row.status === "pending" &&
          typeof row.email === "string" &&
          // An expired invite no longer holds the address (or a seat).
          !(typeof row.expires_at === "string" && Date.parse(row.expires_at) <= now),
      )
      .map((row) => (row.email as string).trim().toLowerCase());
  } catch {
    return [];
  }
}

/**
 * The plan read in start-trial's shape, for the trial line when start-trial
 * didn't answer: a running trial still names its plan and days.
 */
function planAsTrial(plan: PlanStateAnswer | null): TrialAnswer | null {
  if (!plan) return null;
  return { started: false, state: plan.state, plan: plan.plan, trial_ends_at: plan.trial_ends_at };
}

/** The answers go into the synced onboarding preferences (AO-5: `madeFor`, `role`). */
function patchOnboarding(patch: Partial<TasksOnboardingPrefs>): void {
  const now = currentPreferences().tasksOnboarding;
  updatePreferences({ tasksOnboarding: { ...now, ...patch } });
}

/**
 * First-run setup, one card with a step bar (specs/auth-onboarding.md). After an
 * invite's code (`?joined=1`, AO-7) it is the joiner's two steps instead
 * (joiner-onboarding.tsx). Otherwise:
 * O1 You (AO-4), O2 Who it's for and O3 What you'll run (AO-5), then for two
 * or a team O4 Invite, or O6 when the trial was used before (AO-6). O2 makes
 * the workspace and starts the trial on the plan its answer picks (AO-S1's
 * `start-trial`); O3 stores the role. The last step shows the trial line and
 * opens the app: O3 for just me (O5), Invite for two or a team.
 *
 * Monochrome is applied by the `preWorkspace()` route wrapper (route-tree.tsx),
 * not here — every out-of-gate surface gets it from one place so branches can't
 * drift.
 */
export function OnboardingPage() {
  const { joined } = useSearch({ strict: false }) as { joined?: 1 };
  return joined ? <JoinerOnboarding /> : <OwnOnboarding />;
}

function OwnOnboarding() {
  const { accessToken, isSignedIn, loading, runtime, userId, userEmail } = useAuth();
  const navigate = useNavigate();
  const [stage, setStage] = useState<"you" | "who" | "run" | "invite" | "needs-plan">("you");
  const [accountName, setAccountName] = useState<string | null>(null);
  const [personName, setPersonName] = useState("");
  const [youBusy, setYouBusy] = useState(false);
  const [youError, setYouError] = useState<string | null>(null);
  const savingYou = useRef(false);
  const [madeFor, setMadeFor] = useState<MadeFor | null>(null);
  const [trial, setTrial] = useState<TrialAnswer | null>(null);
  const [workspace, setWorkspace] = useState<OwnWorkspace | null>(null);
  const [room, setRoom] = useState<InviteRoom>({ free: null, limit: null, teamTrial: false });
  const [plan, setPlan] = useState<PlanStateAnswer | null>(null);
  // The person's own address is already in; invites pending from an earlier
  // visit (a reload reuses the workspace) are already invited.
  const [known, setKnown] = useState<ReadonlySet<string>>(new Set());
  const [invited, setInvited] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Latch, not the `busy` closure: a double-fire would race workspace.list() and
  // create two workspaces.
  const submitting = useRef(false);
  // The trial is asked for once: the server's first call wins (AO-S1). Invite
  // waits on the same answer, so a slow one still decides between O4 and O6.
  const trialAsked = useRef<Promise<TrialAnswer | null> | null>(null);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  useEffect(() => {
    if (!loading && !isSignedIn) void navigate({ to: "/auth", replace: true });
  }, [isSignedIn, loading, navigate]);

  // The name the account already has fills O1 until the person types.
  useEffect(() => {
    if (!runtime || !isSignedIn) return;
    let live = true;
    void runtime.auth
      .getLocalAuthState()
      .then(({ data }) => {
        if (live) setAccountName(data.displayName?.trim() || null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [runtime, isSignedIn]);

  const continueFromYou = async (you: You) => {
    if (!runtime || savingYou.current) return;
    savingYou.current = true;
    setYouBusy(true);
    setYouError(null);
    const result = await saveYou(runtime, userId, you);
    savingYou.current = false;
    setYouBusy(false);
    if (!result.ok) {
      setYouError(YOU_COPY.nameNotSaved);
      return;
    }
    if (result.photoFailed) toast(YOU_COPY.photoNotUploaded);
    setPersonName(you.name);
    setStage("who");
  };

  const continueFromWho = async (answer: WhoAnswer) => {
    if (!runtime || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    let own: OwnWorkspace | null = null;
    try {
      // A retry, or a reload after the workspace was made, never makes a second one.
      const existing = await runtime.workspace.list();
      own =
        existing.length === 0
          ? ownWorkspace([await runtime.workspace.create(answer.workspaceName)], userId)
          : ownWorkspace(existing, userId);
    } catch {
      if (!live.current) return;
      setError(WHO_COPY.notCreated);
      setBusy(false);
      submitting.current = false;
      return;
    }
    patchOnboarding({ madeFor: answer.madeFor });
    if (!trialAsked.current) {
      // Asked once the workspace exists (a person with none starts nothing);
      // the answer picks the plan. A late answer still lands on the last step.
      const asked = startTrial(accessToken, answer.madeFor).then((result) => {
        if (live.current) setTrial(result);
        return result;
      });
      trialAsked.current = asked;
      await Promise.race([asked, wait(TRIAL_WAIT_MS)]);
    }
    if (!live.current) return;
    setWorkspace(own);
    setMadeFor(answer.madeFor);
    setBusy(false);
    submitting.current = false;
    setStage("run");
  };

  /** Into the app: the end of every path. */
  const done = () => {
    void navigate({ to: "/", replace: true });
  };

  const continueFromRun = async (role: TasksRole | null) => {
    if (submitting.current || !madeFor) return;
    submitting.current = true;
    setBusy(true);
    // Answered, or "Something else" (no role, neutral defaults): asked once.
    patchOnboarding({ role, roleAt: new Date().toISOString() });
    // Just me ends here (O5); so does a person with no workspace of their own to invite to.
    if (runIsLast(madeFor) || !workspace) {
      done();
      return;
    }
    // Two or a team: Invite, or O6 when the trial was used. Decided once, from
    // the trial's answer (a late one awaited a little longer) and the plan read.
    const answer = trialAsked.current
      ? await Promise.race([trialAsked.current, wait(TRIAL_WAIT_MS).then(() => trial)])
      : trial;
    // Bounded like the trial: a hung read still opens Invite, with the server's seat check.
    const [read, pending] = runtime
      ? await Promise.all([
          Promise.race([
            readPlanState(runtime, workspace.id),
            wait(TRIAL_WAIT_MS).then(() => null),
          ]),
          Promise.race([pendingInvites(runtime, workspace.id), wait(TRIAL_WAIT_MS).then(() => [])]),
        ])
      : [null, []];
    if (!live.current) return;
    setPlan(read);
    setRoom(inviteRoom(read, answer));
    setKnown(new Set(userEmail ? [userEmail.trim().toLowerCase()] : []));
    setInvited(new Set(pending));
    setStage(inviteStep(madeFor, answer, read) === "needs-plan" ? "needs-plan" : "invite");
    setBusy(false);
    submitting.current = false;
  };

  const send = async (rows: InviteRow[]): Promise<SendResults> => {
    if (!runtime || !workspace) return {};
    const seats = room.limit === null ? null : seatsLine(room.limit, room.teamTrial);
    const results = await sendInvites(runtime, workspace.id, rows, seats);
    const sent = rows.filter((row) => results[row.id] === null);
    if (sent.length === rows.length && live.current) {
      toast(invitesSentToast(sent.length, sent[0]?.value.trim() ?? ""));
      done();
    }
    return results;
  };

  const seePlans = () => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    // The plans page has its own way into the app ("Continue with Free").
    void navigate({ to: "/paywall", replace: true });
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="rounded-xl border border-border bg-card px-5 py-3 shadow-lg">
          <p className="text-sm text-muted-foreground">Loading…</p>
        </div>
      </div>
    );
  }

  if (stage === "you") {
    return (
      <AuthScreen>
        <YouStep
          initialName={accountName}
          step={1}
          count={stepCount(null)}
          busy={youBusy}
          error={youError}
          onContinue={(you) => void continueFromYou(you)}
          onNameChange={() => setYouError(null)}
        />
      </AuthScreen>
    );
  }

  if (stage === "who" || !madeFor) {
    return (
      <AuthScreen>
        <WhoStep
          personName={personName || accountName || ""}
          busy={busy}
          error={error}
          onContinue={(answer) => void continueFromWho(answer)}
          onChange={() => setError(null)}
        />
      </AuthScreen>
    );
  }

  if (stage === "invite" && workspace && madeFor !== "solo") {
    return (
      <AuthScreen>
        <InviteStep
          madeFor={madeFor}
          workspaceName={workspace.name}
          step={4}
          count={stepCount(madeFor)}
          room={room}
          known={known}
          invited={invited}
          trialLine={trialLine(trial ?? planAsTrial(plan))}
          onSend={send}
          onLater={done}
        />
      </AuthScreen>
    );
  }

  if (stage === "needs-plan") {
    return (
      <AuthScreen>
        <NeedsPlanStep
          step={4}
          count={stepCount(madeFor)}
          busy={busy}
          onSeePlans={seePlans}
          onContinue={done}
        />
      </AuthScreen>
    );
  }

  const last = runEnds(madeFor, workspace);
  return (
    <AuthScreen>
      <RunStep
        madeFor={madeFor}
        step={3}
        count={last ? 3 : stepCount(madeFor)}
        last={last}
        trialLine={last ? trialLine(trial) : null}
        busy={busy}
        onFinish={(role) => void continueFromRun(role)}
      />
    </AuthScreen>
  );
}
