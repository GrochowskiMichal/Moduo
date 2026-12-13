import type { Meta, StoryObj } from "@storybook/react";

import { DiAvatar } from "./avatar";
import { DI_FACE_KEYS, DiFace } from "./di-face";

const meta: Meta<typeof DiFace> = {
  title: "Components/ui/di-face",
  component: DiFace,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof meta>;

const HUES = ["blue", "green", "amber", "violet", "teal", "pink"] as const;

/** The twelve faces (CREW-3, M1), each on one of the six avatar hues (M2). */
export const AllFaces: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      {(["icon", "sm", "default", "lg"] as const).map((size) => (
        <div key={size} className="flex items-center gap-2">
          {DI_FACE_KEYS.map((face, i) => (
            <DiAvatar
              key={face}
              name="Kestrel"
              personId="u-mike"
              agent={{ face, color: HUES[i % HUES.length] }}
              size={size}
            />
          ))}
        </div>
      ))}
    </div>
  ),
};

/** A removed or unknown agent: its person's round "D.I." avatar. */
export const Fallback: Story = {
  render: () => (
    <div className="flex items-center gap-2 font-sans text-sm text-foreground">
      <DiAvatar name="Kestrel" personId="u-mike" agent={null} />
      Kestrel
    </div>
  ),
};
