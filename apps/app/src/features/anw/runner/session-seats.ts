// The seat each session was made on (CREW-6), kept on this computer: a
// follow-up resumes its session only on the same seat.

import type { SessionSeats } from "./runner";

const KEY = "moduo.anw.session-seats";
const MAX = 200;

function read(): Record<string, string> {
  try {
    const o = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as unknown;
    return o && typeof o === "object" ? (o as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export const localSessionSeats: SessionSeats = {
  get: (sessionId) => {
    const seat = read()[sessionId];
    return typeof seat === "string" ? seat : null;
  },
  set: (sessionId, seat) => {
    const all = read();
    delete all[sessionId];
    all[sessionId] = seat;
    const kept = Object.entries(all).slice(-MAX);
    try {
      window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
    } catch {
      // Storage full or off: the next follow-up starts fresh.
    }
  },
};
