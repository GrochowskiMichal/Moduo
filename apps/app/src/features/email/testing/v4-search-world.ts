// Search's lab mail (specs/mail-v4.md MV4-8), added to the `v4` world only when its
// scenario is on: `searchLong` makes "invoice" find 2,000 conversations, by month as
// 2a:search-long draws them (this month 41, then 188 and 176, the rest further back);
// `searchFiles` brings the Files filter to the 86 files `#attachments` counts (the
// harbour photo, then older Stripe receipts). All of it sits in the archive, so the
// inbox and every count stay as `#default` draws them.

import {
  type Conv,
  CONVERSATIONS,
  HOME,
  NW,
  V4_PEOPLE,
  type V4PersonKey,
} from "./v4-conversations";

type Base = { y: number; m: number; d: number };

const KB = 1024;
const MB = 1024 * KB;
const DAY_MS = 86_400_000;

/** Days from the base day to (y, m, d), for a `When`. */
const offset = (b: Base, y: number, m: number, d: number) =>
  Math.round((new Date(y, m, d).getTime() - new Date(b.y, b.m, b.d).getTime()) / DAY_MS);

/** Conversations per month back from the base month: 2,000 in all. */
const LONG_MONTHS = [41, 188, 176, ...Array.from({ length: 12 }, () => 125), 95];
const SENDERS: V4PersonKey[] = ["ana", "marco", "stripe", "dana", "priya", "lena", "sam"];
const CLIENTS = ["the Fjordline shoot", "Kestrel Labs", "Harbour Bank", "Lumen", "the studio"];

/** The fixture search's own reading of a conversation ("invoice" anywhere in it). */
function mentions(c: Conv, word: string): boolean {
  const hay = [
    c.subject,
    ...c.messages.flatMap((m) => {
      const who = V4_PEOPLE[m.from];
      return [m.body, who.name, who.email, ...(m.attachments ?? []).map((a) => a.name)];
    }),
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(word);
}

/** The month (0 = the base month, 1 = the one before) of a conversation's newest message. */
function monthsBack(c: Conv, b: Base): number {
  const last = Math.max(...c.messages.map((m) => m.at[0]));
  const d = new Date(b.y, b.m, b.d + last);
  return (b.y - d.getFullYear()) * 12 + (b.m - d.getMonth());
}

export function searchLongConversations(b: Base): Conv[] {
  const already = new Map<number, number>();
  for (const c of CONVERSATIONS)
    if (mentions(c, "invoice")) {
      const k = monthsBack(c, b);
      already.set(k, (already.get(k) ?? 0) + 1);
    }
  const out: Conv[] = [];
  LONG_MONTHS.forEach((target, back) => {
    const first = new Date(b.y, b.m - back, 1);
    const days = back === 0 ? b.d - 1 : new Date(b.y, b.m - back + 1, 0).getDate();
    const count = Math.max(0, target - (already.get(back) ?? 0));
    for (let i = 0; i < count; i++) {
      const n = out.length + 1;
      const dayOfMonth = 1 + ((i * 7) % Math.max(1, days));
      const num = `${first.getFullYear()}-${String(n).padStart(4, "0")}`;
      out.push({
        id: `v4:inv${n}`,
        account: n % 7 === 0 ? HOME : NW,
        role: "archive",
        subject: `Invoice ${num} for ${CLIENTS[n % CLIENTS.length]}`,
        messages: [
          {
            from: SENDERS[n % SENDERS.length]!,
            at: [
              offset(b, first.getFullYear(), first.getMonth(), dayOfMonth),
              `${9 + (i % 8)}:${String((i * 13) % 60).padStart(2, "0")}`,
            ],
            body: "The invoice is attached. Thank you.",
          },
        ],
      });
    }
  });
  return out;
}

/** The files the base world holds: the SOW, Marco's invoice (three copies), four PDFs. */
const BASE_FILES = 8;
/** `#attachments`' count. */
export const SEARCH_FILES_TOTAL = 86;

export function searchFilesConversations(b: Base): Conv[] {
  const photo: Conv = {
    id: "v4:file-photo",
    account: NW,
    role: "archive",
    subject: "Harbour: the wide shot",
    messages: [
      {
        from: "tom",
        at: [offset(b, b.y, b.m, b.d) - 8, "14:10"],
        body: "The wide one for the terminal screens.",
        attachments: [{ name: "harbour-wide.jpg", size: 4.2 * MB }],
      },
    ],
  };
  const receipts = SEARCH_FILES_TOTAL - BASE_FILES - 1;
  return [
    photo,
    ...Array.from({ length: receipts }, (_, i): Conv => ({
      id: `v4:file-receipt${i + 1}`,
      account: i % 5 === 0 ? HOME : NW,
      role: "archive",
      subject: `Your receipt #${2210 - i}`,
      automated: true,
      messages: [
        {
          from: "stripe",
          // Weekly, from the end of September back.
          at: [offset(b, b.y, b.m - 1, 1) - 3 - i * 7, "6:00"],
          body: "Thanks for your payment.",
          attachments: [{ name: `Receipt-${2210 - i}.pdf`, size: (60 + ((i * 17) % 90)) * KB }],
        },
      ],
    })),
  ];
}
