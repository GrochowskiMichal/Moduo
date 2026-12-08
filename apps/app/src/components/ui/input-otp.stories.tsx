import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";

import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "./input-otp";

// input-otp's props need children and a length, so the stories render their
// own harness instead of taking args.
const meta: Meta = {
  title: "Components/ui/input-otp",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof meta>;

function Four() {
  const [value, setValue] = useState("");
  return (
    <div className="w-64">
      <InputOTP maxLength={4} value={value} onChange={setValue} aria-label="Four digits">
        <InputOTPGroup>
          <InputOTPSlot index={0} />
          <InputOTPSlot index={1} />
        </InputOTPGroup>
        <InputOTPSeparator />
        <InputOTPGroup>
          <InputOTPSlot index={2} />
          <InputOTPSlot index={3} />
        </InputOTPGroup>
      </InputOTP>
    </div>
  );
}

/** The bare primitive; the sign-in code is CodeInput. */
export const Default: Story = { render: () => <Four /> };
