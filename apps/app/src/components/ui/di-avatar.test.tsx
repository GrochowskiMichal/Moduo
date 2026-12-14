// CREW-3 (specs/anw-crew.md AC7, M1, M2): an agent draws its own face in its
// own colour; a removed or unknown agent falls back to its person's round
// "D.I." avatar in the person's colour.
import { describe, expect, it } from "@rstest/core";
import { render } from "@testing-library/react";

import { avatarHue, DiAvatar } from "./avatar";
import { DI_FACE_KEYS, DiFace } from "./di-face";

function root(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>("[data-slot='avatar']");
  if (!el) throw new Error("no avatar");
  return el;
}

describe("DiAvatar (face, colour, fallback)", () => {
  it("draws the agent's face in its stored colour", () => {
    const { container } = render(
      <DiAvatar name="Kestrel" personId="u-mike" agent={{ face: "f3", color: "teal" }} />,
    );
    const el = root(container);
    expect(el.getAttribute("data-label")).toBe("teal");
    expect(el.getAttribute("data-face")).toBe("f3");
    expect(el.querySelector("svg[data-di-face='f3']")).not.toBeNull();
    expect(el.textContent).not.toContain("D.I.");
    expect(el.hasAttribute("data-di")).toBe(false);
  });

  it("takes its person's colour when the agent has none", () => {
    const { container } = render(
      <DiAvatar name="Kestrel" personId="u-mike" agent={{ face: "f1", color: null }} />,
    );
    expect(root(container).getAttribute("data-label")).toBe(avatarHue("u-mike"));
  });

  it("an unknown agent draws the person-colour D.I. avatar", () => {
    const { container } = render(<DiAvatar name="Kestrel" personId="u-mike" agent={null} />);
    const el = root(container);
    expect(el.textContent).toBe("D.I.");
    expect(el.hasAttribute("data-di")).toBe(true);
    expect(el.getAttribute("data-label")).toBe(avatarHue("u-mike"));
    expect(el.querySelector("svg[data-di-face]")).toBeNull();
  });

  it("a face outside the set falls back too", () => {
    const { container } = render(
      <DiAvatar name="Kestrel" personId="u-mike" agent={{ face: "f99", color: "teal" }} />,
    );
    const el = root(container);
    expect(el.textContent).toBe("D.I.");
    expect(el.getAttribute("data-label")).toBe(avatarHue("u-mike"));
  });

  it("is decorative: the name sits beside it", () => {
    const { container } = render(
      <DiAvatar name="Kestrel" personId="u-mike" agent={{ face: "f2", color: "blue" }} />,
    );
    expect(root(container).getAttribute("aria-hidden")).toBe("true");
  });
});

describe("DiFace (twelve drawn faces)", () => {
  it("has f1 to f12, each drawn differently", () => {
    expect([...DI_FACE_KEYS]).toEqual(Array.from({ length: 12 }, (_, i) => `f${i + 1}`));
    const drawings = DI_FACE_KEYS.map((face) => {
      const { container, unmount } = render(<DiFace face={face} />);
      const svg = container.querySelector("svg");
      expect(svg?.getAttribute("aria-hidden")).toBe("true");
      const html = svg?.innerHTML ?? "";
      unmount();
      return html;
    });
    expect(new Set(drawings).size).toBe(12);
  });
});
