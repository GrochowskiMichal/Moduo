// Links from data (an event's meeting link, its place) open only when they're
// http or https: anything else is never handed to the browser.

/** The URL when it parses and is http(s), else null. */
export function httpUrlOrNull(url: string | null | undefined): string | null {
  const trimmed = url?.trim();
  if (!trimmed) return null;
  try {
    const { protocol } = new URL(trimmed);
    return protocol === "http:" || protocol === "https:" ? trimmed : null;
  } catch {
    return null;
  }
}

/** Open an http(s) link in a new tab; anything else does nothing. True when it opened. */
export function openExternalHttpUrl(url: string | null | undefined): boolean {
  const safe = httpUrlOrNull(url);
  if (!safe) return false;
  window.open(safe, "_blank", "noopener,noreferrer");
  return true;
}
