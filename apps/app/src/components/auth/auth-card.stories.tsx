import type { Meta, StoryObj } from "@storybook/react";
import { Check } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { CodeInput } from "@/components/ui/code-input";
import { Input } from "@/components/ui/input";

import {
  AuthCard,
  AuthCardBody,
  AuthCardFooter,
  AuthCardHeader,
  AuthCardMedia,
  AuthCardMediaBody,
  AuthScreen,
  AuthStack,
  ContextCard,
} from "./auth-card";

// The frames these stories follow are in
// .design/auth-onboarding/prototypes/round-4.html (S1, S3, S6b, C1, I1).

const meta: Meta<typeof AuthCard> = {
  title: "Components/auth/auth-card",
  component: AuthCard,
  tags: ["autodocs"],
  parameters: { layout: "fullscreen" },
};

export default meta;
type Story = StoryObj<typeof meta>;

/** S1: the sign-in card. */
export const SignIn: Story = {
  render: () => (
    <AuthScreen>
      <AuthCard>
        <AuthCardHeader title="Sign in to Moduo" description="We'll email you a 6-digit code." />
        <AuthCardBody>
          <Input type="email" placeholder="you@example.com" aria-label="Email" />
          <Button>Continue</Button>
        </AuthCardBody>
      </AuthCard>
    </AuthScreen>
  ),
};

/** S3: a notice in a context card; the sign-in card keeps its place. */
export const WithContext: Story = {
  render: () => (
    <AuthScreen>
      <AuthStack
        context={
          <ContextCard
            tile={<Check className="size-icon-sm" />}
            title="Your address is confirmed"
            description="Enter it below to get your code."
          />
        }
      >
        <AuthCard>
          <AuthCardHeader title="Sign in to Moduo" description="We'll email you a 6-digit code." />
          <AuthCardBody>
            <Input type="email" placeholder="you@example.com" aria-label="Email" />
            <Button>Continue</Button>
          </AuthCardBody>
        </AuthCard>
      </AuthStack>
    </AuthScreen>
  ),
};

function CodeCard() {
  const [code, setCode] = useState("");
  return (
    <AuthCard>
      <AuthCardHeader
        title="Check your email"
        description={
          <>
            We sent a code to <b className="font-medium text-foreground">tom@becker.studio</b>.
          </>
        }
      />
      <AuthCardBody>
        <div className="flex flex-col gap-1.5">
          <CodeInput value={code} onChange={setCode} autoFocus aria-describedby="code-help" />
          <p id="code-help" className="text-xs text-muted-foreground">
            It works once, for 10 minutes.
          </p>
        </div>
        <Button variant="outline">Open Gmail</Button>
      </AuthCardBody>
      <AuthCardFooter>Send a new code in 0:42</AuthCardFooter>
    </AuthCard>
  );
}

/** C1: the code card. */
export const Code: Story = {
  render: () => (
    <AuthScreen>
      <CodeCard />
    </AuthScreen>
  ),
};

/** I2: the code card under an invite's context card. */
export const InviteCode: Story = {
  render: () => (
    <AuthScreen>
      <AuthStack
        context={
          <ContextCard tile="N" title="Northwind Studio" description="Invited by Jamie Ross" />
        }
      >
        <CodeCard />
      </AuthStack>
    </AuthScreen>
  ),
};

/** S6b: a media card. The photo sits 6 px inside, corners following the card's. */
export const Media: Story = {
  render: () => (
    <AuthScreen>
      <AuthCard media>
        <AuthCardMedia className="h-70" />
        <AuthCardMediaBody>
          <AuthCardHeader
            mark={false}
            title="This is Tobi"
            description="Mike's dog. He has a say in who gets in next."
          />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline">Good boy</Button>
            <Button>Good boy</Button>
          </div>
        </AuthCardMediaBody>
      </AuthCard>
    </AuthScreen>
  ),
};

/** The three widths: sign-in, onboarding, consent. */
export const Widths: Story = {
  render: () => (
    <AuthScreen className="gap-6">
      {(["sm", "md", "lg"] as const).map((width) => (
        <AuthCard key={width} width={width}>
          <AuthCardHeader mark={false} title={`width="${width}"`} />
        </AuthCard>
      ))}
    </AuthScreen>
  ),
};
