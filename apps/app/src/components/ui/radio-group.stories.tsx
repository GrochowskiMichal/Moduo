import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";

import { DiAvatar, PersonAvatar } from "./avatar";
import { Label } from "./label";
import { RadioGroup, RadioGroupItem, RadioGroupTile } from "./radio-group";

const meta: Meta<typeof RadioGroup> = {
  title: "Components/ui/radio-group",
  component: RadioGroup,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <RadioGroup defaultValue="dark">
      <div className="flex items-center gap-2">
        <RadioGroupItem id="theme-dark" value="dark" />
        <Label htmlFor="theme-dark">Dark</Label>
      </div>
      <div className="flex items-center gap-2">
        <RadioGroupItem id="theme-light" value="light" />
        <Label htmlFor="theme-light">Light</Label>
      </div>
      <div className="flex items-center gap-2">
        <RadioGroupItem id="theme-system" value="system" />
        <Label htmlFor="theme-system">System</Label>
      </div>
    </RadioGroup>
  ),
};

export const Disabled: Story = {
  render: () => (
    <RadioGroup defaultValue="soft" disabled>
      <div className="flex items-center gap-2">
        <RadioGroupItem id="r-sharp" value="sharp" />
        <Label htmlFor="r-sharp">Sharp</Label>
      </div>
      <div className="flex items-center gap-2">
        <RadioGroupItem id="r-soft" value="soft" />
        <Label htmlFor="r-soft">Soft</Label>
      </div>
      <div className="flex items-center gap-2">
        <RadioGroupItem id="r-round" value="round" />
        <Label htmlFor="r-round">Round</Label>
      </div>
    </RadioGroup>
  ),
};

const TILES = [
  { value: "solo", title: "Just me", line: "For yourself" },
  { value: "duo", title: "Two of us", line: "You and one more" },
  { value: "team", title: "A team", line: "Three or more" },
];

function TileGroup({ disabled = false }: { disabled?: boolean }) {
  const [value, setValue] = useState("team");
  return (
    <RadioGroup
      aria-label="Who's it for?"
      value={value}
      onValueChange={setValue}
      disabled={disabled}
      className="w-96 grid-cols-3 auto-rows-fr gap-2"
    >
      {TILES.map((t) => (
        <RadioGroupTile
          key={t.value}
          value={t.value}
          title={t.title}
          line={t.line}
          selected={value === t.value}
        />
      ))}
    </RadioGroup>
  );
}

/** Onboarding's tiles (O2): one height whatever wraps, the selected one tinted. */
export const Tiles: Story = { render: () => <TileGroup /> };

export const TilesDisabled: Story = { render: () => <TileGroup disabled /> };

function LeadingGroup() {
  const [value, setValue] = useState("wren");
  return (
    <RadioGroup aria-label="Acts as" value={value} onValueChange={setValue} className="w-96 gap-2">
      <RadioGroupTile
        value="me"
        title="Me"
        line="Changes show as you"
        leading={<PersonAvatar name="Mike Grochowski" id="u-mike" size="default" />}
        selected={value === "me"}
      />
      <RadioGroupTile
        value="wren"
        title="Wren"
        line="Pricing pages · Builder"
        leading={
          <DiAvatar
            name="Wren"
            personId="u-mike"
            agent={{ face: "f2", color: "teal" }}
            size="default"
          />
        }
        selected={value === "wren"}
      />
      <RadioGroupTile
        value="juno"
        title="Juno"
        line="Paused · Assistant"
        disabled
        leading={
          <DiAvatar
            name="Juno"
            personId="u-mike"
            agent={{ face: "f5", color: null }}
            size="default"
          />
        }
        selected={value === "juno"}
      />
    </RadioGroup>
  );
}

/** Acts as (CREW-5): a face or an avatar leads each tile; a paused agent is disabled. */
export const TilesWithLeading: Story = { render: () => <LeadingGroup /> };
