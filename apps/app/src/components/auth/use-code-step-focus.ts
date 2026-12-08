import { type RefObject, useEffect } from "react";

import type { CodeState } from "./code-step";

/**
 * Where focus goes on the code step (AO-3, frames C3–C6). Each effect is keyed
 * on its own change, so a countdown never pulls focus from where the person is.
 */
export function useCodeStepFocus({
  active,
  state,
  inputId,
  resendRef,
  resendReady,
  resentAt,
  resendError,
}: {
  /** The code step is showing. */
  active: boolean;
  state: CodeState;
  /** The real code field's id. */
  inputId: string;
  /** "Send a new code" (C5's button or the footer link), when it shows. */
  resendRef: RefObject<HTMLButtonElement | null>;
  resendReady: boolean;
  /** When the last new code from this step went out (C6), else null. */
  resentAt: number | null;
  resendError: string | null;
}) {
  // The field lets go while it's off (C3, C5), so no slot keeps its focus
  // edge; it takes the caret back after a wrong code (C4) or a failed check.
  useEffect(() => {
    if (!active) return;
    const field = document.getElementById(inputId);
    if (state === "checking" || state === "expired") {
      if (field && document.activeElement === field) field.blur();
    } else if (state === "wrong" || state === "failed") {
      field?.focus();
    }
  }, [active, state, inputId]);

  // C5: "Send a new code" once it can go.
  useEffect(() => {
    if (active && state === "expired" && resendReady) resendRef.current?.focus();
  }, [active, state, resendReady, resendRef]);

  // C6: the control that sent the new code is gone; the caret goes back to the slots.
  useEffect(() => {
    if (active && resentAt !== null) document.getElementById(inputId)?.focus();
  }, [active, resentAt, inputId]);

  // A new code that couldn't go out: back to "Send a new code" (or the field,
  // while it still counts down), never the page.
  useEffect(() => {
    if (!active || !resendError) return;
    (resendRef.current ?? document.getElementById(inputId))?.focus();
  }, [active, resendError, inputId, resendRef]);
}
