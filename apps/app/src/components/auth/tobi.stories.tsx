import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, within } from "storybook/test";

import type { WaitlistBumpResult } from "@/features/auth/waitlist-bump";

import { AuthScreen } from "./auth-card";
import { OnListStep } from "./tobi";
import { TOBI_MEMORY_KEY } from "./tobi-memory";

// S6 and Tobi's S6b–S6d of .design/auth-onboarding/prototypes/round-4.html.
// The bump answers from a stub, so nothing reaches the waitlist. Each story
// clears this device's memory of Tobi first, so S6b always opens with buttons.

type Args = { answer: WaitlistBumpResult; address: string };

const meta: Meta<Args> = {
  title: "Components/auth/tobi",
  parameters: { layout: "fullscreen" },
  args: { answer: "first", address: "tom@becker.studio" },
  argTypes: { answer: { control: "inline-radio", options: ["first", "already", "failed"] } },
  beforeEach: () => {
    window.localStorage.removeItem(TOBI_MEMORY_KEY);
  },
  render: ({ answer, address }) => (
    <AuthScreen>
      <OnListStep address={address} headingRef={null} bump={async () => answer} />
    </AuthScreen>
  ),
};

export default meta;
type Story = StoryObj<Args>;

async function openDog(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByRole("button", { name: "Look at Mike's dog" }));
  await expect(await canvas.findByRole("heading", { name: "This is Tobi" })).toBeVisible();
  return canvas;
}

/** S6: on the list, with the link to Mike's dog. */
export const S6OnTheList: Story = { name: "S6 On the list" };

/** S6b: Tobi, with two Good boy buttons. */
export const S6bTobi: Story = {
  name: "S6b Tobi",
  play: async ({ canvasElement }) => {
    const canvas = await openDog(canvasElement);
    await expect(canvas.getAllByRole("button", { name: "Good boy" })).toHaveLength(2);
  },
};

/** S6c: after Good boy, the line takes the buttons' place. */
export const S6cMovedUp: Story = {
  name: "S6c Moved up",
  play: async ({ canvasElement }) => {
    const canvas = await openDog(canvasElement);
    await userEvent.click(canvas.getAllByRole("button", { name: "Good boy" })[1] as HTMLElement);
    await expect(
      await canvas.findByText("Tobi moved you up 10 places on the waitlist."),
    ).toBeVisible();
  },
};

/** S6d: the address was already moved (another device, or a second visit). */
export const S6dAlready: Story = {
  name: "S6d Already moved",
  args: { answer: "already" },
  play: async ({ canvasElement }) => {
    const canvas = await openDog(canvasElement);
    await userEvent.click(canvas.getAllByRole("button", { name: "Good boy" })[0] as HTMLElement);
    await expect(
      await canvas.findByText("Tobi already moved you up. He's still a good boy."),
    ).toBeVisible();
  },
};

/** The ask failed: the buttons stay and read Try again. */
export const BumpFailed: Story = {
  name: "S6b Bump failed",
  args: { answer: "failed" },
  play: async ({ canvasElement }) => {
    const canvas = await openDog(canvasElement);
    await userEvent.click(canvas.getAllByRole("button", { name: "Good boy" })[1] as HTMLElement);
    await expect(await canvas.findAllByRole("button", { name: "Try again" })).toHaveLength(2);
  },
};
