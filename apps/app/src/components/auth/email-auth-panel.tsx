import { ArrowLeft, CircleHelp, CircleUserRound, UserPlus } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { Input } from "@/components/ui/input";
import { useWaitlistJoin } from "@/features/auth/waitlist-join";
import { notifyProfileUpdated, writeStoredAvatar } from "@/features/profile/profile-storage";
import { joinPath, takePendingJoin } from "@/features/workspaces/invite-join";
import { consentPath, takePendingConsent } from "@/features/workspaces/pending-consent";
import type { AuthMnemonic } from "@/lib/runtime";
import { useAuth } from "@/providers/auth-provider";

import defaultProfilePic from "../../../../../assets/icon.png";
import { AuthCard, AuthCardHeader, AuthStack } from "./auth-card";
import {
  describeOtpSendError,
  formatCountdown,
  OTP_RESEND_SECONDS,
  OTP_VALID_MINUTES,
  type OtpSendFailure,
  spokenDuration,
} from "./otp-send-error";
import { type AuthNotice, SIGN_IN_COPY } from "./sign-in-copy";
import { CheckingMark, EmailStep, OnListStep, WaitlistStep } from "./sign-in-steps";
import { useCountdown } from "./use-countdown";

type DesktopFlow =
  | "entry"
  | "create_profile"
  | "create_phrase"
  | "create_email"
  | "unlock"
  | "pin"
  | "reset_confirm";

/** email: S1, S2, S7, S8 · waitlist: S5 · waitlisted: S6 · otp_sent: the code (AO-3). */
type WebFlow = "email" | "otp_sent" | "waitlist" | "waitlisted";

type Flow = DesktopFlow | WebFlow;

/** The address shape the waitlist accepts (waitlist_join()), checked before asking Auth. */
const EMAIL_SHAPE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function normalizePhrase(value: string) {
  return value
    .split(/\s+/)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean)
    .join(" ");
}

export type EmailAuthPanelProps = {
  /** A context card above the sign-in card (S3, S4), on the email step only. */
  notice?: AuthNotice | null;
};

/**
 * The signed-out card (AO-2, specs/auth-onboarding.md S1–S8; frames in
 * .design/auth-onboarding/prototypes/round-4.html). The code step is AO-3's.
 */
export function EmailAuthPanel({ notice }: EmailAuthPanelProps) {
  const { runtime, configError } = useAuth();
  // Cloud auth (email OTP) is the default on web AND desktop (cloud-first).
  // The vault flows below only activate on runtimes that expose a local
  // mnemonic — i.e. the future offline/lite runtime.
  const cloudAuth = !runtime?.capabilities.hasLocalMnemonic;
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const joinRef = useRef<HTMLButtonElement | null>(null);
  const joinedRef = useRef<HTMLElement | null>(null);
  const lineId = useId();

  const [loading, setLoading] = useState(true);
  const [flow, setFlow] = useState<Flow>("entry");

  const [otpEmail, setOtpEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSentAt, setOtpSentAt] = useState<number | null>(null);
  // The address the last code went to, and when another may be asked for (TX-2, AC9).
  // Kept together so a countdown never carries over to a different address.
  const [lastSend, setLastSend] = useState<{ email: string; resendAt: number } | null>(null);
  const resendAt = lastSend?.resendAt ?? null;

  const [profileExists, setProfileExists] = useState(false);
  const [hasPin, setHasPin] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(null);
  const [contactEmail, setContactEmail] = useState("");
  const [generatedMnemonic, setGeneratedMnemonic] = useState<AuthMnemonic | null>(null);
  const [phraseRevealed, setPhraseRevealed] = useState(false);
  const [phraseCopied, setPhraseCopied] = useState(false);
  const [unlockPhrase, setUnlockPhrase] = useState("");
  const [pinValue, setPinValue] = useState("");

  // The email step's line under the field: why the address can't be used yet.
  const [emailError, setEmailError] = useState<string | null>(null);
  // S8: the last send failed on our side; the button reads Try again.
  const [sendFailed, setSendFailed] = useState(false);
  // S7: too many codes; the button counts down to this time.
  const [limitedUntil, setLimitedUntil] = useState<number | null>(null);
  // Said once to a screen reader when S7's wait starts.
  const [announcement, setAnnouncement] = useState("");
  const waitlist = useWaitlistJoin(() => setFlow("waitlisted"));

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (!runtime) {
      setLoading(false);
      return;
    }
    let active = true;

    const run = async () => {
      setLoading(true);
      if (cloudAuth) {
        setLoading(false);
        setFlow("email");
        return;
      }
      const { data, error: authErr } = await runtime.auth.getLocalAuthState();
      if (!active) return;
      if (authErr) {
        setError(authErr.message);
      } else {
        setProfileExists(data.profileExists);
        setHasPin(data.hasPin);
        if (data.displayName) setProfileName(data.displayName);
        if (data.profileExists && data.hasPin) setFlow("pin");
        else setFlow("entry");
      }
      setLoading(false);
    };

    void run();
    return () => {
      active = false;
    };
  }, [runtime, cloudAuth]);

  useEffect(() => {
    if (typeof window === "undefined" || !avatarDataUrl) return;
    void writeStoredAvatar(runtime, avatarDataUrl).then(() => notifyProfileUpdated());
  }, [avatarDataUrl, runtime]);

  const resendSecondsLeft = useCountdown(resendAt);
  const limitSecondsLeft = useCountdown(limitedUntil); // S7's button

  // Focus goes where the person acts next: S1's field, S5's button, S6's heading.
  useEffect(() => {
    if (!cloudAuth) return;
    if (flow === "email") emailRef.current?.focus();
    else if (flow === "waitlist") joinRef.current?.focus();
    else if (flow === "waitlisted") joinedRef.current?.focus();
  }, [cloudAuth, flow]);

  const avatarInitial = useMemo(() => profileName.trim().slice(0, 1).toUpperCase(), [profileName]);

  // The email step checks the address itself before asking Auth (S1's lines).
  const emailStepRefuses = (email: string): boolean => {
    if (!email || !EMAIL_SHAPE.test(email)) {
      setEmailError(email ? SIGN_IN_COPY.emailInvalid : SIGN_IN_COPY.emailMissing);
      emailRef.current?.focus();
      return true;
    }
    return limitedUntil !== null && Date.now() < limitedUntil;
  };

  // Auth refused the send: S5, S7, S8 or the field's line on the email step.
  const showSendFailure = (failure: OtpSendFailure, email: string, onEmailStep: boolean) => {
    const now = Date.now();
    if (failure.kind === "wait") {
      // Auth only says "wait" when a code for this address went out within the
      // last minute, from this screen or before a reload: let them type it.
      if (lastSend?.email !== email) {
        setOtpSentAt(now - Math.max(0, OTP_RESEND_SECONDS - failure.seconds) * 1000);
      }
      setLastSend({ email, resendAt: now + failure.seconds * 1000 });
      setFlow("otp_sent");
      return;
    }
    if (!onEmailStep) {
      // A resend from the code step keeps today's line there (AO-3 redraws it).
      setError(failure.kind === "not_invited" ? SIGN_IN_COPY.sendFailed : failure.message);
      return;
    }
    switch (failure.kind) {
      case "not_invited":
        waitlist.clearFailed();
        setFlow("waitlist");
        return;
      case "too_many":
        setLimitedUntil(now + failure.seconds * 1000);
        setAnnouncement(SIGN_IN_COPY.tooManySpoken(spokenDuration(failure.seconds)));
        // The button goes off: focus stays on the field.
        emailRef.current?.focus();
        return;
      case "invalid_email":
        setEmailError(failure.message);
        emailRef.current?.focus();
        return;
      case "failed":
        setSendFailed(true);
    }
  };

  const handleSendOtp = async () => {
    if (!runtime || busy) return;
    const email = otpEmail.trim().toLowerCase();
    const onEmailStep = flow === "email";
    if (onEmailStep && emailStepRefuses(email)) return;

    // The code sent moments ago still works: go back to it rather than asking
    // Auth again inside its one-a-minute limit.
    if (onEmailStep && lastSend?.email === email && Date.now() < lastSend.resendAt) {
      setError(null);
      setInfo(null);
      setFlow("otp_sent");
      return;
    }

    setBusy(true);
    setError(null);
    setInfo(null);
    setEmailError(null);
    setSendFailed(false);
    // Past any S7 wait: drop its line and its words, so a new wait is read out.
    setLimitedUntil(null);
    setAnnouncement("");
    const sentAt = Date.now();
    const { error: otpErr } = await runtime.auth.sendOtp({ email });
    setBusy(false);
    if (otpErr) {
      showSendFailure(describeOtpSendError(otpErr), email, onEmailStep);
      return;
    }
    setOtpSentAt(sentAt);
    setLastSend({ email, resendAt: sentAt + OTP_RESEND_SECONDS * 1000 });
    setFlow("otp_sent");
  };

  const useAnotherEmail = () => {
    setOtpEmail("");
    setEmailError(null);
    setSendFailed(false);
    waitlist.clearFailed();
    setFlow("email");
  };

  const handleVerifyOtp = async () => {
    if (!runtime || busy) return;
    const code = otpCode.trim();
    if (code.length !== 6) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    window.sessionStorage.setItem("moduo:auth_resolving", "1");
    const { data, error: verifyErr } = await runtime.auth.verifyOtp({
      email: otpEmail.trim().toLowerCase(),
      token: code,
      sentAt: otpSentAt ?? undefined,
    });
    setBusy(false);
    if (verifyErr) {
      window.sessionStorage.removeItem("moduo:auth_resolving");
      setError(verifyErr.message);
      return;
    }

    // An app's sign-in opened while signed out (MCPO-4): back to its consent
    // screen. Supabase Auth keeps it only minutes, so it goes before anything else.
    const pendingConsent = takePendingConsent();
    if (pendingConsent) {
      window.sessionStorage.removeItem("moduo:auth_resolving");
      window.location.href = consentPath(pendingConsent);
      return;
    }

    // A workspace invite opened while signed out comes first (TX-7): straight
    // to /join, before onboarding, so a brand-new invitee lands in that
    // workspace instead of being asked to create their own.
    const pendingJoin = takePendingJoin();
    if (pendingJoin) {
      window.sessionStorage.removeItem("moduo:auth_resolving");
      window.location.href = joinPath(pendingJoin);
      return;
    }

    let hasWorkspace = false;
    try {
      const workspaces = await runtime.workspace.list();
      hasWorkspace = workspaces.length > 0;
    } catch {
      hasWorkspace = false;
    }

    const shouldOnboard = !!data.isNewUser || !hasWorkspace;
    window.sessionStorage.removeItem("moduo:auth_resolving");

    if (shouldOnboard) {
      window.location.href = "/onboarding";
      return;
    }

    window.location.href = "/";
  };

  const handleResendOtp = async () => {
    if (resendSecondsLeft > 0) return;
    setOtpCode("");
    setError(null);
    setInfo(null);
    await handleSendOtp();
  };

  const continueFromCreateProfile = async () => {
    if (!runtime || busy) return;
    if (!profileName.trim()) {
      setError("Full name is required.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    const { data, error: generateError } = await runtime.auth.generateMnemonic();
    setBusy(false);
    if (generateError) {
      setError(generateError.message);
      return;
    }
    setGeneratedMnemonic(data);
    setPhraseRevealed(false);
    setPhraseCopied(false);
    setFlow("create_phrase");
  };

  const revealCopyOrContinue = async () => {
    if (!generatedMnemonic || busy) return;
    if (phraseCopied) {
      setFlow("create_email");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    setPhraseRevealed(true);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(generatedMnemonic.phrase);
        setInfo("12-word phrase copied to clipboard.");
      } else {
        setInfo("Clipboard unavailable — copy the phrase manually.");
      }
      setPhraseCopied(true);
    } catch {
      setInfo("Could not copy automatically — copy the phrase manually.");
      setPhraseCopied(true);
    } finally {
      setBusy(false);
    }
  };

  const forgotReset = async () => {
    if (!runtime || busy) return;
    setBusy(true);
    setError(null);
    const { error: resetError } = await runtime.auth.forgotResetLocal();
    setBusy(false);
    if (resetError) {
      setError(resetError.message);
      return;
    }
    setProfileExists(false);
    setHasPin(false);
    setPinValue("");
    setUnlockPhrase("");
    setProfileName("");
    setFlow("create_profile");
    setInfo("Vault reset. Create a new vault to continue.");
  };

  const finishCreateVault = async () => {
    if (!generatedMnemonic || !runtime || busy) return;
    if (!profileName.trim()) {
      setError("Full name is required.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    const { error: regError } = await runtime.auth.registerLocalMnemonic({
      displayName: profileName.trim(),
      mnemonicPhrase: generatedMnemonic.phrase,
    });
    setBusy(false);
    if (regError) setError(regError.message);
  };

  const unlock = async () => {
    if (!runtime || busy || !normalizePhrase(unlockPhrase).length) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    const { error: unlockError } = await runtime.auth.unlockWithMnemonic({
      mnemonicPhrase: unlockPhrase,
    });
    setBusy(false);
    if (unlockError) setError(unlockError.message);
  };

  const unlockWithPin = async () => {
    if (!runtime || busy || pinValue.trim().length < 4) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    const { error: pinError } = await runtime.auth.unlockWithPin(pinValue.trim());
    setBusy(false);
    if (pinError) setError(pinError.message);
  };

  // The vault flows (a runtime with a local mnemonic) keep their own words.
  const vaultTitle = profileExists ? "Unlock your vault" : "Create your vault";
  const vaultSubtitle = profileExists
    ? "Use your PIN or recovery phrase to continue."
    : "Your local vault stays private on this device.";

  const openAvatarPicker = () => avatarInputRef.current?.click();

  const onAvatarChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Profile picture must be an image file.");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError("Profile picture is too large (max 4 MB).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : null;
      if (!result) return;
      setAvatarDataUrl(result);
      setError(null);
    };
    reader.readAsDataURL(file);
  };

  const smallAvatar = (
    <div className="mx-auto mb-4 mt-1">
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={onAvatarChange}
      />
      <button
        type="button"
        onClick={openAvatarPicker}
        className="group relative rounded-avatar outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        aria-label="Choose profile picture"
      >
        <Avatar className="size-14 border border-border">
          <AvatarImage src={avatarDataUrl ?? defaultProfilePic} alt="" />
          <AvatarFallback className="font-display text-lg">{avatarInitial || "?"}</AvatarFallback>
        </Avatar>
      </button>
    </div>
  );

  // S0: the mark alone, while a local vault is read.
  if (loading) return <CheckingMark fixed />;

  const configLine = configError ? (
    <div className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3">
      <p className="text-sm leading-5 text-destructive">{configError}</p>
    </div>
  ) : null;

  if (cloudAuth && flow === "email") {
    return (
      <EmailStep
        notice={notice}
        email={otpEmail}
        onEmailChange={(value) => {
          setOtpEmail(value);
          setEmailError(null);
          setSendFailed(false);
        }}
        onSubmit={() => void handleSendOtp()}
        emailRef={emailRef}
        lineId={lineId}
        emailError={emailError}
        limited={limitedUntil !== null}
        limitSecondsLeft={limitSecondsLeft}
        sendFailed={sendFailed}
        sending={busy}
        announcement={announcement}
        footer={configLine}
      />
    );
  }
  if (cloudAuth && flow === "waitlist") {
    return (
      <WaitlistStep
        address={otpEmail.trim().toLowerCase()}
        joining={waitlist.joining}
        joinFailed={waitlist.failed}
        onJoin={() => void waitlist.join(otpEmail)}
        onUseAnotherEmail={useAnotherEmail}
        joinRef={joinRef}
        lineId={lineId}
      />
    );
  }
  if (cloudAuth && flow === "waitlisted") {
    return <OnListStep address={otpEmail.trim().toLowerCase()} headingRef={joinedRef} />;
  }

  // ---- The code (AO-3 rebuilds this step) and the vault flows -------------
  return (
    <AuthStack>
      <AuthCard>
        {cloudAuth && flow === "otp_sent" ? (
          <AuthCardHeader
            title="Check your email"
            description={`Enter the six-digit code we sent. It works for ${OTP_VALID_MINUTES} minutes.`}
          />
        ) : !cloudAuth ? (
          <AuthCardHeader title={vaultTitle} description={vaultSubtitle} />
        ) : null}

        <div className="w-full">
          {cloudAuth && flow === "otp_sent" ? (
            <div className="w-full">
              <div className="flex flex-col gap-4">
                <Input
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  placeholder="000000"
                  value={otpCode}
                  maxLength={6}
                  onChange={(e) => {
                    setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                    setError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && otpCode.length === 6 && !busy) void handleVerifyOtp();
                  }}
                  className="text-center font-mono text-2xl font-semibold tabular-nums tracking-[0.4em]"
                />

                <Button
                  className="w-full"
                  disabled={busy || otpCode.length !== 6}
                  onClick={handleVerifyOtp}
                >
                  {busy ? "Verifying…" : "Continue"}
                </Button>
              </div>

              <div className="mt-6 flex items-center justify-between">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Back to email"
                  onClick={() => {
                    setFlow("email");
                    setOtpCode("");
                    setError(null);
                    setInfo(null);
                  }}
                >
                  <ArrowLeft />
                </Button>
                <Button
                  variant="link"
                  size="sm"
                  disabled={busy || resendSecondsLeft > 0}
                  onClick={handleResendOtp}
                  className="text-muted-foreground tabular-nums hover:text-foreground"
                >
                  {resendSecondsLeft > 0 ? (
                    `Resend in ${formatCountdown(resendSecondsLeft)}`
                  ) : (
                    <>
                      Didn't receive it? <span className="ml-1 underline">Resend code</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          ) : null}

          {!cloudAuth && flow === "entry" ? (
            <div className="flex flex-col gap-3">
              {!profileExists ? (
                <Button
                  size="lg"
                  className="w-full"
                  disabled={busy}
                  onClick={() => {
                    setError(null);
                    setInfo(null);
                    setFlow("create_profile");
                  }}
                >
                  Create vault
                </Button>
              ) : null}
              {profileExists ? (
                <Button
                  size="lg"
                  className="w-full"
                  disabled={busy}
                  onClick={() => {
                    setError(null);
                    setInfo(null);
                    setFlow("unlock");
                  }}
                >
                  Unlock vault
                </Button>
              ) : null}
              {profileExists ? (
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full text-muted-foreground"
                  disabled={busy}
                  onClick={() => {
                    setError(null);
                    setInfo(null);
                    setFlow("reset_confirm");
                  }}
                >
                  Forgot phrase / Reset vault
                </Button>
              ) : null}
            </div>
          ) : null}

          {!cloudAuth && flow === "create_profile" ? (
            <div className="flex flex-col gap-3">
              {smallAvatar}
              <div className="relative">
                <UserPlus
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  placeholder="Profile name"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="pl-10"
                />
              </div>
              <Button
                size="lg"
                className="w-full"
                disabled={busy || !profileName.trim()}
                onClick={continueFromCreateProfile}
              >
                {busy ? "Preparing…" : "Continue"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setFlow("entry")}
                className="mx-auto text-muted-foreground"
              >
                Back
              </Button>
            </div>
          ) : null}

          {!cloudAuth && flow === "create_phrase" ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between px-1">
                <Eyebrow tone="strong">12-word phrase</Eyebrow>
                <div className="group relative">
                  <button
                    type="button"
                    aria-label="Why mnemonic phrase"
                    className="grid size-7 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <CircleHelp className="size-4" />
                  </button>
                  <div className="pointer-events-none invisible absolute right-0 top-full z-20 mt-2 w-[320px] rounded-xl border border-border bg-popover p-3 text-popover-foreground opacity-0 shadow-lg transition-all duration-[var(--motion-base)] group-hover:visible group-hover:opacity-100">
                    <p className="text-xs leading-5 text-muted-foreground">
                      This 12-word phrase is your vault root key. Keep it private and offline.
                    </p>
                  </div>
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted p-4">
                <p className="font-mono text-sm leading-6 text-foreground">
                  {phraseRevealed
                    ? (generatedMnemonic?.phrase ?? "")
                    : "•••••• •••••• •••••• •••••• •••••• •••••• •••••• •••••• •••••• •••••• •••••• ••••••"}
                </p>
              </div>
              <Button
                size="lg"
                className="w-full"
                disabled={busy || !generatedMnemonic}
                onClick={revealCopyOrContinue}
              >
                {busy ? "Working…" : phraseCopied ? "Continue" : "Reveal & copy"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setFlow("create_profile")}
                className="mx-auto text-muted-foreground"
              >
                Back
              </Button>
            </div>
          ) : null}

          {!cloudAuth && flow === "create_email" ? (
            <div className="flex flex-col gap-3">
              <Input
                type="email"
                autoCapitalize="none"
                autoComplete="email"
                inputMode="email"
                placeholder="Email (optional)"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Optional — not linked to your vault. For cloud sync, use Settings → Enable cloud
                sync.
              </p>
              <Button size="lg" className="w-full" disabled={busy} onClick={finishCreateVault}>
                {busy ? "Finishing…" : "Finish"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setFlow("create_phrase")}
                className="mx-auto text-muted-foreground"
              >
                Back
              </Button>
            </div>
          ) : null}

          {!cloudAuth && flow === "pin" ? (
            <div className="flex flex-col gap-3">
              <p className="text-center text-sm text-muted-foreground">
                {profileName ? `Welcome back, ${profileName}` : "Enter your PIN"}
              </p>
              <Input
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="PIN"
                value={pinValue}
                onChange={(e) => setPinValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && pinValue.trim().length >= 4 && !busy)
                    void unlockWithPin();
                }}
                maxLength={16}
              />
              <Button
                size="lg"
                className="w-full"
                disabled={busy || pinValue.trim().length < 4}
                onClick={unlockWithPin}
              >
                {busy ? "Unlocking…" : "Unlock with PIN"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setPinValue("");
                  setError(null);
                  setFlow("unlock");
                }}
                className="mx-auto text-muted-foreground"
              >
                Use recovery phrase instead
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setInfo(null);
                  setFlow("reset_confirm");
                }}
                className="mx-auto text-xs text-muted-foreground/70 hover:text-muted-foreground"
              >
                Forgot PIN / Reset vault
              </Button>
            </div>
          ) : null}

          {!cloudAuth && flow === "unlock" ? (
            <div className="flex flex-col gap-3">
              <div className="relative">
                <CircleUserRound
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  placeholder="12-word mnemonic phrase"
                  value={unlockPhrase}
                  onChange={(e) => setUnlockPhrase(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && normalizePhrase(unlockPhrase).length && !busy)
                      void unlock();
                  }}
                  className="pl-10"
                />
              </div>
              <Button
                size="lg"
                className="w-full"
                disabled={busy || !normalizePhrase(unlockPhrase).length}
                onClick={unlock}
              >
                {busy ? "Unlocking…" : "Unlock"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setFlow(hasPin ? "pin" : "entry")}
                className="mx-auto text-muted-foreground"
              >
                {hasPin ? "Back to PIN" : "Back"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setInfo(null);
                  setFlow("reset_confirm");
                }}
                className="mx-auto text-xs text-muted-foreground/70 hover:text-muted-foreground"
              >
                Forgot phrase / Reset vault
              </Button>
            </div>
          ) : null}

          {!cloudAuth && flow === "reset_confirm" ? (
            <div className="flex flex-col gap-3">
              <p className="text-center font-display text-base font-semibold text-foreground">
                Reset vault?
              </p>
              <p className="text-center text-sm leading-5 text-muted-foreground">
                This will permanently delete all local data. Your data can only be recovered with
                your 12-word phrase. This cannot be undone.
              </p>
              <Button
                variant="destructive"
                size="lg"
                className="w-full"
                disabled={busy}
                onClick={forgotReset}
              >
                {busy ? "Resetting…" : "Delete & reset vault"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setFlow(profileExists ? (hasPin ? "pin" : "unlock") : "entry")}
                className="mx-auto text-muted-foreground"
              >
                Cancel
              </Button>
            </div>
          ) : null}

          {configLine || error || (info && !(cloudAuth && flow === "otp_sent")) ? (
            <div className="flex flex-col gap-2 pt-4">
              {configLine}
              {error ? (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3"
                >
                  <p className="text-sm leading-5 text-destructive">{error}</p>
                </div>
              ) : null}
              {info && !(cloudAuth && flow === "otp_sent") ? (
                <div role="status" className="rounded-md border border-border bg-muted px-4 py-3">
                  <p className="text-sm leading-5 text-muted-foreground">{info}</p>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </AuthCard>
    </AuthStack>
  );
}
