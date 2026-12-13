/**
 * What a new agent starts with (CREW-4, specs/anw-crew.md C4, §Product
 * behavior 2): a suggested name nobody in the workspace has, a face its person's
 * crew isn't using, and the next colour that's free. The person can change
 * each; the server holds the rules (names unique among live agents, 2 to 24
 * characters).
 */

import { DI_COLORS, DI_FACES, type DiColor, type DiFace } from "@contracts/vocabularies";

/** Short, pronounceable names, mostly birds: easy to @mention, unlike a person's. */
export const CREW_NAMES = [
  "Kestrel",
  "Wren",
  "Juno",
  "Atlas",
  "Pip",
  "Finch",
  "Lark",
  "Robin",
  "Heron",
  "Osprey",
  "Swift",
  "Merlin",
  "Tern",
  "Plover",
  "Ibis",
  "Kite",
  "Raven",
  "Sparrow",
  "Starling",
  "Linnet",
  "Avocet",
  "Dunlin",
  "Egret",
  "Puffin",
  "Nova",
  "Orion",
  "Sage",
  "Echo",
  "Fern",
  "Moss",
] as const;

type Random = () => number;

function pick<T>(items: readonly T[], random: Random): T | undefined {
  return items.length ? items[Math.floor(random() * items.length) % items.length] : undefined;
}

/** A suggested name no live agent in the workspace has (case-insensitive). */
export function suggestName(taken: readonly string[], random: Random = Math.random): string {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  const free = CREW_NAMES.filter((n) => !used.has(n.toLowerCase()));
  const name = pick(free, random);
  if (name) return name;
  // Every name taken: number the first one.
  for (let i = 2; ; i++) {
    const numbered = `${CREW_NAMES[0]} ${i}`;
    if (!used.has(numbered.toLowerCase())) return numbered;
  }
}

/** A random face the person's crew isn't using (any face once all are used). */
export function suggestFace(
  taken: readonly (DiFace | null | undefined)[],
  random: Random = Math.random,
): DiFace {
  const used = new Set(taken);
  const free = DI_FACES.filter((f) => !used.has(f));
  return pick(free.length ? free : DI_FACES, random) ?? DI_FACES[0];
}

/** The first colour the person's crew isn't using, in the hues' order. */
export function nextColor(taken: readonly (DiColor | null | undefined)[]): DiColor {
  const used = new Set(taken);
  return DI_COLORS.find((c) => !used.has(c)) ?? DI_COLORS[0];
}
