// Which addresses this device already asked Tobi about (AO-8, S6d "on a later
// visit"). AO-S3 has no read-only "was I bumped" call on purpose (it would let
// anyone probe the waitlist quietly), so S6d before a press comes from here.
//
// Only a digest of the address is kept, never the address itself: a signed-out
// device shouldn't hold a readable list of waitlisted emails. Storage can be
// missing or full; every path fails quiet and means "not here".

export const TOBI_MEMORY_KEY = "moduo:auth:tobi-bumped";
/** A few addresses at most; the oldest drops off. */
const KEEP = 20;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

async function digest(email: string): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const bytes = new TextEncoder().encode(`moduo-tobi:${email.trim().toLowerCase()}`);
    const hash = new Uint8Array(await subtle.digest("SHA-256", bytes));
    return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

function read(): string[] {
  try {
    const raw = storage()?.getItem(TOBI_MEMORY_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export async function wasBumpedHere(email: string): Promise<boolean> {
  const id = await digest(email);
  return id !== null && read().includes(id);
}

export async function rememberTobiBump(email: string): Promise<void> {
  const id = await digest(email);
  if (!id) return;
  const next = [...read().filter((v) => v !== id), id].slice(-KEEP);
  try {
    storage()?.setItem(TOBI_MEMORY_KEY, JSON.stringify(next));
  } catch {
    // Full or blocked storage: S6d then shows after the next press instead.
  }
}
