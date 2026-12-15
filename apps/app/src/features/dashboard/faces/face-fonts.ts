// HW-40 — the face fonts load on demand (spec assumption 7): each font's CSS
// (styles/face-fonts/<font>.css, its latin and latin-ext @font-face rules) is
// an async chunk fetched the first time a face draws in it, then every weight
// the face uses is loaded before the face measures again. Nothing here is on
// first load, and nothing comes from a CDN (offline desktop, privacy).

import { useEffect, useState } from "react";

import { FACE_FONTS, type FaceFontKey } from "./faces";

type FontFile =
  "geist" | "mono" | "fraunces" | "shoulders" | "nunito" | "bodoni" | "space" | "unbounded";

const CSS: Record<FontFile, () => Promise<unknown>> = {
  geist: () => import("../../../styles/face-fonts/geist.css"),
  mono: () => import("../../../styles/face-fonts/mono.css"),
  fraunces: () => import("../../../styles/face-fonts/fraunces.css"),
  shoulders: () => import("../../../styles/face-fonts/shoulders.css"),
  nunito: () => import("../../../styles/face-fonts/nunito.css"),
  bodoni: () => import("../../../styles/face-fonts/bodoni.css"),
  space: () => import("../../../styles/face-fonts/space.css"),
  unbounded: () => import("../../../styles/face-fonts/unbounded.css"),
};

/** The family each file registers (fontsource's "… Variable" names). */
const FAMILY: Record<FontFile, string> = {
  geist: "Geist Variable",
  mono: "Geist Mono Variable",
  fraunces: "Fraunces Variable",
  shoulders: "Big Shoulders Display Variable",
  nunito: "Nunito Variable",
  bodoni: "Bodoni Moda Variable",
  space: "Space Grotesk Variable",
  unbounded: "Unbounded Variable",
};

/**
 * The file a face font needs. The app font's Light is a true Light only from
 * Geist's (or Geist Mono's) variable file, so the app face loads the one the
 * person's font is; other app fonts draw Light at their lightest.
 */
function fileFor(font: FaceFontKey): FontFile | null {
  if (font !== "app") return font;
  const appFont = typeof document !== "undefined" ? document.documentElement.dataset.font : "";
  if (!appFont || appFont === "geist") return "geist";
  if (appFont === "mono") return "mono";
  return null;
}

/** Digits, the colon and the degree sign: what faces draw large. */
const SAMPLE = "0123456789:°";

const loading = new Map<FontFile, Promise<void>>();

/** Load a face font: its CSS, then each of its three weights. Resolves when ready (never rejects). */
export function loadFaceFont(font: FaceFontKey): Promise<void> {
  const file = fileFor(font);
  if (!file) return Promise.resolve();
  let p = loading.get(file);
  if (!p) {
    const def = FACE_FONTS.find((f) => f.key === font) ?? FACE_FONTS[0];
    const style = def.italic ? "italic " : "";
    p = CSS[file]()
      .then(() => {
        const fonts = typeof document !== "undefined" ? document.fonts : undefined;
        if (!fonts?.load) return;
        return Promise.all(
          Object.values(def.weights).map((w) =>
            fonts.load(`${style}${w} 48px "${FAMILY[file]}"`, SAMPLE),
          ),
        ).then(() => undefined);
      })
      .catch(() => {
        // Offline before the chunk ever loaded: the fallback draws; try again next time.
        loading.delete(file);
      });
    loading.set(file, p);
  }
  return p;
}

/** Every face font, for stories and the fit check (they measure real glyphs). */
export function loadAllFaceFonts(): Promise<void> {
  return Promise.all(FACE_FONTS.map((f) => loadFaceFont(f.key))).then(() => undefined);
}

/**
 * Loads the face's font when it first draws. Returns a stamp that changes
 * once the font is ready, for measures to run again.
 */
export function useFaceFont(font: FaceFontKey): number {
  const [stamp, setStamp] = useState(0);
  useEffect(() => {
    let live = true;
    void loadFaceFont(font).then(() => {
      if (live) setStamp((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [font]);
  return stamp;
}
