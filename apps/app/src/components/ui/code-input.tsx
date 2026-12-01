import { REGEXP_ONLY_DIGITS } from "input-otp";
import * as React from "react";

import { cn } from "@/lib/utils";

import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "./input-otp";

/** The emailed sign-in code is six digits (Supabase Auth's OTP length). */
export const CODE_LENGTH = 6;

/**
 * A number as text: digit runs joined by single spaces or dashes ("482 913",
 * "2026-12-01", "+48 600 700 800").
 */
const NUMBER_IN_TEXT = /\d+(?:[ -]\d+)*/g;

/**
 * The code inside pasted text: "482913", "482 913", "482-913" or a whole
 * sentence from the email ("Your code is 482 913."). Each number in the text
 * is read whole, so a date or a phone number never lends its digits: the
 * first number of exactly six digits is the code. Text with no such number
 * keeps its digits only when it is nothing but digits, spaces and dashes (a
 * partial code); anything else pastes nothing.
 */
export function extractCode(text: string): string {
  for (const match of text.matchAll(NUMBER_IN_TEXT)) {
    const digits = match[0].replace(/\D/g, "");
    if (digits.length === CODE_LENGTH) return digits;
  }
  const trimmed = text.trim();
  if (/^[\d\s-]+$/.test(trimmed)) return trimmed.replace(/\D/g, "").slice(0, CODE_LENGTH);
  return "";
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
  // The sixth digit already submits; Enter submits only a code that hasn't
  // gone yet, so a habitual Enter never sends it twice. A code counts as gone
  // until the value changes or the caller re-enables the field after a check
  // (disabled → enabled), so Enter can retry a check that failed to send.
  const submitted = React.useRef<string | null>(null);
  const wasDisabled = React.useRef(disabled);
  React.useEffect(() => {
    if (wasDisabled.current && !disabled) submitted.current = null;
    wasDisabled.current = disabled;
  }, [disabled]);
  // The caller clearing the field (a wrong code) lets the same code go again.
  React.useEffect(() => {
    if (value !== submitted.current) submitted.current = null;
  }, [value]);
  const complete = (code: string) => {
    if (submitted.current === code) return;
    submitted.current = code;
    onComplete?.(code);
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || !onComplete || value.length !== CODE_LENGTH) return;
    event.preventDefault();
    if (submitted.current !== value) complete(value);
  };
  const change = (next: string) => {
    if (next !== submitted.current) submitted.current = null;
    onChange(next);
  };
  // input-otp inserts a paste at the caret and cuts to six digits, so "48" +
  // "482 913" would read 484829. A pasted whole code replaces the field
  // instead (this runs after the library's own paste handling).
  const onPaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const code = extractCode(event.clipboardData.getData("text/plain"));
    if (code.length !== CODE_LENGTH) return;
    change(code);
    complete(code);
  };
  const slot = (index: number) => (
    <InputOTPSlot
      index={index}
      data-invalid={invalid || undefined}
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
      onChange={change}
      onComplete={complete}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      pushPasswordManagerStrategy="none"
      disabled={disabled}
      autoFocus={autoFocus}
      autoComplete="one-time-code"
      inputMode="numeric"
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      aria-invalid={invalid || undefined}
      containerClassName={className}
    >
      <InputOTPGroup aria-hidden>
        {slot(0)}
        {slot(1)}
        {slot(2)}
      </InputOTPGroup>
      <InputOTPSeparator aria-hidden role="presentation" />
      <InputOTPGroup aria-hidden>
        {slot(3)}
        {slot(4)}
        {slot(5)}
      </InputOTPGroup>
    </InputOTP>
  );
}
