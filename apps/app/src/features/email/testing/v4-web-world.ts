// Mail v4 on the web, the lab's world (MV4-13, #web): the three conversations the frame
// lists as linked to work, as the server keeps them (a ref: subject, sender, time and the
// line a link carries), what each is linked to, and the linked tasks as Tasks would
// answer them. `moduo:mail:fixture-scenario` with `v4,web` shows the web page with these
// in place of the signed-in person's own refs. Loaded only in the lab.

import type { EmailThreadRef } from "@/lib/runtime.types";

import type { MailTaskDetail } from "../panels/task-view";
import type { WebLinkedEntity } from "../ui/use-web-thread-links";
import { V4_NOW_MS } from "./v4-fixture";

export type V4WebWorld = {
  /** The lab's clock (the v4 world's Tuesday, 15:00). */
  nowMs: number;
  refs: EmailThreadRef[];
  links: Record<string, WebLinkedEntity[]>;
  tasks: Record<string, MailTaskDetail>;
};

const today = (h: number, m: number) => {
  const d = new Date(V4_NOW_MS);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).toISOString();
};

function ref(
  id: string,
  from: { name: string; addr: string },
  subject: string,
  snippet: string,
  at: string,
): EmailThreadRef {
  return {
    id,
    workspaceId: "lab",
    ownerId: "lab",
    accountId: null,
    threadKey: `thread:${id}`,
    messageKey: null,
    fromAddr: from.addr,
    fromName: from.name,
    subject,
    snippet,
    sentAt: at,
    isSnoozed: false,
    snoozeUntil: null,
    followUpAt: null,
    followUpClearedAt: null,
    createdAt: at,
    updatedAt: at,
  };
}

export function v4WebWorld(): V4WebWorld {
  return {
    nowMs: V4_NOW_MS,
    refs: [
      ref(
        "web:ana",
        { name: "Ana Ruiz", addr: "ana@fjordline.example" },
        "Spring campaign: hero photos and the launch date",
        "Could we see two more crops of the harbour shot before Friday? Legal also needs the final copy by Thursday noon.",
        today(10, 42),
      ),
      ref(
        "web:dana",
        { name: "Dana Whitfield", addr: "dana@kestrel.example" },
        "Re: Proposal for Q1 retainer",
        "Thanks for the proposal. Two questions on the second phase before we sign.",
        today(9, 12),
      ),
      ref(
        "web:sam",
        { name: "Sam Oduya", addr: "sam@harbourbank.example" },
        "Can we meet next week about the rebrand?",
        "We'd love an hour with you and Tomasz to walk through the first concepts. When works?",
        today(10, 15),
      ),
    ],
    links: {
      "web:ana": [{ kind: "task", id: "web-task:crops", title: "Send two harbour crops to Ana" }],
      "web:dana": [{ kind: "contact", id: "web-contact:dana", title: "Dana Whitfield" }],
      "web:sam": [{ kind: "note", id: "web-note:rebrand", title: "Rebrand call prep" }],
    },
    tasks: {
      "web-task:crops": {
        id: "web-task:crops",
        title: "Send two harbour crops to Ana",
        status: "To do",
        due: "Fri 28 Nov",
        project: "Fjordline, Spring",
        notes: "",
        done: false,
      },
    },
  };
}
