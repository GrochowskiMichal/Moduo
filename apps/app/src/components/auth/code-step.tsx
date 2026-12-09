import type * as React from "react";

import { Button } from "@/components/ui/button";
import { CodeInput } from "@/components/ui/code-input";
import { WaitOrb } from "@/components/ui/wait-orb";
import type { MailButton } from "@/features/auth/mail-app";
import { cn } from "@/lib/utils";

import {
  AuthCard,
  AuthCardBody,
  AuthCardFooter,
  AuthCardHeader,
  AuthCardLink,
  AuthStack,
} from "./auth-card";
import { formatCountdown } from "./otp-send-error";
import { SIGN_IN_COPY } from "./sign-in-copy";

/**
 * Where the code step is (frames C1–C6 of
 * .design/auth-onboarding/prototypes/round-4.html): waiting for a code (C1,
 * C2, C6), checking it (C3), a wrong code (C4), an expired one (C5), or a
 * check that failed on our side.
 */
export type CodeState = "waiting" | "checking" | "wrong" | "expired" | "failed";

export type CodeStepProps = {
  address: string;
  code: string;
  state: CodeState;
  /** C6: a new code went out from this step. */
  resent: boolean;
  /** Seconds until another code may be asked for; the link shows at zero. */
  resendSecondsLeft: number;
  /** A new code is being sent from this step. */
  resending: boolean;
  /** Why the last "Send a new code" failed (our words), under the code. */
  resendError: string | null;
  mailButton: MailButton | null;
  /** The real field's id, so the panel can put the caret back in it. */
  inputId: string;
  lineId: string;
  onCodeChange: (code: string) => void;
  onCodeComplete: (code: string) => void;
  onChangeAddress: () => void;
  onResend: () => void;
  resendRef?: React.Ref<HTMLButtonElement>;
  /** I2 (AO-7): the invite's workspace card above the code. */
  context?: React.ReactNode;
};

/** The line under the code: help, Checking, or what went wrong. */
function codeLine(state: CodeState, resendError: string | null): string {
  if (state === "checking") return SIGN_IN_COPY.codeChecking;
  // A new code that couldn't go out says so in every state (C4, C5 included).
  if (resendError) return resendError;
  if (state === "wrong") return SIGN_IN_COPY.codeWrong;
  if (state === "expired") return SIGN_IN_COPY.codeExpired;
  if (state === "failed") return SIGN_IN_COPY.codeCheckFailed;
  return SIGN_IN_COPY.codeHelp;
}

/** "We sent a code to [address]. Change", or C6's "We sent a new code …". */
function CodeSentTo({
  address,
  resent,
  busy,
  onChangeAddress,
}: {
  address: string;
  resent: boolean;
  busy: boolean;
  onChangeAddress: () => void;
}) {
  return (
    <>
      {resent ? SIGN_IN_COPY.newCodeSentLead : SIGN_IN_COPY.codeSentLead}
      <b className="font-medium text-foreground">{address}</b>
      {resent ? SIGN_IN_COPY.newCodeSentTail : SIGN_IN_COPY.codeSentTail}{" "}
      <AuthCardLink className="text-base" disabled={busy} onClick={onChangeAddress}>
        {SIGN_IN_COPY.change}
      </AuthCardLink>
    </>
  );
}

function CodeLine({
  id,
  state,
  resendError,
}: {
  id: string;
  state: CodeState;
  resendError: string | null;
}) {
  const problem = (state !== "waiting" && state !== "checking") || !!resendError;
  return (
    <p
      id={id}
      data-slot="auth-code-line"
      data-state={state}
      role={problem ? "alert" : undefined}
      aria-live={problem ? undefined : "polite"}
      className={cn(
        "flex items-center gap-1.5 text-xs",
        problem ? "text-foreground" : "text-muted-foreground",
      )}
    >
      {state === "checking" ? <WaitOrb /> : null}
      {codeLine(state, resendError)}
    </p>
  );
}

/** C5's one action, "Send a new code" (a countdown while Auth still holds it back). */
function NewCodeButton({
  resending,
  waitLeft,
  onResend,
  resendRef,
}: {
  resending: boolean;
  waitLeft: string | null;
  onResend: () => void;
  resendRef?: React.Ref<HTMLButtonElement>;
}) {
  return (
    <Button
      ref={resendRef}
      disabled={resending || !!waitLeft}
      aria-busy={resending || undefined}
      onClick={onResend}
    >
      {resending ? <WaitOrb on="primary" /> : null}
      {waitLeft ? SIGN_IN_COPY.resendIn(waitLeft) : SIGN_IN_COPY.resend}
    </Button>
  );
}

/** Under the card: the countdown, then the "Send a new code" link (C1, C2); quiet while busy (C3). */
function NewCodeFooter({
  busy,
  waitLeft,
  onResend,
  resendRef,
}: {
  busy: boolean;
  waitLeft: string | null;
  onResend: () => void;
  resendRef?: React.Ref<HTMLButtonElement>;
}) {
  return (
    <AuthCardFooter className={cn(busy && "opacity-50")}>
      {waitLeft || busy ? (
        <p className="tabular-nums">
          {waitLeft ? SIGN_IN_COPY.resendIn(waitLeft) : SIGN_IN_COPY.resend}
        </p>
      ) : (
        <AuthCardLink ref={resendRef} onClick={onResend}>
          {SIGN_IN_COPY.resend}
        </AuthCardLink>
      )}
    </AuthCardFooter>
  );
}

/**
 * The code step (AO-3, specs/auth-onboarding.md AC5–AC7): "Check your email"
 * with the address and Change, six slots over one real one-time-code field
 * that checks itself on the sixth digit, the mail button, and "Send a new
 * code" after its countdown. No Continue button. Views only: the state and
 * the calls live in email-auth-panel.tsx.
 */
export function CodeStep({
  address,
  code,
  state,
  resent,
  resendSecondsLeft,
  resending,
  resendError,
  mailButton,
  inputId,
  lineId,
  onCodeChange,
  onCodeComplete,
  onChangeAddress,
  onResend,
  resendRef,
  context,
}: CodeStepProps) {
  const checking = state === "checking";
  const expired = state === "expired";
  const busy = checking || resending;
  const waitLeft = resendSecondsLeft > 0 ? formatCountdown(resendSecondsLeft) : null;
  const resend = { waitLeft, onResend, resendRef };
  return (
    <AuthStack context={context}>
      <AuthCard>
        <AuthCardHeader
          title={SIGN_IN_COPY.codeTitle}
          description={
            <CodeSentTo
              address={address}
              resent={resent}
              busy={busy}
              onChangeAddress={onChangeAddress}
            />
          }
        />
        <AuthCardBody>
          <div className="flex flex-col gap-1.5">
            <CodeInput
              id={inputId}
              value={code}
              onChange={onCodeChange}
              onComplete={onCodeComplete}
              // Off while checking (re-enabled, Enter can retry), while a new
              // code is on its way, and once expired.
              disabled={busy || expired}
              dimmed={expired}
              autoFocus
              aria-label={SIGN_IN_COPY.codeLabel}
              aria-describedby={lineId}
              // C3 dims the rest of the card, never the code itself.
              className="has-disabled:opacity-100"
            />
            <CodeLine id={lineId} state={state} resendError={resendError} />
            {/* C6 lives in the heading's line, which isn't read out on change. */}
            <p className="sr-only" aria-live="polite">
              {resent
                ? `${SIGN_IN_COPY.newCodeSentLead}${address}${SIGN_IN_COPY.newCodeSentTail}`
                : ""}
            </p>
          </div>
          {expired ? <NewCodeButton resending={resending} {...resend} /> : null}
          {!expired && mailButton ? (
            <Button variant="outline" disabled={checking} onClick={mailButton.open}>
              {mailButton.label}
            </Button>
          ) : null}
        </AuthCardBody>
        {expired ? null : <NewCodeFooter busy={busy} {...resend} />}
      </AuthCard>
    </AuthStack>
  );
}
