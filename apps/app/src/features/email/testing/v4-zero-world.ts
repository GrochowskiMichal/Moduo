// Call 162's lab mail: `v4,zeroOffer` gives Northwind Studio's Inbox 620 older
// conversations, as a newly connected account's first sync would, so the offer
// ("Your Inbox has … emails. Mark everything older than a week Done?") shows once the
// sync ends (fake-engine-scenarios.ts flips the account from first_sync to idle).

import type { Conv, V4PersonKey } from "./v4-conversations";
import { NW } from "./v4-conversations";

const FROM: V4PersonKey[] = [
  "ana",
  "sam",
  "priya",
  "marco",
  "dana",
  "oskar",
  "mia",
  "ruth",
  "lena",
];
const TOPICS = [
  "Quick question",
  "Notes from today",
  "Next steps",
  "Files for review",
  "Catching up",
];

/** How many conversations the first sync brought in. */
export const ZERO_OFFER_COUNT = 620;

/** Older than a week: 8 to 200 days back, read, from the world's people. */
export function zeroOfferConversations(): Conv[] {
  return Array.from({ length: ZERO_OFFER_COUNT }, (_, i): Conv => {
    const day = -(8 + (i % 193));
    return {
      id: `v4:zero${i + 1}`,
      account: NW,
      role: "inbox",
      subject: `${TOPICS[i % TOPICS.length]} (${i + 1})`,
      messages: [
        {
          from: FROM[i % FROM.length]!,
          at: [day, `${9 + (i % 8)}:${String((i * 7) % 60).padStart(2, "0")}`],
          body: "Following up on this when you have a moment.",
        },
      ],
    };
  });
}
