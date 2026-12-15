/**
 * The rebuilt desktop mail engine's port (specs/mail-rebuild.md decisions 10–12).
 *
 * Reads are windowed keyset queries returning compact rows (no bodies, no
 * references); writes are commands the engine applies locally first; changes
 * arrive as compact change sets on one event stream. The Tauri implementation
 * lands in MR-8 over `mail_*` commands and an `ipc::Channel`; the fixture
 * engine (`features/email/testing/fake-engine.ts`) implements the same type.
 */

import type {
  MailBlockDestination,
  MailBodyState,
  MailClassifyStage,
  MailMailboxRole,
  MailOpKind,
  MailOpState,
  MailOutboxState,
  MailProvider,
  MailSyncState,
  MailTabKind,
} from "@contracts/mail";

/** Which list a window reads. Unified views span every account by role. */
export type MailView =
  | { kind: "unified"; role: MailMailboxRole }
  | { kind: "mailbox"; mailboxId: string }
  | { kind: "snoozed" }
  | { kind: "followups" }
  | { kind: "new_senders" }
  | { kind: "outbox" }
  /** Mail v4 (MV4-6, optional): Set aside, read only from an engine with `setAside`. */
  | { kind: "set_aside" }
  /** Mail v4 (MV4-9, UI only): Recently seen, the last 20 you opened on this computer.
   *  Never sent to `listThreads`; its rows come from `rowsFor` (else `getThread`). */
  | { kind: "recent" };

/** A tab within a view; custom tabs carry their id. */
export type MailTab = { kind: MailTabKind; customTabId?: string | null };

/** Stable string key for a (view, tab) pair, used by `threads_changed`. */
export function mailViewKey(view: MailView, tab?: MailTab | null): string {
  const v =
    view.kind === "unified"
      ? `unified:${view.role}`
      : view.kind === "mailbox"
        ? `mailbox:${view.mailboxId}`
        : view.kind;
  if (!tab) return v;
  return tab.kind === "custom" ? `${v}|custom:${tab.customTabId ?? ""}` : `${v}|${tab.kind}`;
}

/** Opaque keyset cursor: the last row's (lastDateMs, threadId). */
export type MailCursor = { lastDateMs: number; threadId: string };

/** One list row (~14 fields, decision 10). */
export type MailThreadRow = {
  threadId: string;
  accountId: string;
  subject: string;
  snippet: string;
  /** Display senders, newest last. */
  senders: { name: string; email: string }[];
  lastDateMs: number;
  messageCount: number;
  unread: boolean;
  pinned: boolean;
  hasAttachments: boolean;
  hasInvite: boolean;
  tab: MailTabKind;
  priority: boolean;
  muted: boolean;
  snoozedUntilMs: number | null;
  /** "Remind me if no reply" due time (specs/mail-v3.md decision 7), else null. */
  followUpAtMs?: number | null;
  /** Why it came back to the Inbox: a snooze ran out, or a reply woke it. */
  returnReason?: MailReturnReason | null;
  /** Set while the thread's send waits in the Outbox (engine `outbox.state`). */
  outboxState?: MailOutboxState | null;
  /** Mail v4 (MV4-6, optional): when it was set aside ("set aside Mon"); null or absent
   *  when it isn't. A set-aside conversation is in no other place (Inbox, Snoozed). */
  setAsideAtMs?: number | null;
  /** Mail v4 (MV4-7, optional): the newest message you scheduled went out late. */
  sentLate?: MailSentLate | null;
  /** Mail v4 (MV4-9, optional): who the newest message you wrote goes to, for "To Marco
   *  Bellini" in Sent, Drafts and Follow-ups. Absent: the row names the senders. */
  to?: { name: string; email: string }[];
  /** Mail v4 (MV4-9, optional): the place it sits in now, for Recently seen's "in Archive". */
  mailboxRole?: MailMailboxRole | null;
  /** Mail v4 (MV4-9, optional): when it was last marked Done, for "Done at 10:51". */
  doneAtMs?: number | null;
  /** Mail v4 (MV4-11, optional): the agent whose unsent draft sits in this conversation
   *  (and you haven't edited it), for the row's "Agent draft". Null or absent: none. */
  agentDraftBy?: string | null;
};

/** Mail v4 (MV4-11, decision 15): what an agent's request may do to a conversation.
 *  Sending is never one: the queue refuses it and it is never applied or counted. */
export type MailAgentActionKind = "done" | "snooze" | "pin" | "label" | "link" | "draft";

/** One agent request this computer applied (the agents line, Review, Details' History). */
export type MailAgentAction = {
  id: string;
  /** The agent's name as its API key is named ("Claude"), shown in neutral text. */
  agent: string;
  kind: MailAgentActionKind;
  threadId: string;
  accountId: string;
  /** The conversation as its row reads: the sender's name and the subject. */
  from: string;
  subject: string;
  /** When the agent asked (what Mail shows), and when this computer applied it. */
  askedAtMs: number;
  appliedAtMs: number;
  /** Snooze: until when. */
  untilMs?: number | null;
  /** Link: what it was linked to ("Fjordline, Spring"); label: the label's name. */
  target?: string | null;
  /** Draft: the draft it wrote. */
  draftId?: string | null;
};

/** The applied requests asked for, and when you last looked. */
export type MailAgentFeed = {
  actions: MailAgentAction[];
  /** When you last looked (Review opened, Undo all) on this computer; null: never. */
  seenAtMs: number | null;
};

/** Mail v4 (MV4-7): a scheduled send that went out after its time, and why. */
export type MailSentLate = {
  scheduledForMs: number;
  sentAtMs: number;
  /** The computer slept, Moduo was closed, or the account was offline at that time. */
  why: "asleep" | "closed" | "offline";
};

export type MailReturnReason = "snooze" | "reply";
export type { MailOutboxState };

export type MailListPage = {
  rows: MailThreadRow[];
  next: MailCursor | null;
  /** Mail v4 (MV4-2, optional): accounts whose part of this list couldn't load, and how
   *  many conversations they would add (last known). The list says so under its rows. */
  unavailable?: { accountId: string; count: number }[];
};

export type MailListInput = {
  view: MailView;
  tab?: MailTab | null;
  after?: MailCursor | null;
  limit: number;
};

export type MailAccount = {
  id: string;
  address: string;
  displayName: string;
  provider: MailProvider;
  hue: number;
  syncState: MailSyncState;
  /** 0–1 while backfilling, else null. */
  backfillProgress: number | null;
  lastError: string | null;
  /** This device's history depth (`threeMonths` … `everything`). */
  historyDepth?: string;
  /** When this account last finished a sync round on this Mac (store v2), else null. */
  lastSyncedMs?: number | null;
  /** True when new mail is pushed (IDLE / Gmail push); false when polled every minute. */
  push?: boolean;
  /** Mail v4 (MV4-2, optional): the first sync's messages brought in so far, of how many
   *  ("Bringing in the last 90 days: 2,140 of 6,800"). */
  firstSyncCounts?: { done: number; total: number } | null;
  /** Mail v4 (MV4-11, optional): "Agents can read email bodies" for this account; off
   *  (false or absent) by default, when agents see senders and subjects only. */
  agentsReadBodies?: boolean;
  /** Mail v4 (MV4-9, optional): the oldest mail on this computer begins here ("Mail before
   *  Sep 2023 isn't on this computer"). Absent: read from `historyDepth`. */
  historyFloorMs?: number | null;
  /** Mail v4 (MV4-9, optional): while history comes in, messages brought in of how many,
   *  back to `fromMs` ("Bringing in 2021–2023: 4,120 of 9,800"). */
  backfillCounts?: { done: number; total: number; fromMs: number } | null;
  /** Mail v4 (MV4-12, optional): when the provider signed Moduo out ("Google signed Moduo
   *  out on 24 Nov."), while `syncState` is `reconnect`. */
  signedOutAtMs?: number | null;
};

export type MailMailbox = {
  id: string;
  accountId: string;
  name: string;
  path: string;
  role: MailMailboxRole;
  unread: number;
  total: number;
};

/** Unread counts per view key (see `mailViewKey`) plus the badge number. */
export type MailCounts = {
  byViewKey: Record<string, number>;
  badge: number;
  /** Sends waiting in the Outbox (pending or in flight); the rail shows Outbox only above 0. */
  outbox?: number;
  /** Triage ops saved on this device and not yet on the server (the offline line, spec §4). */
  pendingOps?: number;
  /** Mail v4 (MV4-12, optional): unread Inbox conversations from Priority people, per
   *  account id (an account set to "Priority people" badges this many). */
  priorityByAccount?: Record<string, number>;
};

export type MailAttachment = {
  id: string;
  filename: string;
  mime: string;
  size: number;
  isInline: boolean;
  contentId: string | null;
};

export type MailMessage = {
  id: string;
  messageId: string;
  from: { name: string; email: string };
  to: { name: string; email: string }[];
  cc: { name: string; email: string }[];
  dateMs: number;
  subject: string;
  snippet: string;
  unread: boolean;
  bodyState: MailBodyState;
  html: string | null;
  text: string | null;
  /** Offset in `text` where quoted history starts, if found. */
  quoteOffset: number | null;
  trackerCount: number;
  attachments: MailAttachment[];
  listUnsubscribe: string | null;
  hasInvite: boolean;
  /** Mail v4 (MV4-3, optional): the body couldn't be downloaded, in the server's words
   *  ("Google's server timed out."). The reader says so with Retry (`readAhead`). */
  bodyError?: string | null;
  /** Mail v4 (MV4-3, optional): remote images load through Moduo's image proxy, so the
   *  sender never sees you open it. Absent: the reader names only the trackers. */
  imagesProxied?: boolean;
  /** Mail v4 (MV4-7, optional): you scheduled this message and it went out late. */
  sentLate?: MailSentLate | null;
  /** Mail v4 (call 164, optional): the sender may not be who they say. Absent or null:
   *  the reader says nothing. */
  senderWarning?: MailSenderWarning | null;
};

/** Why the engine doubts a sender (call 164): the message failed SPF or DKIM ("auth"), or
 *  its display name copies a contact's while the address is from another domain
 *  ("lookalike", naming that contact when it can). */
export type MailSenderWarning = { kind: "auth" | "lookalike"; contact?: string };

export type MailThread = {
  row: MailThreadRow;
  messages: MailMessage[];
  /** "Always" load images from this sender, on this Mac (engine kv `images_allow:<address>`). */
  imagesAllowed?: boolean;
};

/** Why a thread sits in its tab (`mail_explain`, specs/mail-v3.md decision 3). `stage`
 *  is null only when the thread predates stored reasons and has no headers to re-run. */
export type MailExplain = {
  stage: MailClassifyStage | null;
  ruleId: string | null;
  customTabId: string | null;
  /** The sender address the decision was about. */
  address: string;
  tab: MailTabKind;
};

/** A rule run over mail already on this Mac (`mail_apply_rule_existing`). */
export type MailApplyRuleResult = {
  /** Threads the rule matches (the dry run) or acted on (the apply). */
  count: number;
  /** The one undoable bulk op's ids; empty on a dry run. */
  opIds: string[];
};

export type MailAttachmentFile = {
  path: string;
  /** `file://` URL for Finder's DownloadURL drag. */
  fileUrl: string;
  /** Inline `data:` URL for the preview (images and PDFs up to 8 MB). */
  dataUrl: string | null;
};

export type MailRsvp = "accept" | "maybe" | "decline";

export type MailInviteInfo = {
  uid: string;
  method: "REQUEST" | "CANCEL" | "REPLY";
  summary: string;
  startMs: number;
  endMs: number;
  location: string | null;
  organizer: { name: string; email: string } | null;
  myStatus: "ACCEPTED" | "TENTATIVE" | "DECLINED" | null;
  canRsvp: boolean;
  /** Mail v4 (MV4-3, optional): a repeating event's rule in words ("Every Thursday from
   *  27 Nov"); the reader asks "Accept which?" before answering. */
  recurrence?: string | null;
  /** Mail v4 (optional): how many people besides the organizer are invited. */
  attendees?: number;
  /** Mail v4 (optional): an update moved the event; where it started before. */
  previousStartMs?: number | null;
  /** Mail v4 (optional): when you answered (your `myStatus`), here or in Calendar. */
  answeredAtMs?: number | null;
};

/** Mail v4 (MV4-3): a repeating event's answer covers this one or every one. */
export type MailRsvpScope = "one" | "all";

export type MailUnsubscribeMethod =
  | { kind: "oneClick"; url: string }
  | { kind: "mailto"; to: string; subject: string | null; body: string | null }
  | { kind: "web"; url: string };

export type MailUnsubscribeOutcome = {
  method: "one_click" | "mailto" | "web";
  /** False for `web`: the app opens `url`. */
  done: boolean;
  url: string | null;
  fellBack: boolean;
  error: string | null;
};

export type MailAvatarInput = {
  email: string;
  name: string | null;
  contactPhoto: string | null;
};

/** Mirrored into the engine's kv; the engine reads them, never a per-call flag. */
export type MailReaderPrefs = { senderLogos: boolean; undoSendSeconds: number };

export type MailAvatar =
  | { kind: "contact"; url: string }
  | { kind: "logo"; dataUrl: string }
  | { kind: "initials"; initials: string };

/** Mail v4 (MV4-6, Assumption 8): Set aside and back, the ops `setAside` applies. They
 *  join `MAIL_OP_KINDS` (with `mail-local.json` and the Rust enum) in the engine's lane. */
export type MailAsideOp = "set_aside" | "unset_aside";

export type MailOpInput = {
  kind: MailOpKind;
  threadIds: string[];
  /** move: target mailbox id; snooze: untilMs; label_*: label; block: destination. */
  args?: {
    mailboxId?: string;
    untilMs?: number;
    label?: string;
    destination?: MailBlockDestination;
  };
};

export type MailOpRecord = {
  opId: string;
  kind: MailOpKind;
  threadIds: string[];
  state: MailOpState;
  attempts: number;
  lastError: string | null;
  createdAtMs: number;
  /** The first thread's subject, for "Done · Workshop materials" in the failed line. */
  subject?: string | null;
  /** `move` only: the destination mailbox's display name, for "Move to Receipts"; null otherwise. */
  targetName?: string | null;
};

/** `applyOp`'s answer: the undoable op ids and when the undo window closes (engine clock). */
export type MailApplyOpResult = { opIds: string[]; undoUntilMs?: number };

/** The ⌘K query as `features/email/search/query.ts` parses it (decision 17);
 * the Rust store's `SearchQuery` deserializes this shape. */
export type MailSearchQuery = {
  words: string[];
  from: string[];
  to: string[];
  subject: string[];
  hasAttachment: boolean;
  isUnread: boolean;
  isPinned: boolean;
  inRole: MailMailboxRole | null;
  inMailboxId: string | null;
  beforeMs: number | null;
  afterMs: number | null;
  /** Mail v4 (MV4-8, optional, read only by an engine with `searchFilters.fileKinds`):
   *  `has:pdf` / `has:image`, a message with a file of each kind. */
  fileKinds?: ("pdf" | "image")[];
  /** Mail v4 (MV4-8, optional, `searchFilters.largerThan`): `larger:5mb`, a message
   *  with a file bigger than this many bytes. */
  largerThanBytes?: number | null;
  /** Mail v4 (MV4-8, optional): `in:snoozed`, `in:set-aside`. The UI also keeps only
   *  rows whose `snoozedUntilMs` / `setAsideAtMs` say so. */
  place?: "snoozed" | "set_aside" | null;
};

export type MailSearchInput = {
  query: MailSearchQuery;
  limit: number;
  accountId?: string | null;
};

/** Engine → UI change sets (decision 10, `MAIL_EVENT_KINDS`). */
export type MailEvent =
  | { kind: "threads_changed"; viewKeys: string[]; threadIds: string[] }
  | { kind: "counts"; counts: MailCounts }
  | { kind: "sync_status"; accountId: string; state: MailSyncState; progress: number | null }
  | { kind: "op_failed"; op: MailOpRecord }
  | { kind: "new_mail"; accountId: string; threadIds: string[] }
  | { kind: "draft_changed"; draftId: string; serverUid?: number | null };

export type MailEngine = {
  listAccounts(): Promise<MailAccount[]>;
  listMailboxes(accountId: string): Promise<MailMailbox[]>;
  listThreads(input: MailListInput): Promise<MailListPage>;
  counts(): Promise<MailCounts>;
  getThread(threadId: string): Promise<MailThread | null>;
  /** The raw RFC 822 source for "Show original" (AC16); absent hides the button.
   * The desktop engine needs the thread (message ids are unique per thread). */
  getRawMessage?(messageId: string, threadId?: string): Promise<string>;
  /** Downloads (or reuses) an attachment's local file (AC17). */
  attachmentFile?(threadId: string, attachmentId: string): Promise<MailAttachmentFile>;
  /** Shows the attachment's file in Finder (Explorer on Windows); never opens it. */
  revealAttachment?(threadId: string, attachmentId: string): Promise<void>;
  /** The message's calendar invite, or null (AC18). */
  getInvite?(threadId: string, messageId: string): Promise<MailInviteInfo | null>;
  /** Queues the iTIP REPLY to the organizer. */
  rsvp?(
    threadId: string,
    messageId: string,
    answer: MailRsvp,
    opts?: { scope?: MailRsvpScope },
  ): Promise<void>;
  /** The newsletter's unsubscribe methods in the order they'd be tried (AC19). */
  unsubscribePlan?(threadId: string, messageId: string): Promise<MailUnsubscribeMethod[]>;
  /** One-click, then mailto (only when allowed, after a confirm), then the web page. */
  unsubscribe?(
    threadId: string,
    messageId: string,
    opts: { allowMailto: boolean },
  ): Promise<MailUnsubscribeOutcome>;
  /** Contact photo → own-domain logo → initials (AC31). */
  avatar?(input: MailAvatarInput): Promise<MailAvatar>;
  /** Sender logos on/off and the undo-send window, for the engine to read. */
  setReaderPrefs?(prefs: MailReaderPrefs): Promise<void>;
  /** Rows on screen: their bodies prefetch first after opened ones (decision 8). */
  setVisible?(threadIds: string[]): Promise<void>;
  /** Mail v4 (MV4-3, optional, 40 a): the open email's next and previous; their bodies
   *  download before the visible rows', so j never shows a loading body. Also re-queues a
   *  body whose download failed (the reader's Retry). */
  readAhead?(threadIds: string[]): Promise<void>;
  /** Mail v4 (MV4-5, optional, 45 a): "Your note on this email", a private note kept on
   *  this computer with the conversation (never synced, never sent). Null when none. */
  threadNote?(threadId: string): Promise<string | null>;
  /** Saves (or, with blank text, clears) the conversation's private note. */
  setThreadNote?(threadId: string, text: string): Promise<void>;
  /** Rounds a folder now (opening it in the rail). */
  openFolder?(mailboxId: string): Promise<void>;
  /** Walks history below the synced floor; progress arrives as sync_status. Mail v4's Load
   *  more history (MV4-9) calls it again while it runs: each call reaches one step further. */
  backfill?(accountId: string): Promise<void>;
  /** Mail v4 (MV4-9, optional): rows for these conversations wherever they are (Recently
   *  seen), with `mailboxRole` and `doneAtMs`; ids it no longer has are left out. Reading
   *  them marks nothing as opened. */
  rowsFor?(threadIds: string[]): Promise<MailThreadRow[]>;
  /** Mail v4 (MV4-9, optional, Move's "New folder"): makes a folder in the account (on the
   *  server too) and answers it. */
  createFolder?(input: { accountId: string; name: string }): Promise<MailMailbox>;
  /** Mail v4 (MV4-9, optional): renames a folder you made (role `custom`). */
  renameFolder?(input: { mailboxId: string; name: string }): Promise<void>;
  /** Mail v4 (MV4-9, optional): deletes a folder you made; its conversations move to the
   *  account's Archive first (none is deleted). Answers how many moved. */
  deleteFolder?(input: { mailboxId: string }): Promise<{ moved: number }>;
  cancelBackfill?(accountId: string): Promise<void>;
  /** Arms (dueMs) or clears (null) "Remind me if no reply"; feeds the followups view. */
  setFollowUp?(threadId: string, dueMs: number | null): Promise<void>;
  /** Mail v4 (optional, call 163): Follow-ups' Suggested, no AI. Conversations where you
   *  wrote last and nobody has written since for 3 days or more, your message from the
   *  last 30 days; with one other person or a small group (up to 4 others); never a
   *  newsletter, a list or an automated sender (List-Unsubscribe, List-Id, Auto-Submitted,
   *  Precedence bulk); none with a reminder set, none in Deleted or Spam. Newest first,
   *  rows carry `to`. Without it Follow-ups suggests nothing. */
  followUpSuggestions?(): Promise<MailThreadRow[]>;
  /** Allow or Block decided: these threads leave New senders. */
  releaseNewSenders?(threadIds: string[]): Promise<void>;
  /** Applies locally in the same call and returns the undoable op ids (decision 12). */
  applyOp(input: MailOpInput): Promise<MailApplyOpResult>;
  /** Mail v4 (MV4-6, optional, Assumption 8): Set aside (`on`) takes conversations out of
   *  the Inbox (and Snoozed) with no date and without calling them done; `on: false` puts
   *  them back in the Inbox. Applied locally in the same call; its op ids undo through
   *  `undoOp` like `applyOp`'s. Done, Delete, Spam, Move and Snooze take a conversation
   *  out of Set aside. Without it Mail shows no Set aside. */
  setAside?(input: { threadIds: string[]; on: boolean }): Promise<MailApplyOpResult>;
  /** Why this thread is in its tab: the stored classifier stage, or a re-run on its headers. */
  explainThread?(threadId: string): Promise<MailExplain>;
  /** Counts (dryRun) or applies a rule to the threads already on this Mac, as one bulk op. */
  applyRuleExisting?(input: { ruleId: string; dryRun: boolean }): Promise<MailApplyRuleResult>;
  /** Remembers (or forgets) "Always load images" for a sender, on this Mac only. */
  setImageAllow?(address: string, allow: boolean): Promise<void>;
  /** Inside the window: cancels; after it: enqueues the compensating op. */
  undoOp(opId: string): Promise<void>;
  listFailedOps(): Promise<MailOpRecord[]>;
  retryOp(opId: string): Promise<void>;
  /** Drops the op and restores the server's state locally (AC12). */
  discardOp(opId: string): Promise<void>;
  search(input: MailSearchInput): Promise<MailThreadRow[]>;
  /** Mail v4 (MV4-8, optional): which of the query's v4 fields this engine filters on.
   *  Without it Mail offers no `has:pdf`, `has:image` or `larger:` (they'd match all). */
  searchFilters?: { fileKinds?: boolean; largerThan?: boolean };
  /** Mail v4 (MV4-8, optional, 2a:search-loading): `search` reporting its matches as it
   *  finds them: `onRows` gets every match so far, newest first, and whether it is done.
   *  Returns a cancel. Without it Mail waits for `search` and says "Searching…". */
  searchStream?(
    input: MailSearchInput,
    onRows: (rows: MailThreadRow[], done: boolean) => void,
  ): () => void;
  /** Mail v4 (MV4-11, optional, 60 a): the agents' applied requests, oldest first, undone
   *  ones left out. With `threadId`, every one still standing on that conversation
   *  (Details' History); else those applied since you last looked (the agents line). */
  agentActions?(input?: { threadId?: string }): Promise<MailAgentFeed>;
  /** You looked at these (Review opened, Undo all): the line goes until the next applied
   *  request. Only the ids you were shown, so one applied meanwhile still shows. */
  markAgentActionsSeen?(ids: string[]): Promise<void>;
  /** Mail v4 (MV4-12, optional): Settings → Mail → "Agents can read email bodies" for one
   *  account (`MailAccount.agentsReadBodies`); off by default. */
  setAgentsReadBodies?(accountId: string, on: boolean): Promise<void>;
  /** Puts back what these requests changed, except where you've since moved the
   *  conversation or edited the draft (your move wins). Answers the ids it undid. */
  undoAgentActions?(ids: string[]): Promise<{ undone: string[] }>;
  setForeground(foreground: boolean): Promise<void>;
  /** Subscribe to change sets; returns the unsubscribe function. */
  subscribe(listener: (event: MailEvent) => void): () => void;
};
