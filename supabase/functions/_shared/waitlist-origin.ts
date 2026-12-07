/**
 * Which pages may join the waitlist (waitlist-join).
 *
 * The landing page's forms and, since AO-2, the app's sign-in screen ("Join the
 * waitlist" on S5): the hosted app, the desktop webview, its previews and any
 * dev server on this machine, the same set `withAppCors` trusts (cors.ts). A
 * request with no Origin, or any other origin, is refused before it reaches
 * the database.
 */

import { isAppOrigin } from "./cors.ts";

/** The landing hosts and the landing's local preview. */
const LANDING_ORIGINS: ReadonlySet<string> = new Set([
  "https://moduo.app",
  "https://www.moduo.app",
  "http://127.0.0.1:8765",
  "http://localhost:8765",
]);

/** The landing's Vercel previews. */
const LANDING_PREVIEW = /^https:\/\/moduo[a-z0-9-]*\.vercel\.app$/;

export function isWaitlistOrigin(origin: string | null | undefined): origin is string {
  if (!origin) return false;
  return LANDING_ORIGINS.has(origin) || LANDING_PREVIEW.test(origin) || isAppOrigin(origin);
}
