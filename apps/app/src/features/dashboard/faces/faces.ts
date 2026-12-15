// HW-40 — the face system (specs/home-widgets.md AC15, H49 b, H50 b, H75 a).
// Clock (HW-40), Weather (HW-41) and Countdown (HW-42) are faces: the face is
// the widget, so they have no title row, and each offers its faces, the app
// font plus eight face fonts, and three weights, Light by default.
//
// Pure (no React): the catalog, tests and bodies all read it.
//
// The API, for a face widget's block
//   FACES[kind]                 the faces a kind offers, the default first.
//                               HW-41 / HW-42 fill in weather and countdown.
//   FACE_FONTS, FACE_WEIGHTS    the fonts (app first) and Light, Regular, Bold.
//   readFaceSettings(kind, config) → { face, font, weight }, defaults filled
//                               in, unknown values dropped.
//   faceSettingsPatch({ face?, font?, weight? })  the config patch for
//                               `updateConfig` (keys face, faceFont, faceWeight).
//   faceTextProps(font, weight) data attributes for an element drawn in the
//                               face's font: styles/faces.css gives the family,
//                               weight, tracking and italic (no inline styles).
//   isFaceKind(kind)            the catalog marks these `face: true`.
//
// The React half (face-tile.tsx, face-fonts.ts, face-picker.tsx, day-band.tsx):
//   <FaceTile mono?>            a face's tile: padding, never a title row.
//   useFaceRoom()               the room inside it, px.
//   useFaceFont(font)           loads the font lazily; a stamp that changes when
//                               it arrives (face-fonts.ts, assumption 7).
//   useFaceWidths(...)          measures texts at the five display steps in the
//                               face's font, again once the font loads.
//   <FaceDigits>                a big number in the face's font at one step.
//   <FacePicker kind>           the settings: face thumbnails, font, weight.
//   <DayBand>                   a day's light as a band, now as a line (H32 b).
//   solar.ts                    sunrise and sunset from bundled zone coordinates.

export const FACE_KINDS = ["clock", "weather", "countdown"] as const;
export type FaceKind = (typeof FACE_KINDS)[number];

export interface FaceOption {
  key: string;
  label: string;
}

/** Each face widget's faces, the default first (studio-group4.js `FACES`). */
export const FACES: Record<FaceKind, readonly FaceOption[]> = {
  clock: [
    { key: "numerals", label: "Numerals" },
    { key: "dial", label: "Dial" },
    { key: "day", label: "Day" },
    { key: "world", label: "World" },
  ],
  weather: [
    { key: "number", label: "Number" },
    { key: "sky", label: "Sky" },
    { key: "chart", label: "Chart" },
  ],
  countdown: [
    { key: "number", label: "Number" },
    { key: "days", label: "Days" },
    { key: "ring", label: "Ring" },
    { key: "since", label: "Since" },
  ],
};

export const FACE_FONT_KEYS = [
  "app",
  "geist",
  "fraunces",
  "shoulders",
  "nunito",
  "mono",
  "bodoni",
  "space",
  "unbounded",
] as const;
export type FaceFontKey = (typeof FACE_FONT_KEYS)[number];

export const FACE_WEIGHTS = ["light", "regular", "bold"] as const;
export type FaceWeight = (typeof FACE_WEIGHTS)[number];

export const FACE_WEIGHT_LABELS: Record<FaceWeight, string> = {
  light: "Light",
  regular: "Regular",
  bold: "Bold",
};

export interface FaceFont {
  key: FaceFontKey;
  /** As the picker lists it. */
  name: string;
  italic: boolean;
  /** The CSS weight of Light, Regular and Bold (tokens.css `[data-face-font]`). */
  weights: Record<FaceWeight, number>;
}

/**
 * The app font, then H49's eight (studio-group4.js `FACEF`). Bodoni Moda ships
 * from 400, so its Light is 400. tokens.css carries the same numbers.
 */
export const FACE_FONTS: readonly FaceFont[] = [
  { key: "app", name: "App font", italic: false, weights: { light: 250, regular: 400, bold: 700 } },
  { key: "geist", name: "Geist", italic: false, weights: { light: 250, regular: 400, bold: 700 } },
  {
    key: "fraunces",
    name: "Fraunces italic",
    italic: true,
    weights: { light: 300, regular: 400, bold: 700 },
  },
  {
    key: "shoulders",
    name: "Big Shoulders",
    italic: false,
    weights: { light: 300, regular: 400, bold: 700 },
  },
  {
    key: "nunito",
    name: "Nunito",
    italic: false,
    weights: { light: 300, regular: 400, bold: 700 },
  },
  {
    key: "mono",
    name: "Geist Mono",
    italic: false,
    weights: { light: 300, regular: 400, bold: 700 },
  },
  {
    key: "bodoni",
    name: "Bodoni Moda",
    italic: false,
    weights: { light: 400, regular: 500, bold: 700 },
  },
  {
    key: "space",
    name: "Space Grotesk",
    italic: false,
    weights: { light: 300, regular: 400, bold: 700 },
  },
  {
    key: "unbounded",
    name: "Unbounded",
    italic: false,
    weights: { light: 250, regular: 400, bold: 700 },
  },
];

export const DEFAULT_FACE_FONT: FaceFontKey = "app";
/** H50 b: Light by default. */
export const DEFAULT_FACE_WEIGHT: FaceWeight = "light";

export interface FaceSettings {
  face: string;
  font: FaceFontKey;
  weight: FaceWeight;
}

export function isFaceKind(kind: string): kind is FaceKind {
  return (FACE_KINDS as readonly string[]).includes(kind);
}

export function faceFont(key: FaceFontKey): FaceFont {
  return FACE_FONTS.find((f) => f.key === key) ?? FACE_FONTS[0];
}

function isFontKey(v: unknown): v is FaceFontKey {
  return typeof v === "string" && (FACE_FONT_KEYS as readonly string[]).includes(v);
}

function isWeight(v: unknown): v is FaceWeight {
  return typeof v === "string" && (FACE_WEIGHTS as readonly string[]).includes(v);
}

/** A widget's face, font and weight from its config, defaults filled in. */
export function readFaceSettings(kind: FaceKind, config: Record<string, unknown>): FaceSettings {
  const faces = FACES[kind];
  const face = faces.some((f) => f.key === config.face) ? String(config.face) : faces[0].key;
  return {
    face,
    font: isFontKey(config.faceFont) ? config.faceFont : DEFAULT_FACE_FONT,
    weight: isWeight(config.faceWeight) ? config.faceWeight : DEFAULT_FACE_WEIGHT,
  };
}

/** The config patch that sets some of a face's settings (for `updateConfig`). */
export function faceSettingsPatch(patch: Partial<FaceSettings>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (patch.face !== undefined) out.face = patch.face;
  if (patch.font !== undefined) out.faceFont = patch.font;
  if (patch.weight !== undefined) out.faceWeight = patch.weight;
  return out;
}

export interface FaceTextProps {
  "data-face-font": FaceFontKey;
  "data-face-weight": FaceWeight;
}

/** Spread on an element drawn in the face's font (tokens.css `[data-face-font]`). */
export function faceTextProps(font: FaceFontKey, weight: FaceWeight): FaceTextProps {
  return { "data-face-font": font, "data-face-weight": weight };
}
