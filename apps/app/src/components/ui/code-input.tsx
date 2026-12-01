import { REGEXP_ONLY_DIGITS } from "input-otp";
import type * as React from "react";

import { cn } from "@/lib/utils";

import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "./input-otp";

/** The emailed sign-in code is six digits (Supabase Auth's OTP length). */
export const CODE_LENGTH = 6;

/**
 * The code inside pasted text: "482913", "482 913", "482-913" or a whole
 * sentence from the email ("Your code is 482 913."). The first run of six
 * digits wins, spaces and dashes between them allowed; otherwise the digits
 * there are, up to six.
 */
export function extractCode(text: string): string {
  const run = /\d(?:[\s-]*\d){5}/.exec(text);
  const digits = (run ? run[0] : text).replace(/\D/g, "");
  return digits.slice(0, CODE_LENGTH);
}

type CodeInputProps = {
  value: string;
  onChange: (value: string) => void;
  /** Runs once the sixth digit lands, and on Enter with six digits. */
  onComplete?: (code: string) => void;
  disabled?: boolean;
  /** A wrong code: the slots take the destructive edge. */
  invalid?: boolean;
  /** An expired code stays visible but quiet. */
  dimmed?: boolean;
  autoFocus?: boolean;
  id?: string;
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
};

/**
 * CodeInput — the six-slot sign-in code (AO-1, specs/auth-onboarding.md AC5).
 * One real field marked as a one-time code, so Safari's "From Mail"
 * suggestion, iOS's keyboard suggestion and paste fill all six slots at
 * once. Drawn 3–3 with a dash, the way the code email prints it.
 */
export function CodeInput({
  value,
  onChange,
  onComplete,
  disabled,
  invalid,
  dimmed,
  autoFocus,
  id,
  className,
  "aria-label": ariaLabel = "Sign-in code",
  "aria-describedby": ariaDescribedBy,
}: CodeInputProps) {
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && value.length === CODE_LENGTH) {
      event.preventDefault();
      onComplete?.(value);
    }
  };
  const slot = (index: number) => (
    <InputOTPSlot
      index={index}
      aria-invalid={invalid || undefined}
      className={cn(dimmed && "text-muted-foreground")}
    />
  );
  return (
    <InputOTP
      id={id}
      maxLength={CODE_LENGTH}
      pattern={REGEXP_ONLY_DIGITS}
      pasteTransformer={extractCode}
      value={value}
      onChange={onChange}
      onComplete={onComplete}
      onKeyDown={onKeyDown}
      disabled={disabled}
      autoFocus={autoFocus}
      autoComplete="one-time-code"
      inputMode="numeric"
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      aria-invalid={invalid || undefined}
      containerClassName={className}
    >
      <InputOTPGroup>
        {slot(0)}
        {slot(1)}
        {slot(2)}
      </InputOTPGroup>
      <InputOTPSeparator />
      <InputOTPGroup>
        {slot(3)}
        {slot(4)}
        {slot(5)}
      </InputOTPGroup>
    </InputOTP>
  );
}
