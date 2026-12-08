import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";

import { CodeInput } from "./code-input";

const meta: Meta<typeof CodeInput> = {
  title: "Components/ui/code-input",
  component: CodeInput,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof meta>;

function Controlled(props: {
  start?: string;
  invalid?: boolean;
  dimmed?: boolean;
  disabled?: boolean;
}) {
  const [value, setValue] = useState(props.start ?? "");
  return (
    <div className="w-88">
      <CodeInput
        value={value}
        onChange={setValue}
        invalid={props.invalid}
        dimmed={props.dimmed}
        disabled={props.disabled}
      />
    </div>
  );
}

/** Empty, waiting for the code (paste "482 913" to try it). */
export const Empty: Story = { render: () => <Controlled /> };

/** Part typed. */
export const Typing: Story = { render: () => <Controlled start="48" /> };

/** A wrong code (C4): the slots take the destructive edge. */
export const Invalid: Story = { render: () => <Controlled invalid /> };

/** An expired code (C5): kept, but quiet. */
export const Expired: Story = { render: () => <Controlled start="482913" dimmed disabled /> };
