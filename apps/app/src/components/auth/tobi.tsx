import { Check } from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { bumpWaitlist, type WaitlistBumpResult } from "@/features/auth/waitlist-bump";

import {
  AuthCard,
  AuthCardFooter,
  AuthCardHeader,
  AuthCardLink,
  AuthCardMedia,
  AuthCardMediaBody,
  AuthStack,
} from "./auth-card";
import { SIGN_IN_COPY } from "./sign-in-copy";
import { rememberTobiBump, wasBumpedHere } from "./tobi-memory";

/**
 * S6 and Tobi, S6b–S6d (AO-8, call 35a; frames in
 * .design/auth-onboarding/prototypes/round-4.html). A state of /auth, not a
 * route (AGENTS.md rule 7): the panel renders OnListStep once the address is
 * on the waitlist, and the dog opens inside it.
 */

type Bump = (email: string) => Promise<WaitlistBumpResult>;

type OnListStepProps = {
  address: string;
  headingRef: React.Ref<HTMLElement>;
  /** The server call; tests and stories pass a stub. */
  bump?: Bump;
};

/** S6: on the list, with the link to Mike's dog. */
export function OnListStep({ address, headingRef, bump = bumpWaitlist }: OnListStepProps) {
  const [dog, setDog] = React.useState(false);
  // Read while S6 is up, so S6b opens straight on S6d when this device already pressed.
  const [bumpedHere, setBumpedHere] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    void wasBumpedHere(address).then((yes) => {
      if (live) setBumpedHere(yes);
    });
    return () => {
      live = false;
    };
  }, [address]);

  if (dog) return <TobiStep address={address} bump={bump} bumpedHere={bumpedHere} />;
  return (
    <AuthStack>
      <AuthCard>
        <AuthCardHeader
          ref={headingRef}
          tabIndex={-1}
          className="outline-none"
          title={SIGN_IN_COPY.onListTitle}
          description={
            <>
              {SIGN_IN_COPY.onListLead}
              <b className="font-medium text-foreground">{address}</b>
              {SIGN_IN_COPY.onListTail}
            </>
          }
        />
        <AuthCardFooter>
          <AuthCardLink onClick={() => setDog(true)}>{SIGN_IN_COPY.dogLink}</AuthCardLink>
        </AuthCardFooter>
      </AuthCard>
    </AuthStack>
  );
}

type TobiState = "idle" | "bumping" | WaitlistBumpResult;

/** His photo, 6 px inside the card: WebP where the browser takes it, JPEG otherwise, 1× and 2×. */
function TobiPhoto() {
  return (
    <AuthCardMedia className="h-70">
      <picture>
        <source type="image/webp" srcSet="/auth/tobi@1x.webp 1x, /auth/tobi@2x.webp 2x" />
        <img
          src="/auth/tobi@1x.jpg"
          srcSet="/auth/tobi@1x.jpg 1x, /auth/tobi@2x.jpg 2x"
          alt={SIGN_IN_COPY.tobiAlt}
          width={386}
          height={280}
          decoding="async"
          className="size-full object-cover"
        />
      </picture>
    </AuthCardMedia>
  );
}

/**
 * S6b–S6d. Either Good boy moves the address up 10 places, once (AO-S3's
 * waitlist-bump). The answer's line takes the buttons' place at the same
 * height, so nothing under the photo moves. A failed ask keeps the buttons,
 * which then read Try again.
 */
export function TobiStep({
  address,
  bump = bumpWaitlist,
  bumpedHere = false,
}: {
  address: string;
  bump?: Bump;
  /** This device already pressed for the address: S6d without asking again. */
  bumpedHere?: boolean;
}) {
  const [state, setState] = React.useState<TobiState>(bumpedHere ? "already" : "idle");
  // A double press (or both buttons) sends one ask: the guard is set before the await.
  const inFlight = React.useRef(false);
  const pressed = React.useRef(false);
  const headingRef = React.useRef<HTMLElement>(null);
  const lineRef = React.useRef<HTMLParagraphElement>(null);

  React.useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const answered = state === "first" || state === "already";
  React.useEffect(() => {
    // The pressed button is gone; the line it left takes focus, and a screen reader reads it.
    if (answered && pressed.current) lineRef.current?.focus();
  }, [answered]);

  const press = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    pressed.current = true;
    setState("bumping");
    const result = await bump(address);
    inFlight.current = false;
    if (result !== "failed") void rememberTobiBump(address);
    setState(result);
  };

  const label = state === "failed" ? SIGN_IN_COPY.tryAgain : SIGN_IN_COPY.goodBoy;
  const busy = state === "bumping";

  return (
    <AuthStack>
      <AuthCard media>
        <TobiPhoto />
        <AuthCardMediaBody className="pt-5">
          <AuthCardHeader
            ref={headingRef}
            tabIndex={-1}
            className="outline-none"
            mark={false}
            title={SIGN_IN_COPY.tobiTitle}
            description={SIGN_IN_COPY.tobiDescription}
          />
          {answered ? (
            <p
              ref={lineRef}
              tabIndex={-1}
              data-slot="tobi-line"
              data-state={state}
              className="flex h-(--auth-ctrl-h) items-center gap-2 text-base text-foreground outline-none"
            >
              {state === "first" ? <Check aria-hidden className="size-icon shrink-0" /> : null}
              {state === "first" ? SIGN_IN_COPY.tobiMoved : SIGN_IN_COPY.tobiAlready}
            </p>
          ) : (
            <div data-slot="tobi-buttons" className="grid grid-cols-2 gap-2">
              {/* Not disabled while asking: a disabled button drops focus. The guard holds presses. */}
              <Button
                variant="outline"
                aria-disabled={busy || undefined}
                aria-busy={busy || undefined}
                onClick={() => void press()}
              >
                {label}
              </Button>
              <Button
                aria-disabled={busy || undefined}
                aria-busy={busy || undefined}
                onClick={() => void press()}
              >
                {label}
              </Button>
            </div>
          )}
          <p className="sr-only" aria-live="polite">
            {state === "failed" ? SIGN_IN_COPY.tryAgain : ""}
          </p>
        </AuthCardMediaBody>
      </AuthCard>
    </AuthStack>
  );
}
