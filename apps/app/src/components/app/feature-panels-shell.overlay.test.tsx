// MV4-2a (Mail v4 call 46 a, spec §8 "Narrow window"): `rightOverlayBelow` hides the
// right card below that width; the bar's toggle shows it over the centre card
// instead of beside it, and widening restores the person's setting, across reloads
// too. Without the prop nothing changes. jsdom has no layout, so these pin which
// card renders where (`data-rail-mode`), not pixels.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";
import { type ReactNode, useEffect } from "react";

import {
  dispatchLayoutPanelsApply,
  type FeaturePanelState,
  LAYOUT_PANELS_SET_EVENT,
  type LayoutPanelsApplyDetail,
  readFeaturePanelState,
  readPanelsMap,
  writePanelsMap,
} from "../../features/layout/panel-events";
import { FeaturePanelsShell } from "./feature-panels-shell";

const WIDE_KEY = "moduo:panels-right-wide:v1:email";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});

// The app chrome's part, as app-chrome.tsx does it: a SET is stored, then applied.
function onSet(event: Event) {
  const detail = (event as CustomEvent<LayoutPanelsApplyDetail>).detail;
  writePanelsMap({
    ...readPanelsMap(),
    [detail.feature]: { left: detail.left, right: detail.right },
  });
  dispatchLayoutPanelsApply(detail);
}

let width = 1440;
function setWidth(w: number) {
  width = w;
  Object.defineProperty(window, "innerWidth", { configurable: true, get: () => width });
}

function resize(w: number) {
  act(() => {
    setWidth(w);
    window.dispatchEvent(new Event("resize"));
  });
}

function stored(state: FeaturePanelState) {
  writePanelsMap({ ...readPanelsMap(), email: state });
}

/** The bottom bar's right toggle: flips the stored setting, as the chrome does. */
function toggleRight() {
  const cur = readFeaturePanelState("email");
  act(() => {
    window.dispatchEvent(
      new CustomEvent(LAYOUT_PANELS_SET_EVENT, {
        detail: { feature: "email", left: cur.left, right: !cur.right },
      }),
    );
  });
}

/** Past the shell's first change, which waits a turn for the chrome to listen. */
const settle = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

function mount(props: { rightOverlayBelow?: number } = { rightOverlayBelow: 1200 }) {
  return render(
    <FeaturePanelsShell
      feature="email"
      left={<div>places</div>}
      center={<div>reader</div>}
      right={<div>contact</div>}
      {...props}
    />,
  );
}

const right = () => document.querySelector<HTMLElement>('aside[data-side="right"]');
const left = () => document.querySelector<HTMLElement>('aside[data-side="left"]');

beforeEach(() => {
  window.localStorage.clear();
  setWidth(1440);
});
afterEach(() => {
  cleanup();
  window.removeEventListener(LAYOUT_PANELS_SET_EVENT, onSet);
  window.localStorage.clear();
});

describe("rightOverlayBelow", () => {
  beforeEach(() => window.addEventListener(LAYOUT_PANELS_SET_EVENT, onSet));

  it("keeps the right card beside the centre at 1200 px and wider", async () => {
    stored({ left: true, right: true });
    setWidth(1200);
    mount();
    await settle();
    expect(right()?.dataset.railMode).toBe("full");
    expect(left()?.dataset.railMode).toBe("full");
  });

  it("hides the right card below 1200 px, keeps the left, and keeps the setting", async () => {
    stored({ left: true, right: true });
    setWidth(1100);
    mount();
    await settle();
    expect(right()).toBeNull();
    expect(left()?.dataset.railMode).toBe("full");
    // The bar's toggle reads "Expand right panel"; the wide setting waits in storage.
    expect(readFeaturePanelState("email").right).toBe(false);
    expect(window.localStorage.getItem(WIDE_KEY)).toBe("1");
  });

  it("the bar's toggle shows it over the centre, and toggles it away again", async () => {
    stored({ left: true, right: true });
    setWidth(1100);
    mount();
    await settle();
    toggleRight();
    const card = right();
    expect(card?.dataset.railMode).toBe("overlay");
    expect(card?.textContent).toBe("contact");
    // Over the centre, not in the panel group beside it.
    expect(card?.closest('[data-slot="resizable-panel-group"]')).toBeNull();
    expect(document.querySelector('[data-slot="resizable-panel-group"]')).toBeTruthy();
    toggleRight();
    expect(right()).toBeNull();
  });

  it("restores the person's setting when the window widens", async () => {
    stored({ left: true, right: true });
    mount();
    await settle();
    expect(right()?.dataset.railMode).toBe("full");
    resize(1100);
    expect(right()).toBeNull();
    resize(1440);
    expect(right()?.dataset.railMode).toBe("full");
    expect(window.localStorage.getItem(WIDE_KEY)).toBeNull();
  });

  it("restores a hidden setting too, even after the overlay was opened", async () => {
    stored({ left: true, right: false });
    mount();
    await settle();
    resize(1100);
    toggleRight();
    expect(right()?.dataset.railMode).toBe("overlay");
    resize(1440);
    expect(right()).toBeNull();
    expect(readFeaturePanelState("email").right).toBe(false);
  });

  it("shrinking while it shows hides it; it never opens on its own", async () => {
    stored({ left: true, right: true });
    mount();
    await settle();
    resize(1100);
    expect(right()).toBeNull();
    resize(1150);
    expect(right()).toBeNull();
  });

  it("keeps the setting across a reload while narrow", async () => {
    stored({ left: true, right: true });
    setWidth(1100);
    const first = mount();
    await settle();
    first.unmount();
    // The stored panels now say hidden; the wide setting is what comes back.
    expect(readFeaturePanelState("email").right).toBe(false);
    mount();
    await settle();
    expect(right()).toBeNull();
    resize(1440);
    expect(right()?.dataset.railMode).toBe("full");
  });

  it("brings the setting back when it opens wide after a narrow session", async () => {
    stored({ left: true, right: false });
    window.localStorage.setItem(WIDE_KEY, "1");
    mount();
    await settle();
    expect(right()?.dataset.railMode).toBe("full");
    expect(window.localStorage.getItem(WIDE_KEY)).toBeNull();
  });

  it("still uses the sheets below 900 px, and returns the setting above 1200", async () => {
    stored({ left: true, right: true });
    mount();
    await settle();
    resize(1100);
    resize(800);
    expect(left()).toBeNull();
    expect(right()).toBeNull();
    expect(readFeaturePanelState("email")).toEqual({ left: false, right: false });
    resize(1440);
    expect(readFeaturePanelState("email")).toEqual({ left: true, right: true });
  });
});

describe("without rightOverlayBelow (every other module)", () => {
  it("keeps the right card beside the centre between 900 and 1200 px", async () => {
    stored({ left: true, right: true });
    setWidth(1100);
    mount({});
    await settle();
    expect(right()?.dataset.railMode).toBe("full");
    expect(readFeaturePanelState("email").right).toBe(true);
    expect(window.localStorage.getItem(WIDE_KEY)).toBeNull();
  });
});

// The real chrome listens from its own effect, which runs after a child's: a cold load
// at /email mounts both in one commit, so the shell's first change must wait for it.
function ChromeLike({ children }: { children: ReactNode }) {
  useEffect(() => {
    window.addEventListener(LAYOUT_PANELS_SET_EVENT, onSet);
    return () => window.removeEventListener(LAYOUT_PANELS_SET_EVENT, onSet);
  }, []);
  return <>{children}</>;
}

function mountInChrome() {
  return render(
    <ChromeLike>
      <FeaturePanelsShell
        feature="email"
        left={<div>places</div>}
        center={<div>reader</div>}
        right={<div>contact</div>}
        rightOverlayBelow={1200}
      />
    </ChromeLike>,
  );
}

describe("mounted with the app chrome in one commit", () => {
  it("still hides the right card when it opens narrow", async () => {
    stored({ left: true, right: true });
    setWidth(1100);
    mountInChrome();
    await settle();
    expect(readFeaturePanelState("email").right).toBe(false);
    expect(right()).toBeNull();
    expect(window.localStorage.getItem(WIDE_KEY)).toBe("1");
  });

  it("still brings a saved setting back when it opens wide", async () => {
    stored({ left: true, right: false });
    window.localStorage.setItem(WIDE_KEY, "1");
    mountInChrome();
    await settle();
    expect(readFeaturePanelState("email").right).toBe(true);
    expect(right()?.dataset.railMode).toBe("full");
    expect(window.localStorage.getItem(WIDE_KEY)).toBeNull();
  });
});
