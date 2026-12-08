// Your frequently used emoji (chat fixes D, CF-3): what you react with and
// send, counted per person on this device (a view pref, like the app's other
// per-device settings: never account data), for the picker's "Frequently
// used" row. A standard emoji is its character, a workspace one `:name:`.

import { canonicalReactionKey } from "@contracts/vocabularies";

import { readViewPrefs, viewPrefsKey, writeViewPrefs } from "@/lib/view-prefs";

/** One emoji's use: how often, and when last (ties go to the latest). */
type Use = { n: number; at: number };
type Uses = Record<string, Use>;

/** How many are kept; the least used go first. */
const KEEP = 40;
/** One row of the picker (its nine columns). */
export const FREQUENT_ROW = 9;

const keyFor = (userId: string) => viewPrefsKey("chat", "frequent-emoji", userId);

function sanitize(raw: unknown): Uses {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Uses = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const use = v as Partial<Use> | null;
    if (k && use && typeof use.n === "number" && typeof use.at === "number") {
      out[k] = { n: use.n, at: use.at };
    }
  }
  return out;
}

function read(userId: string): Uses {
  return readViewPrefs<Uses>(keyFor(userId), {}, sanitize);
}

const ranked = (uses: Uses) =>
  Object.entries(uses).sort(([, a], [, b]) => b.n - a.n || b.at - a.at);

/** Count these emoji as used by `userId` now (none signed in: nothing). */
export function noteEmojiUse(
  userId: string | null,
  keys: readonly string[],
  now: number = Date.now(),
): void {
  if (!userId || keys.length === 0) return;
  const uses = read(userId);
  // One key per emoji, as reactions store it ("❤" and "❤️" are one).
  for (const k of keys.map(canonicalReactionKey)) {
    const was = uses[k];
    uses[k] = { n: (was?.n ?? 0) + 1, at: now };
  }
  writeViewPrefs(keyFor(userId), Object.fromEntries(ranked(uses).slice(0, KEEP)));
}

/** Your most used emoji, most used first. */
export function frequentEmoji(userId: string | null, limit: number = FREQUENT_ROW): string[] {
  if (!userId) return [];
  return ranked(read(userId))
    .slice(0, limit)
    .map(([k]) => k);
}

const EMOJI_RE =
  /\p{Extended_Pictographic}(?:\u{FE0F}|[\u{1F3FB}-\u{1F3FF}])*(?:\u{200D}\p{Extended_Pictographic}(?:\u{FE0F}|[\u{1F3FB}-\u{1F3FF}])*)*|\p{Regional_Indicator}{2}|(?<![:\w]):(?=[a-z0-9_+-]*[a-z])[a-z0-9_+-]{2,32}:(?![:\w])/gu;

/** The emoji in a sent message's stored body: standard ones, and workspace `:name:`. */
export function emojiInBody(body: string): string[] {
  // Not inside code or an address ("std::vector::push", "/a/:id:/b").
  const words = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/\b(?:https?:\/\/|www\.|moduo:\/\/)\S+/gi, " ");
  // Text symbols that are pictographs too (©, ®, ™, ‼) aren't emoji anyone picked.
  return (words.match(EMOJI_RE) ?? []).filter(
    (e) => e.length > 1 || (e.codePointAt(0) ?? 0) >= 0x2190,
  );
}

/** A message you sent: its emoji count as used. */
export function noteSentEmoji(userId: string | null, body: string): void {
  noteEmojiUse(userId, emojiInBody(body));
}
