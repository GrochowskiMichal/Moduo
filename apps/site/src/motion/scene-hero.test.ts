// The seam between the home hero and the interlock: the hero must be standing on screen when the
// scene's scroll starts, hold still while the mark grows over it, and give the screen back at
// the top. (As a section before the scene it had scrolled away a full screen earlier and the
// mark came out of nothing.)
import { describe, expect, it } from "@rstest/core";

import { sceneHero } from "./scene-hero";

/** The little of an element the driver touches. */
function el(height: number, children = 1) {
  const props = new Map<string, string>();
  const classes = new Set<string>();
  const style = new Proxy(
    {
      setProperty: (k: string, v: string) => void props.set(k, v),
      removeProperty: (k: string) => void props.delete(k),
    } as Record<string, unknown>,
    {
      get: (target, key: string) =>
        key in target ? target[key] : (props.get(key === "clipPath" ? "clip-path" : key) ?? ""),
      set: (_, key: string, value: string) => {
        props.set(key === "clipPath" ? "clip-path" : key, value);
        return true;
      },
    },
  );
  return {
    node: {
      offsetHeight: height,
      childElementCount: children,
      style,
      classList: {
        toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)),
        remove: (...cs: string[]) => cs.forEach((c) => classes.delete(c)),
      },
    } as unknown as HTMLElement,
    props,
    classes,
  };
}

describe("sceneHero", () => {
  it("starts the scene on the hero's own screen when the hero is one screen tall", () => {
    const hero = sceneHero(el(0).node, el(900).node, el(900).node, "header");
    expect(hero.lead()).toBe(0);
  });

  it("lets a hero taller than the screen scroll to its foot first", () => {
    const hero = sceneHero(el(0).node, el(943).node, el(844).node, "header");
    expect(hero.lead()).toBe(99);
  });

  it("holds the hero against the scroll while it fades, and inverts under the mark", () => {
    const scene = el(0);
    const slot = el(900);
    const hero = sceneHero(scene.node, slot.node, el(900).node, "header");
    hero.measure(64);
    hero.apply(0.6, 120, true);
    expect(slot.props.get("translate")).toBe("0 120.0px");
    expect(slot.props.get("--a")).toBe("0.600");
    expect(slot.props.get("visibility")).toBe("");
    expect(scene.classes.has("is-hero")).toBe(true);
    // One screen tall: nothing has run under the bar, so nothing is cut.
    expect(slot.props.get("clip-path") ?? "").toBe("");
  });

  it("lets go once the hero has gone, and takes it out of reach", () => {
    const scene = el(0);
    const slot = el(900);
    const hero = sceneHero(scene.node, slot.node, el(900).node, "header");
    hero.apply(0.6, 120, true);
    hero.apply(0, 400, false);
    expect(slot.props.get("translate")).toBe("0 0.0px");
    expect(slot.props.get("visibility")).toBe("hidden");
    expect(scene.classes.has("is-hero")).toBe(false);
  });

  it("gives the screen back at the top", () => {
    const scene = el(0);
    const slot = el(900);
    const hero = sceneHero(scene.node, slot.node, el(900).node, "header");
    hero.apply(0, 400, false);
    hero.apply(1, 0, false);
    expect(slot.props.get("translate")).toBe("0 0.0px");
    expect(slot.props.get("--a")).toBe("1.000");
    expect(slot.props.get("visibility")).toBe("");
  });

  it("cuts a scrolled hero at the bar's foot while the bar is clear", () => {
    const slot = el(943);
    const hero = sceneHero(el(0).node, slot.node, el(844).node, "header");
    hero.measure(64);
    hero.apply(1, 0, false);
    expect(slot.props.get("clip-path") ?? "").toBe("");
    hero.apply(0.9, 30, true);
    expect(slot.props.get("clip-path")).toBe("inset(163px 0 0 0)");
    hero.apply(1, 0, false);
    expect(slot.props.get("clip-path")).toBe("");
  });

  it("hides the screen's own marks while the scene has the app's, and cuts nothing", () => {
    const slot = el(943);
    const hero = sceneHero(el(0).node, slot.node, el(844).node, "app");
    hero.measure(0);
    hero.apply(1, 0, false);
    expect(slot.classes.has("is-lent")).toBe(false);
    hero.apply(0.9, 30, true);
    expect(slot.classes.has("is-lent")).toBe(true);
    expect(slot.props.get("clip-path") ?? "").toBe("");
    hero.apply(1, 0, false);
    expect(slot.classes.has("is-lent")).toBe(false);
  });

  it("holds nothing in an empty slot", () => {
    const slot = el(900, 0);
    const hero = sceneHero(el(0).node, slot.node, el(900).node, "header");
    hero.apply(0.5, 80, true);
    expect(slot.props.has("translate")).toBe(false);
  });
});
