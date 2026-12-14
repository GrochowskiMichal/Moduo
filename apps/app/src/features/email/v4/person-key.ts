// Mail v4's device stores are kept per person (MV4-9): one localStorage key for each
// signed-in person, as `lib/analytics.ts` keys consent, so the next person to sign in on
// the same computer starts with none of the previous person's. With no one signed in a
// store reads nothing and writes nothing. Still on this device only, and not cleared on
// account deletion (specs/mail-v4.md, Engine and server lane).

/** The store's key for this person, or null with no one signed in. */
export function personKey(base: string, userId: string | null | undefined): string | null {
  return userId ? `${base}:${userId}` : null;
}

/** Drops the key everyone on the computer shared before MV4-9, without moving its
 *  contents into anyone's store. */
export function dropShared(base: string): void {
  try {
    window.localStorage.removeItem(base);
  } catch {
    /* storage disabled: nothing to drop */
  }
}

/** The person's stored JSON, or null (no person, nothing stored, storage off). */
export function readPerson(base: string, userId: string | null | undefined): unknown {
  dropShared(base);
  const key = personKey(base, userId);
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

/** Writes the person's JSON; nothing with no one signed in. */
export function writePerson(base: string, userId: string | null | undefined, value: unknown) {
  const key = personKey(base, userId);
  if (!key) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage disabled: nothing remembered */
  }
}
