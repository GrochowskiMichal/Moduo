// AO-1 (specs/auth-onboarding.md AC1): the one card every signed-out and
// first-run screen sits on reads its corners and padding from tokens, and the
// context card and media derive theirs from the card's radius.

import { promises as fs } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

import { blocksWithSelectors, cssBlocks, declarations } from "../../styles/css-blocks";
import {
  AuthCard,
  AuthCardBody,
  AuthCardHeader,
  AuthCardMedia,
  AuthCardMediaBody,
  AuthStack,
  ContextCard,
} from "./auth-card";

afterEach(() => cleanup());

const tokensCss = () => fs.readFile(path.join(process.cwd(), "src/styles/tokens.css"), "utf8");

function slot(container: HTMLElement, name: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(`[data-slot="${name}"]`);
  if (!el) throw new Error(`no [data-slot="${name}"]`);
  return el;
}

describe("card, context card and media inset use the tokens", () => {
  it("draws the card on the Dialog's radius with the card padding and group gap", () => {
    const { container } = render(
      <AuthCard>
        <AuthCardHeader title="Sign in to Moduo" description="We'll email you a 6-digit code." />
        <AuthCardBody>body</AuthCardBody>
      </AuthCard>,
    );
    const card = slot(container, "auth-card");
    expect(card.className).toContain("rounded-xl");
    expect(card.className).toContain("p-(--pad-auth-card)");
    expect(card.className).toContain("gap-6");
    expect(card.className).toContain("w-(--auth-card-w)");
    expect(slot(container, "auth-card-header").className).toContain("gap-1.5");
    expect(slot(container, "auth-card-body").className).toContain("gap-3");
    screen.getByRole("heading", { name: "Sign in to Moduo" });
  });

  it("leads with the mark unless the step bar replaces it", () => {
    const withMark = render(<AuthCardHeader title="Sign in" />);
    expect(withMark.container.querySelector("svg")).not.toBeNull();
    cleanup();
    const withLead = render(
      <AuthCardHeader title="What should we call you?" mark={false} lead={<span>step bar</span>} />,
    );
    expect(withLead.container.querySelector("svg")).toBeNull();
    screen.getByText("step bar");
  });

  it("sizes the three widths from tokens", () => {
    const { container } = render(
      <>
        <AuthCard width="md" />
        <AuthCard width="lg" />
      </>,
    );
    const cards = container.querySelectorAll<HTMLElement>('[data-slot="auth-card"]');
    expect(cards[0].className).toContain("w-(--auth-card-w-md)");
    expect(cards[1].className).toContain("w-(--auth-card-w-lg)");
  });

  it("insets media by --inset-media with corners from --radius-media", () => {
    const { container } = render(
      <AuthCard media>
        <AuthCardMedia />
        <AuthCardMediaBody>text</AuthCardMediaBody>
      </AuthCard>,
    );
    const card = slot(container, "auth-card");
    expect(card.className).toContain("p-(--inset-media)");
    expect(card.className).not.toContain("p-(--pad-auth-card)");
    expect(slot(container, "auth-card-media").className).toContain("rounded-(--radius-media)");
    expect(slot(container, "auth-card-media-body").className).toContain("p-(--pad-media-body)");
  });

  it("gives the context card the card's corners and a concentric tile", () => {
    const { container } = render(
      <ContextCard tile="N" title="Northwind Studio" description="Invited by Jamie Ross" />,
    );
    const ctx = slot(container, "context-card");
    expect(ctx.className).toContain("rounded-xl");
    expect(ctx.className).toContain("p-(--pad-ctx)");
    expect(slot(container, "context-card-tile").className).toContain("rounded-(--radius-ctx-tile)");
    screen.getByText("Northwind Studio");
    screen.getByText("Invited by Jamie Ross");
  });

  it("hangs the context card above the main card, so the card keeps its place", () => {
    const { container } = render(
      <AuthStack context={<ContextCard tile="C" title="Claude wants to connect" />}>
        <AuthCard />
      </AuthStack>,
    );
    const stack = slot(container, "auth-stack");
    const ctx = slot(container, "context-card");
    const holder = ctx.parentElement as HTMLElement;
    expect(holder.className).toContain("absolute");
    expect(holder.className).toContain("bottom-full");
    // The main card is in normal flow, the stack's only in-flow child.
    expect(slot(container, "auth-card").parentElement).toBe(stack);
  });

  it("derives the inner radii from --radius-xl on every radius scope", async () => {
    const blocks = cssBlocks(await tokensCss());
    const [derived] = blocksWithSelectors(blocks, [":root", "[data-radius]"]);
    const decl = declarations(derived);
    expect(decl.get("--radius-media")).toBe("calc(var(--radius-xl) - var(--inset-media))");
    expect(decl.get("--radius-ctx-tile")).toBe("calc(var(--radius-xl) - var(--pad-ctx))");
    const globalCss = await fs.readFile(path.join(process.cwd(), "src/global.css"), "utf8");
    // The first-visit modal (AO-10) shares the rule.
    const [card] = blocksWithSelectors(cssBlocks(globalCss), [
      '[data-slot="auth-card"]',
      '[data-slot="first-visit"]',
    ]);
    expect(declarations(card).get("--ctrl-h")).toBe("var(--auth-ctrl-h)");
  });
});
