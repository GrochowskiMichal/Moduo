/**
 * An agent's drawn face (CREW-3, specs/anw-crew.md M1): twelve simple faces of
 * our own, keyed f1 to f12 as `DI_FACES` in contracts. Lines and dots in the
 * current colour only, so the avatar's `[data-label]` hue (tokens.css §13b)
 * colours the circle behind it and no value lives here. Decorative: the name
 * beside it says who. Kept as compact data (it ships in the first load).
 */

import { DI_FACES, type DiFace as DiFaceKey } from "@contracts/vocabularies";

import { cn } from "@/lib/utils";

/** The face set, in the order a picker steps through it. */
export const DI_FACE_KEYS = DI_FACES;

// A face is strokes (SVG path data, on a 24-unit grid: eyes on y 10, the
// mouth near y 15) plus filled dots "cx cy r".
type Face = { lines: string; dots?: string[] };

const SMILE = "M8.5 14.5Q12 17.5 15.5 14.5";
const EYES = ["8.5 10 1.25", "15.5 10 1.25"];

const FACES: Record<DiFaceKey, Face> = {
  // Dot eyes, a smile.
  f1: { lines: SMILE, dots: EYES },
  // Dot eyes, a level mouth.
  f2: { lines: "M9 15.5H15", dots: EYES },
  // Laughing eyes, a smile.
  f3: { lines: `M6.75 10.75Q8.5 8.25 10.25 10.75M13.75 10.75Q15.5 8.25 17.25 10.75${SMILE}` },
  // Ring eyes, a small round mouth.
  f4: {
    lines:
      "M6.6 10a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0M13.6 10a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0M10.75 15.75a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0-2.5 0",
  },
  // Sleepy eyes, a slight smile.
  f5: { lines: "M6.75 10.25H10.25M13.75 10.25H17.25M9.75 15Q12 16.5 14.25 15" },
  // A wink, a wide grin.
  f6: { lines: "M13.75 10.5Q15.5 8.75 17.25 10.5M8 14H16Q12 19 8 14Z", dots: ["8.5 10 1.25"] },
  // Round glasses, a smile.
  f7: {
    lines: `M6 10a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M13 10a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M11 10H13${SMILE}`,
    dots: ["8.5 10 0.8", "15.5 10 0.8"],
  },
  // An antenna, dot eyes, a level mouth.
  f8: { lines: "M12 6.25V3.75M9.5 15.5H14.5", dots: ["12 3 1", "8.5 10.5 1.25", "15.5 10.5 1.25"] },
  // Raised brows, dot eyes, a smile.
  f9: { lines: `M6.75 7.25L10 6.5M14 6.5L17.25 7.25${SMILE}`, dots: EYES },
  // Freckles under dot eyes, a smile.
  f10: {
    lines: "M9.5 15Q12 17 14.5 15",
    dots: [
      "8.5 9.5 1.25",
      "15.5 9.5 1.25",
      "6.5 12.5 0.6",
      "8 13 0.6",
      "16 13 0.6",
      "17.5 12.5 0.6",
    ],
  },
  // A visor across the eyes, a small smile.
  f11: {
    lines:
      "M7.5 8.25H16.5a1.75 1.75 0 0 1 0 3.5H7.5a1.75 1.75 0 0 1 0-3.5ZM10 15.25Q12 16.5 14 15.25",
  },
  // Tall eyes, a zigzag mouth.
  f12: {
    lines: "M8.5 8.75V11.25M15.5 8.75V11.25M8.5 15.5L10.25 14.5L12 15.5L13.75 14.5L15.5 15.5",
  },
};

export function DiFace({ face, className }: { face: DiFaceKey; className?: string }) {
  const { lines, dots = [] } = FACES[face];
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-di-face={face}
      className={cn("size-full shrink-0", className)}
    >
      <path d={lines} />
      {dots.map((d) => {
        const [cx, cy, r] = d.split(" ");
        return <circle key={d} cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />;
      })}
    </svg>
  );
}
