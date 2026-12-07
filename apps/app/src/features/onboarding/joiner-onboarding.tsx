import type { TasksRole } from "@contracts/vocabularies";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { AuthScreen } from "@/components/auth/auth-card";
import { CheckingMark } from "@/components/auth/sign-in-steps";
import { currentPreferences, updatePreferences } from "@/lib/preferences";
import { useAuth } from "@/providers/auth-provider";

import { YOU_COPY } from "./copy";
import { type You, YouStep } from "./photo-step";
import { RunStep } from "./run-step";
import { saveYou } from "./save-you";

/**
 * The joiner's two steps (AO-7, AC8): You (O1), then What you'll run in the
 * team wording, then the workspace they joined. There is no Who it's for, no
 * Invite and no trial (call 26a): the workspace is someone else's, so nothing
 * here makes one or stores `madeFor`, which the app gate would send to
 * `start-trial` if they later made their own.
 */
export const JOINER_STEPS = 2;

/** The wording a joiner's What you'll run takes: they joined a team. */
const JOINER_MADE_FOR = "team" as const;

export function JoinerOnboarding() {
  const { isSignedIn, loading, runtime, userId } = useAuth();
  const navigate = useNavigate();
  // A joiner has a workspace; without one this is the person's own onboarding.
  const [checked, setChecked] = useState(false);
  const [stage, setStage] = useState<"you" | "run">("you");
  const [accountName, setAccountName] = useState<string | null>(null);
  const [youBusy, setYouBusy] = useState(false);
  const [youError, setYouError] = useState<string | null>(null);
  const savingYou = useRef(false);
  const [busy, setBusy] = useState(false);
  const finishing = useRef(false);

  useEffect(() => {
    if (!loading && !isSignedIn) void navigate({ to: "/auth", replace: true });
  }, [isSignedIn, loading, navigate]);

  useEffect(() => {
    if (!runtime || !isSignedIn) return;
    let live = true;
    // Only an answer of none means no workspace: a failed read keeps the joiner's steps.
    void runtime.workspace
      .list()
      .then((workspaces) => workspaces.length > 0)
      .catch(() => true)
      .then((hasWorkspace) => {
        if (!live) return;
        if (hasWorkspace) setChecked(true);
        else void navigate({ to: "/onboarding", replace: true });
      });
    void runtime.auth
      .getLocalAuthState()
      .then(({ data }) => {
        if (live) setAccountName(data.displayName?.trim() || null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [runtime, isSignedIn, navigate]);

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
    setStage("run");
  };

  const finish = (role: TasksRole | null) => {
    if (finishing.current) return;
    finishing.current = true;
    setBusy(true);
    const now = currentPreferences().tasksOnboarding;
    updatePreferences({
      tasksOnboarding: { ...now, role, roleAt: new Date().toISOString() },
    });
    void navigate({ to: "/", replace: true });
  };

  if (loading || !checked) return <CheckingMark />;

  return (
    <AuthScreen>
      {stage === "you" ? (
        <YouStep
          initialName={accountName}
          step={1}
          count={JOINER_STEPS}
          busy={youBusy}
          error={youError}
          onContinue={(you) => void continueFromYou(you)}
          onNameChange={() => setYouError(null)}
        />
      ) : (
        <RunStep
          madeFor={JOINER_MADE_FOR}
          step={2}
          count={JOINER_STEPS}
          last
          trialLine={null}
          busy={busy}
          onFinish={finish}
        />
      )}
    </AuthScreen>
  );
}
