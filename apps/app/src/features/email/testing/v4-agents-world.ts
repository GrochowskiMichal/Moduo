// The agents' lab (specs/mail-v4.md MV4-11, `#agents`, 2a:agents-history): what the
// request queue (Mike's, decision 15) holds when the fixture opens. Every v4 world has
// Claude's earlier link on Ana's conversation, already seen (the pin `#agents-history`
// draws too comes with `agents`, so `#reader-more` keeps its "Pin"). `agents` brings
// the line's twelve since 9:00, after that pin at 8:46, plus a send it refuses; `agentsMoved`
// is the same with one conversation you set aside after Claude asked (your move wins);
// `agentsOff` is four requests made overnight while the computer was off. The
// conversations Claude files sit in Notifications, so Personal stays as drawn.

import type { MailAgentActionKind } from "@/lib/runtime.types.mail-engine";

import { type Conv, NW, type V4PersonKey } from "./v4-conversations";

/** A request as the queue holds it: the tools may ask anything, sending included. */
export type FakeAgentRequest = {
  id: string;
  agent: string;
  kind: MailAgentActionKind | "send";
  threadId: string;
  askedAtMs: number;
  untilMs?: number | null;
  target?: string | null;
  draftId?: string | null;
};

export type V4AgentLab = {
  /** Applied before this computer last looked (History only). */
  seen: FakeAgentRequest[];
  /** Waiting in the queue: applied when Mail opens. */
  queued: FakeAgentRequest[];
  seenAtMs: number | null;
  /** Conversations you moved after Claude asked, and when. */
  movedByYou: { threadId: string; atMs: number }[];
};

const AGENT_CONVS: [id: string, from: V4PersonKey, subject: string][] = [
  ["v4:ag1", "gh", "[moduo-site] Deploy preview ready for #205"],
  ["v4:ag2", "gh", "[moduo-site] Deploy preview ready for #206"],
  ["v4:ag3", "gh", "[moduo-site] Deploy preview ready for #207"],
  ["v4:ag4", "gh", "[moduo-site] Deploy preview ready for #208"],
  ["v4:ag5", "figma", "Tomasz commented on Spring hero"],
  ["v4:ag6", "stripe", "Your receipt from Typeface Co"],
  ["v4:ag7", "gh", "Merged: Update footer links (#204)"],
  ["v4:ag8", "linear", "NOR-41 assigned to you: Export the hero crops"],
  ["v4:ag9", "linear", "NOR-44 assigned to you: Ferry screen sizes"],
  ["v4:ag10", "linear", "NOR-47 assigned to you: Print proof for Fjordline"],
];

/** The notifications Claude files in the agents' lab, early this morning (from 6:10). */
export function agentConversations(): Conv[] {
  return AGENT_CONVS.map(([id, from, subject], i) => ({
    id,
    account: NW,
    role: "inbox",
    automated: true,
    subject,
    messages: [{ from, at: [0, `6:${String(10 + i * 3)}`], body: `${subject}.`, unread: true }],
  }));
}

const at = (nowMs: number, day: number, hm: string) => {
  const d = new Date(nowMs);
  const [h, m] = hm.split(":").map(Number);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, h ?? 0, m ?? 0).getTime();
};

/** Next Monday, 9:00 ("Snoozed to Mon 9:00"). */
const nextMonday = (nowMs: number) => at(nowMs, (8 - new Date(nowMs).getDay()) % 7 || 7, "9:00");

/** The lab's queue for these scenario names. */
export function v4AgentLab(nowMs: number, scenario: ReadonlySet<string>): V4AgentLab {
  const t = (hm: string, day = 0) => at(nowMs, day, hm);
  const req = (
    id: string,
    kind: FakeAgentRequest["kind"],
    threadId: string,
    hm: string,
    more: Partial<FakeAgentRequest> = {},
  ): FakeAgentRequest => ({ id, agent: "Claude", kind, threadId, askedAtMs: t(hm), ...more });
  const pin = req("ag-pin", "pin", "v4:t1", "8:46");
  const link = req("ag-link", "link", "v4:t1", "9:14", { target: "Fjordline, Spring" });
  if (scenario.has("agentsOff"))
    return {
      seen: [],
      queued: [
        req("ag-o1", "done", "v4:ag1", "6:50"),
        req("ag-o2", "done", "v4:ag2", "6:52"),
        req("ag-o3", "done", "v4:ag3", "6:55"),
        req("ag-o4", "snooze", "v4:ag8", "7:40", { untilMs: nextMonday(nowMs) }),
      ],
      seenAtMs: t("18:20", -1),
      movedByYou: [],
    };
  if (!scenario.has("agents") && !scenario.has("agentsMoved"))
    return { seen: [link], queued: [], seenAtMs: t("9:30"), movedByYou: [] };
  const until = nextMonday(nowMs);
  const queued: FakeAgentRequest[] = [
    ...["9:05", "9:06", "9:08", "9:09", "9:20", "9:31", "9:40"].map((hm, i) =>
      req(`ag-d${i + 1}`, "done", `v4:ag${i + 1}`, hm),
    ),
    link,
    req("ag-draft", "draft", "v4:t2", "9:16", { draftId: "v4:d1" }),
    req("ag-send", "send", "v4:t2", "9:17", { draftId: "v4:d1" }),
    ...["9:22", "9:23", "9:24"].map((hm, i) =>
      req(`ag-s${i + 1}`, "snooze", `v4:ag${i + 8}`, hm, { untilMs: until }),
    ),
    req("ag-link2", "link", "v4:t5", "9:35", { target: "Fjordline, Spring" }),
  ];
  return {
    seen: [pin],
    queued,
    seenAtMs: t("9:00"),
    movedByYou: scenario.has("agentsMoved") ? [{ threadId: "v4:ag1", atMs: t("9:30") }] : [],
  };
}
