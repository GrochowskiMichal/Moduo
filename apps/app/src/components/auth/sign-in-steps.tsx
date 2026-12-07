import { Check, LogOut, Plug, Trash2, Unlink } from "lucide-react";
import type * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ModuoMark } from "@/components/ui/moduo-mark";
import { WaitOrb } from "@/components/ui/wait-orb";

import {
  AuthCard,
  AuthCardBody,
  AuthCardFooter,
  AuthCardHeader,
  AuthCardLink,
  AuthStack,
  ContextCard,
} from "./auth-card";
import { formatCountdown } from "./otp-send-error";
import { type AuthNotice, noticeCopy, SIGN_IN_COPY } from "./sign-in-copy";

/**
 * The signed-out steps S0–S8 (AO-2, specs/auth-onboarding.md; frames in
 * .design/auth-onboarding/prototypes/round-4.html). Views only: the state and
 * the calls live in email-auth-panel.tsx.
 */

const NOTICE_TILE: Record<AuthNotice, React.ReactNode> = {
  confirmed: <Check className="size-icon-sm" />,
  connecting: <Plug className="size-icon-sm" />,
  link_expired: <Unlink className="size-icon-sm" />,
  signed_out: <LogOut className="size-icon-sm" />,
  deleted: <Trash2 className="size-icon-sm" />,
};

/** The wait on a primary button (S2, S5): the house mark, beside words that say what's happening. */
function Spinner() {
  return <WaitOrb on="primary" />;
}

function Address({ children }: { children: string }) {
  return <b className="font-medium text-foreground">{children}</b>;
}

/** S0: the session check is the mark alone, centred. */
export function CheckingMark({ fixed = false }: { fixed?: boolean }) {
  return (
    <output
      data-slot="auth-checking"
      className={
        fixed
          ? "fixed inset-0 grid place-items-center bg-background"
          : "grid min-h-dvh place-items-center bg-background"
      }
    >
      <ModuoMark className="size-10" aria-hidden="true" />
      <span className="sr-only">{SIGN_IN_COPY.checking}</span>
    </output>
  );
}

/** What the email step's button says, in priority order (S2, S7, S8, S1). */
function submitLabel({
  sending,
  limitSecondsLeft,
  sendFailed,
}: {
  sending: boolean;
  limitSecondsLeft: number;
  sendFailed: boolean;
}): React.ReactNode {
  if (sending) {
    return (
      <>
        <Spinner />
        {SIGN_IN_COPY.sending}
      </>
    );
  }
  if (limitSecondsLeft > 0) return SIGN_IN_COPY.tryAgainIn(formatCountdown(limitSecondsLeft));
  return sendFailed ? SIGN_IN_COPY.tryAgain : SIGN_IN_COPY.continue;
}

export type EmailStepProps = {
  notice?: AuthNotice | null;
  email: string;
  onEmailChange: (value: string) => void;
  onSubmit: () => void;
  emailRef: React.Ref<HTMLInputElement>;
  /** The id of the line under the field, for aria-describedby. */
  lineId: string;
  /** Why the address can't be used (empty, malformed), shown under the field. */
  emailError: string | null;
  /** S7: the wait has started (the line stays after it runs out). */
  limited: boolean;
  limitSecondsLeft: number;
  /** S8 */
  sendFailed: boolean;
  sending: boolean;
  /** Said once to a screen reader when S7's wait starts. */
  announcement: string;
  /** A broken setup (no Supabase project), under the button. */
  footer?: React.ReactNode;
  /** I1 (AO-7): the invite's card, its heading and the note under the button. */
  invite?: InviteCard;
};

/** The sign-in card as an invite's (I1, I2): the workspace above, the invite's words on it. */
export type InviteCard = {
  /** The workspace's context card; null when the invite couldn't be read. */
  context: React.ReactNode;
  title: string;
  description: string;
  /** "The invite was sent to this address.", under the button while the field holds it. */
  note: string | null;
  /** Call 8b: under the button once the field holds another address; null when unread. */
  otherNote: string | null;
  /** The invited address, filled in; empty when the invite couldn't be read. */
  email: string;
};

/** S3, S4: a notice in a context card above the sign-in card; nothing without one. */
function noticeCard(notice: AuthNotice | null | undefined): React.ReactNode {
  if (!notice) return null;
  const said = noticeCopy(notice);
  return (
    <ContextCard
      role="status"
      data-notice={notice}
      tile={NOTICE_TILE[notice]}
      title={said.title}
      description={said.description}
    />
  );
}

function sameAddress(typed: string, invited: string): boolean {
  return !!invited && typed.trim().toLowerCase() === invited.trim().toLowerCase();
}

/**
 * I1's line under the button: "The invite was sent to this address." while the
 * field holds it, and once it holds another address the warning that only the
 * invited one joins (call 8b). An empty field shows neither.
 */
function InviteNote({ invite, typed }: { invite: InviteCard | undefined; typed: string }) {
  if (!invite?.email) return null;
  const same = sameAddress(typed, invite.email);
  const note = same ? invite.note : typed.trim() ? invite.otherNote : null;
  // Mounted for the whole invite, so a reader hears 8b's warning when it appears.
  return (
    <div aria-live="polite" data-slot="invite-note-region">
      {note ? (
        <AuthCardFooter className="mt-6">
          <p data-slot={same ? "invite-note" : "invite-other-address"}>{note}</p>
        </AuthCardFooter>
      ) : null}
    </div>
  );
}

/** S1, S2, S7, S8: one email field and Continue, with notices above the card (S3, S4). */
export function EmailStep({
  notice,
  email,
  onEmailChange,
  onSubmit,
  emailRef,
  lineId,
  emailError,
  limited,
  limitSecondsLeft,
  sendFailed,
  sending,
  announcement,
  footer,
  invite,
}: EmailStepProps) {
  const line =
    emailError ?? (limited ? SIGN_IN_COPY.tooMany : sendFailed ? SIGN_IN_COPY.sendFailed : null);
  const heading = invite ?? SIGN_IN_COPY;
  return (
    <AuthStack context={invite ? invite.context : noticeCard(notice)}>
      <AuthCard>
        <AuthCardHeader title={heading.title} description={heading.description} />
        <form
          noValidate
          className="flex flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <AuthCardBody>
            <div className="flex flex-col gap-1.5">
              <Input
                ref={emailRef}
                type="email"
                name="email"
                aria-label={SIGN_IN_COPY.emailLabel}
                autoCapitalize="none"
                autoComplete="email"
                inputMode="email"
                spellCheck={false}
                placeholder={SIGN_IN_COPY.emailPlaceholder}
                value={email}
                aria-invalid={emailError ? true : undefined}
                aria-describedby={line ? lineId : undefined}
                onChange={(e) => onEmailChange(e.target.value)}
              />
              {line ? (
                <p
                  id={lineId}
                  data-slot="auth-field-line"
                  // S1 and S8 are read out when they appear; S7's wait is said once, below.
                  role={emailError || !limited ? "alert" : undefined}
                  className="text-xs text-foreground"
                >
                  {line}
                </p>
              ) : null}
            </div>
            <Button
              type="submit"
              disabled={sending || limitSecondsLeft > 0}
              aria-busy={sending || undefined}
            >
              {submitLabel({ sending, limitSecondsLeft, sendFailed })}
            </Button>
            {footer}
          </AuthCardBody>
          <InviteNote invite={invite} typed={email} />
          <p className="sr-only" aria-live="polite">
            {announcement}
          </p>
        </form>
      </AuthCard>
    </AuthStack>
  );
}

export type WaitlistStepProps = {
  address: string;
  joining: boolean;
  joinFailed: boolean;
  onJoin: () => void;
  onUseAnotherEmail: () => void;
  joinRef: React.Ref<HTMLButtonElement>;
  lineId: string;
};

/** S5: not on the list yet. Calm, never red; the typed address joins in one click. */
export function WaitlistStep({
  address,
  joining,
  joinFailed,
  onJoin,
  onUseAnotherEmail,
  joinRef,
  lineId,
}: WaitlistStepProps) {
  return (
    <AuthStack>
      <AuthCard>
        <AuthCardHeader
          title={SIGN_IN_COPY.notListedTitle}
          description={
            <>
              {SIGN_IN_COPY.notListedLead}
              <Address>{address}</Address>
              {SIGN_IN_COPY.notListedTail}
            </>
          }
        />
        <AuthCardBody>
          <Button
            ref={joinRef}
            disabled={joining}
            aria-busy={joining || undefined}
            aria-describedby={joinFailed ? lineId : undefined}
            onClick={onJoin}
          >
            {joining ? <Spinner /> : null}
            {SIGN_IN_COPY.joinWaitlist}
          </Button>
          {joinFailed ? (
            <p id={lineId} role="alert" className="text-xs text-foreground">
              {SIGN_IN_COPY.joinFailed}
            </p>
          ) : null}
        </AuthCardBody>
        <AuthCardFooter className="gap-2">
          <AuthCardLink disabled={joining} onClick={onUseAnotherEmail}>
            {SIGN_IN_COPY.useAnotherEmail}
          </AuthCardLink>
          <p>{SIGN_IN_COPY.invitedNote}</p>
        </AuthCardFooter>
      </AuthCard>
    </AuthStack>
  );
}

/** S6 and Tobi (S6b–S6d) live in tobi.tsx (AO-8); the panel reaches them from here. */
export { OnListStep } from "./tobi";
