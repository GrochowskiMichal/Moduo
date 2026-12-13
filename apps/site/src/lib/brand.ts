// The logo artwork, read from files at build time so the site never retypes it (brand decision 18).
// The site draws the Claude mark (scripts/claude-mark.ts writes these two files), the drawing
// Oudom 1.4 cuts its corners from; the app keeps brand/exports until the masters are redrawn.
// To follow the masters again, import brand/exports/svg/{lockup,mark}-current.svg here.
import lockupSvg from "../assets/brand/lockup.svg?raw";
import markSvg from "../assets/brand/mark.svg?raw";

const paths = (svg: string) => [...svg.matchAll(/\sd="([^"]+)"/g)].map((m) => m[1]);
const viewBox = (svg: string) => /viewBox="([^"]+)"/.exec(svg)?.[1] ?? "0 0 1000 1000";

const [lockupMark, lockupWord] = paths(lockupSvg);

export const LOCKUP = {
  viewBox: viewBox(lockupSvg),
  mark: lockupMark,
  word: lockupWord,
};

export const MARK = {
  viewBox: viewBox(markSvg),
  /** The artwork's own bounds inside its 1000 box (measured), for a mark set beside type. */
  tight: "140 230 720 540",
  d: paths(markSvg)[0],
};
