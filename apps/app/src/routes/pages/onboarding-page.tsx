import type { MadeFor, TasksRole } from "@contracts/vocabularies";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { AuthScreen } from "@/components/auth/auth-card";
import { startTrial, type TrialAnswer } from "@/features/billing/checkout";
import { WHO_COPY, YOU_COPY } from "@/features/onboarding/copy";
import { runIsLast, stepCount, trialLine } from "@/features/onboarding/flow";
import { JoinerOnboarding } from "@/features/onboarding/joiner-onboarding";
import { type You, YouStep } from "@/features/onboarding/photo-step";
import { RunStep } from "@/features/onboarding/run-step";
import { saveYou } from "@/features/onboarding/save-you";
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

/** The answers go into the synced onboarding preferences (AO-5: `madeFor`, `role`). */
function patchOnboarding(patch: Partial<TasksOnboardingPrefs>): void {
  const now = currentPreferences().tasksOnboarding;
  updatePreferences({ tasksOnboarding: { ...now, ...patch } });
}

/**
 * First-run setup, one card with a step bar (specs/auth-onboarding.md). After an
 * invite's code (`?joined=1`, AO-7) it is the joiner's two steps instead
 * (joiner-onboarding.tsx). Otherwise:
 * O1 You (AO-4), O2 Who it's for and O3 What you'll run (AO-5). O2 makes the
 * workspace and starts the trial on the plan its answer picks (AO-S1's
 * `start-trial`); O3 stores the role and, as the last step (O5), shows the
 * trial line and opens the app. Until AO-6 adds Invite, every answer ends on
 * O3 (`stepCount`).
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
  const { accessToken, isSignedIn, loading, runtime, userId } = useAuth();
  const navigate = useNavigate();
  const [stage, setStage] = useState<"you" | "who" | "run">("you");
  const [accountName, setAccountName] = useState<string | null>(null);
  const [personName, setPersonName] = useState("");
  const [youBusy, setYouBusy] = useState(false);
  const [youError, setYouError] = useState<string | null>(null);
  const savingYou = useRef(false);
  const [madeFor, setMadeFor] = useState<MadeFor | null>(null);
  const [trial, setTrial] = useState<TrialAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Latch, not the `busy` closure: a double-fire would race workspace.list() and
  // create two workspaces.
  const submitting = useRef(false);
  // The trial is asked for once: the server's first call wins (AO-S1).
  const trialAsked = useRef(false);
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
    try {
      // A retry, or a reload after the workspace was made, never makes a second one.
      const existing = await runtime.workspace.list();
      if (existing.length === 0) await runtime.workspace.create(answer.workspaceName);
    } catch {
      if (!live.current) return;
      setError(WHO_COPY.notCreated);
      setBusy(false);
      submitting.current = false;
      return;
    }
    patchOnboarding({ madeFor: answer.madeFor });
    if (!trialAsked.current) {
      trialAsked.current = true;
      // Asked once the workspace exists (a person with none starts nothing);
      // the answer picks the plan. A late answer still lands on the last step.
      const asked = startTrial(accessToken, answer.madeFor).then((result) => {
        if (live.current) setTrial(result);
      });
      await Promise.race([asked, new Promise((resolve) => setTimeout(resolve, TRIAL_WAIT_MS))]);
    }
    if (!live.current) return;
    setMadeFor(answer.madeFor);
    setBusy(false);
    submitting.current = false;
    setStage("run");
  };

  const finish = (role: TasksRole | null) => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    // Answered, or "Something else" (no role, neutral defaults): asked once.
    patchOnboarding({ role, roleAt: new Date().toISOString() });
    void navigate({ to: "/", replace: true });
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

  const last = runIsLast(madeFor);
  return (
    <AuthScreen>
      <RunStep
        madeFor={madeFor}
        step={3}
        count={stepCount(madeFor)}
        last={last}
        trialLine={last ? trialLine(trial) : null}
        busy={busy}
        onFinish={finish}
      />
    </AuthScreen>
  );
}
