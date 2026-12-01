import { Check } from "lucide-react";
import * as React from "react";
import { preload } from "react-dom";

import { Button } from "@/components/ui/button";
import { WaitOrb } from "@/components/ui/wait-orb";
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

const PHOTO_WEBP = "/auth/tobi@1x.webp 1x, /auth/tobi@2x.webp 2x";
const PHOTO_JPEG = "/auth/tobi@1x.jpg 1x, /auth/tobi@2x.jpg 2x";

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
  // Fetch the photo while S6 is up, so S6b doesn't open on an empty box.
  preload("/auth/tobi@1x.webp", { as: "image", imageSrcSet: PHOTO_WEBP, type: "image/webp" });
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
        <source type="image/webp" srcSet={PHOTO_WEBP} />
        <img
          src="/auth/tobi@1x.jpg"
          srcSet={PHOTO_JPEG}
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

type Side = "secondary" | "primary";

/**
 * The one-time ask behind both buttons. A double press (or both buttons) sends
 * one ask: the guard is a ref set before the await. A memory read that lands
 * after the dog opened still turns the buttons into S6d.
 */
function useTobiBump(address: string, bump: Bump, bumpedHere: boolean) {
  const [state, setState] = React.useState<TobiState>(bumpedHere ? "already" : "idle");
  const [side, setSide] = React.useState<Side>("primary");
  const inFlight = React.useRef(false);
  const pressed = React.useRef(false);

  React.useEffect(() => {
    if (bumpedHere && !pressed.current) setState((s) => (s === "idle" ? "already" : s));
  }, [bumpedHere]);

  const press = async (from: Side) => {
    if (inFlight.current) return;
    inFlight.current = true;
    pressed.current = true;
    setSide(from);
    setState("bumping");
    let result: WaitlistBumpResult = "failed";
    try {
      result = await bump(address);
    } catch {
      // bumpWaitlist never throws; a stub that does counts as a failed ask.
    } finally {
      inFlight.current = false;
    }
    if (result !== "failed") void rememberTobiBump(address);
    setState(result);
  };

  return { state, side, pressed, press };
}

/** S6c, S6d: the answer, in the buttons' place at their height. */
function TobiLine({
  moved,
  lineRef,
}: {
  moved: boolean;
  lineRef: React.Ref<HTMLParagraphElement>;
}) {
  return (
    <p
      ref={lineRef}
      tabIndex={-1}
      data-slot="tobi-line"
      data-state={moved ? "first" : "already"}
      className="flex min-h-(--auth-ctrl-h) items-center gap-2 text-base text-foreground outline-none"
    >
      {moved ? <Check aria-hidden className="size-icon shrink-0" /> : null}
      {moved ? SIGN_IN_COPY.tobiMoved : SIGN_IN_COPY.tobiAlready}
    </p>
  );
}

/** S6b: two Good boy buttons, secondary then primary; the pressed one carries the wait, as S5's Join does. */
function TobiButtons({
  label,
  busySide,
  onPress,
}: {
  label: string;
  /** The button asking right now, or null. */
  busySide: Side | null;
  onPress: (side: Side) => void;
}) {
  // Not disabled while asking: a disabled button drops focus. The guard holds presses.
  const busy = busySide !== null;
  return (
    <div data-slot="tobi-buttons" className="grid grid-cols-2 gap-2">
      <Button
        variant="outline"
        aria-disabled={busy || undefined}
        aria-busy={busySide === "secondary" || undefined}
        onClick={() => onPress("secondary")}
      >
        {busySide === "secondary" ? <WaitOrb /> : null}
        {label}
      </Button>
      <Button
        aria-disabled={busy || undefined}
        aria-busy={busySide === "primary" || undefined}
        onClick={() => onPress("primary")}
      >
        {busySide === "primary" ? <WaitOrb on="primary" /> : null}
        {label}
      </Button>
    </div>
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
  const { state, side, pressed, press } = useTobiBump(address, bump, bumpedHere);
  const headingRef = React.useRef<HTMLElement>(null);
  const lineRef = React.useRef<HTMLParagraphElement>(null);

  React.useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const answered = state === "first" || state === "already";
  React.useEffect(() => {
    // The pressed button is gone; the line it left takes focus, and a screen reader reads it.
    if (answered && pressed.current) lineRef.current?.focus();
  }, [answered, pressed]);

  const failed = state === "failed";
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
            <TobiLine moved={state === "first"} lineRef={lineRef} />
          ) : (
            <TobiButtons
              label={failed ? SIGN_IN_COPY.tryAgain : SIGN_IN_COPY.goodBoy}
              busySide={state === "bumping" ? side : null}
              onPress={(from) => void press(from)}
            />
          )}
          <p className="sr-only" aria-live="polite">
            {failed ? SIGN_IN_COPY.tryAgain : ""}
          </p>
        </AuthCardMediaBody>
      </AuthCard>
    </AuthStack>
  );
}
