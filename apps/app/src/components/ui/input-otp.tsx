import { OTPInput, OTPInputContext } from "input-otp";
import { MinusIcon } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * shadcn's InputOTP (input-otp): one real `<input>` laid over a row of slots,
 * so paste, the browser's one-time-code autofill and IME input all land in a
 * single field. Slots draw the field-shell surface (field-shell.ts) and the
 * same focus edge as a text field. Height comes from `--code-slot-h`.
 */
function InputOTP({
  className,
  containerClassName,
  ...props
}: React.ComponentProps<typeof OTPInput> & {
  containerClassName?: string;
}) {
  return (
    <OTPInput
      data-slot="input-otp"
      containerClassName={cn(
        "flex w-full items-center gap-2 has-disabled:opacity-50",
        containerClassName,
      )}
      className={cn("disabled:cursor-not-allowed", className)}
      {...props}
    />
  );
}

function InputOTPGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="input-otp-group"
      className={cn("flex min-w-0 flex-1 items-center gap-2", className)}
      {...props}
    />
  );
}

function InputOTPSlot({
  index,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  index: number;
}) {
  const context = React.useContext(OTPInputContext);
  const { char, hasFakeCaret, isActive } = context?.slots[index] ?? {};

  return (
    <div
      data-slot="input-otp-slot"
      data-active={isActive}
      className={cn(
        "relative flex h-(--code-slot-h) min-w-0 flex-1 items-center justify-center",
        "rounded-md border border-border bg-input font-mono text-xl text-foreground tabular-nums",
        "transition-[color,border-color,box-shadow] duration-(--motion-fade) ease-(--ease-out)",
        "data-[active=true]:border-ring/50",
        "data-invalid:border-destructive data-invalid:ring-2 data-invalid:ring-destructive/40",
        "data-[active=true]:data-invalid:border-destructive",
        className,
      )}
      {...props}
    >
      {char}
      {hasFakeCaret ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-5 w-px bg-foreground" />
        </div>
      ) : null}
    </div>
  );
}

function InputOTPSeparator({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="input-otp-separator"
      role="separator"
      className={cn("flex shrink-0 items-center text-muted-foreground", className)}
      {...props}
    >
      <MinusIcon className="size-icon-sm" aria-hidden />
    </div>
  );
}

export { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot };
