// Recently seen (specs/mail-v4.md §12, g r, call 11 b): the last 20 conversations the
// signed-in person opened on this computer, newest first, kept per person
// (person-key.ts). No one signed in: nothing read or written. In the v4 lab
// (`v4,recent`) a person with nothing opened yet starts with the frame's three.

import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
import { readPerson, writePerson } from "./person-key";
import { RECENT_CAP } from "./places-model";

const KEY = "moduo:mail:recently-seen";

export type SeenEntry = { id: string; at: number };

/** `#recent`'s rows: Dana's proposal, Stripe's receipt, Priya's invite. */
const LAB_SEEN = ["v4:t4", "v4:n2", "v4:t3"];

function lab(): boolean {
  if (mailEngineMode() !== "fixture") return false;
  const s = mailFixtureScenario();
  return s.includes("v4") && s.includes("recent");
}

function clean(raw: unknown): SeenEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (x): x is SeenEntry =>
        !!x && typeof x === "object" && typeof x.id === "string" && typeof x.at === "number",
    )
    .slice(0, RECENT_CAP);
}

export function readRecentlySeen(userId: string | null): SeenEntry[] {
  if (!userId) return [];
  const raw = readPerson(KEY, userId);
  if (raw === null && lab()) return LAB_SEEN.map((id, i) => ({ id, at: -i }));
  return clean(raw);
}

/** Puts a conversation you opened at the top, once; keeps the last 20. */
export function noteOpened(userId: string | null, id: string, nowMs: number): void {
  if (!userId) return;
  const rest = readRecentlySeen(userId).filter((e) => e.id !== id);
  writePerson(KEY, userId, [{ id, at: nowMs }, ...rest].slice(0, RECENT_CAP));
}
