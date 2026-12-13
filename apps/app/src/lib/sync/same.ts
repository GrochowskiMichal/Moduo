// Equality the store's snapshot keeps identities by (moved out of store.ts).

import type { Truncation } from "../paged-select";

/** The same fields with the same values (a row re-landed unchanged). */
export function shallowSame(a: object, b: object): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    if (!Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) {
      return false;
    }
  }
  return true;
}

export function sameTruncations(a: readonly Truncation[], b: readonly Truncation[]): boolean {
  return (
    a.length === b.length &&
    a.every((t, i) => t.scope === b[i]?.scope && t.shown === b[i]?.shown && t.total === b[i]?.total)
  );
}

export function sameList<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
