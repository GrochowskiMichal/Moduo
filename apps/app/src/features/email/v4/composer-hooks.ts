// Mail v4 composer's state and actions (mail-composer-v4.tsx draws them): files and
// inline images with their upload progress, the body with its signature, From with its
// signature and automatic Bcc, Contacts groups, booking links, sending (Send, Send &
// Done, Send later, the blank question, waiting for an upload), templates, the size
// banner's ways out and the composer's keys.

import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import { addressEmail, htmlToPlainText } from "../compose";
import { addEntry, personEntry, removeEntryAt, splitEntries } from "../compose/address-list";
import { type MailAlias, swapSignature } from "../compose/aliases";
import type { RecipientGroup } from "../compose/recipient-field";
import type { ComposeGroup } from "../compose/session";
import { checkSendSize } from "../compose/size-limit";
import { snippetRecipient } from "../compose/snippets";
import { mailEngineMode } from "../engine/behavior";
import {
  type BookingLink,
  caretRect,
  type ComposerBodyChange,
  type ComposerEditorApi,
} from "./composer-editor";
import type { BodyProps, MailComposerV4Props } from "./mail-composer-v4";
import { templateLines, templateSubject, type V4Template } from "./templates";

export type Upload = {
  key: string;
  filename: string;
  size: number;
  loaded: number;
  /** Staging failed: the tile stays, saying so, until it's removed. */
  failed?: boolean;
};

/**
 * Whether a pasted or dropped image can sit in the body (a `cid:` part). Today's
 * engine sends no inline parts (E5), so only a port that says it can, or the fixture,
 * puts one in the body; elsewhere the image goes as an ordinary attachment.
 */
export function inlineImagesSupported(port: BodyProps["port"]): boolean {
  const says = (port as { inlineImages?: boolean } | null)?.inlineImages;
  return says ?? mailEngineMode() === "fixture";
}

/** Files and inline images: staged through the port (with progress where it can). */
export function useFiles(p: BodyProps, editor: { current: ComposerEditorApi | null }) {
  const { session, port } = p;
  const [uploads, setUploads] = useState<Upload[]>([]);
  const stage = async (file: File, key: string): Promise<string | null> => {
    if (!port) return null;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const progress = port.stageAttachmentProgress?.bind(port);
    if (progress)
      return progress(bytes, (loaded) =>
        setUploads((list) => list.map((u) => (u.key === key ? { ...u, loaded } : u))),
      );
    return port.stageAttachment(bytes);
  };
  const add = async (files: File[], inline: boolean) => {
    // The compose the files were dropped on: another one opened meanwhile gets none.
    const owner = session.active?.key;
    for (const file of files) {
      const key = crypto.randomUUID();
      const image = inline || file.type.startsWith("image/");
      const filename = file.name || (image ? "pasted-image.png" : "file");
      // Inline images count as uploads too, so Send waits for them.
      setUploads((list) => [...list, { key, filename, size: file.size, loaded: 0 }]);
      const id = await stage(file, key).catch(() => null);
      if (!id) {
        setUploads((list) => list.map((u) => (u.key === key ? { ...u, failed: true } : u)));
        continue;
      }
      setUploads((list) => list.filter((u) => u.key !== key));
      if (session.active?.key !== owner) continue;
      const contentType = file.type || "application/octet-stream";
      const current = session.active?.attachments ?? [];
      const att = {
        id,
        filename,
        contentType,
        size: file.size,
        ...(inline ? { contentId: id } : {}),
      };
      void session.update({ attachments: [...current, att] });
      if (inline)
        editor.current?.insertImage({
          contentId: id,
          alt: filename,
          previewUrl: URL.createObjectURL(file),
        });
    }
  };
  const pick = async () => {
    if (!port) return;
    const picked = await port.pickAttachments();
    if (picked.length === 0) return;
    const current = session.active?.attachments ?? [];
    void session.update({
      attachments: [
        ...current,
        ...picked.map((f) => ({ ...f, contentType: "application/octet-stream" })),
      ],
    });
  };
  return {
    uploads,
    dismiss: (key: string) => setUploads((list) => list.filter((u) => u.key !== key)),
    onFiles: (images: File[], others: File[]) => {
      if (inlineImagesSupported(port)) {
        void add(images, true);
        void add(others, false);
      } else void add([...images, ...others], false);
    },
    pick: port ? () => void pick() : undefined,
  };
}

/** The body: the editor's HTML and text with the From address's signature after them. */
export function useBody(p: BodyProps, alias: MailAlias | null) {
  const { session, state } = p;
  const [initialHtml] = useState(() => swapSignature(state.bodyHtml, null));
  // A reopened draft's open blanks count from the start (Send still asks about them).
  const [openBlanks, setOpenBlanks] = useState(
    () => initialHtml.match(/data-moduo-blank="open"/g)?.length ?? 0,
  );
  const latest = useRef<{ html: string; text: string }>({
    html: initialHtml,
    text: htmlToPlainText(initialHtml),
  });
  const sigText = (a: MailAlias | null) =>
    a?.signatureHtml.trim() ? htmlToPlainText(a.signatureHtml) : "";
  const compose = (html: string, text: string, a: MailAlias | null) => {
    const sig = sigText(a);
    // The signature closes what you wrote, after any quote you made (W8).
    return {
      bodyHtml: swapSignature(html, a, { atEnd: true }),
      bodyText: sig ? `${text}\n\n${sig}` : text,
    };
  };
  const onChange = (c: ComposerBodyChange) => {
    latest.current = { html: c.html, text: c.text };
    setOpenBlanks(c.openBlanks);
    const current = session.active;
    // An inline image taken out of the body leaves the attachments too.
    const kept = new Set(c.images);
    const attachments = (current?.attachments ?? []).filter(
      (a) => !a.contentId || kept.has(a.contentId),
    );
    const patch = compose(c.html, c.text, alias);
    void session.update(
      attachments.length === (current?.attachments.length ?? 0) ? patch : { ...patch, attachments },
    );
  };
  return { initialHtml, openBlanks, onChange, latest, compose };
}

/** From: the address, its signature and its automatic Bcc move together (15 b, 16 b). */
export function useFrom(p: BodyProps, body: ReturnType<typeof useBody>) {
  const { session, state } = p;
  const alias = p.aliases.find((a) => a.address === state.fromAddr) ?? null;
  const applyAuto = (bcc: string, prev: readonly string[], next: readonly string[]) => {
    let out = bcc;
    for (const addr of prev) {
      const at = splitEntries(out).findIndex((e) => addressEmail(e) === addr.toLowerCase());
      if (at >= 0) out = removeEntryAt(out, at);
    }
    for (const addr of next) out = addEntry(out, addr);
    return out;
  };
  // A new email (or a forward) gets the address's automatic Bcc once; a reply doesn't,
  // as #reply draws it (16 b names it under New email; replies too is a proposed call).
  const fresh = state.kind === "new" || state.kind === "forward";
  const autoKey = state.key;
  const seeded = useRef<string | null>(null);
  useEffect(() => {
    if (seeded.current === autoKey) return;
    seeded.current = autoKey;
    const want = fresh ? (alias?.autoBcc ?? []) : [];
    if (state.autoBcc !== undefined || want.length === 0) return;
    // A saved draft keeps its Bcc as saved (an automatic Bcc removed from it stays off);
    // the ones still there read "added by this account".
    if (state.draftId) {
      const has = new Set(splitEntries(state.bcc).map(addressEmail));
      void session.update({ autoBcc: want.filter((a) => has.has(a.toLowerCase())) });
      return;
    }
    void session.update({ bcc: applyAuto(state.bcc, [], want), autoBcc: [...want] });
  });
  const pick = (next: MailAlias) => {
    const { html, text } = body.latest.current;
    const prevAuto = state.autoBcc ?? [];
    const nextAuto = fresh ? (next.autoBcc ?? []) : [];
    void session.update({
      accountId: next.accountId || state.accountId,
      fromAddr: next.address,
      fromName: next.name || state.fromName,
      ...body.compose(html, text, next),
      bcc: applyAuto(state.bcc, prevAuto, nextAuto),
      autoBcc: [...nextAuto],
    });
  };
  return { alias, pick };
}

/** Groups in a field: their people's addresses sit in it, one chip draws them. */
export function useGroups(p: BodyProps) {
  const { session, state } = p;
  const groups = state.groups ?? [];
  const pickGroup = (field: "to" | "cc", g: RecipientGroup) => {
    if (groups.some((x) => x.id === g.id)) return;
    const withAddress = g.members.filter((m) => m.email);
    let value = state[field];
    for (const m of withAddress) value = addEntry(value, personEntry(m));
    const next: ComposeGroup = {
      id: g.id,
      name: g.name,
      field,
      members: g.members.map((m) => ({ ...m })),
    };
    void session.update({ [field]: value, groups: [...groups, next] });
  };
  const removeGroup = (id: string) => {
    const g = groups.find((x) => x.id === id);
    if (!g) return;
    let value = state[g.field];
    for (const m of g.members.filter((x) => x.email)) {
      const at = splitEntries(value).findIndex((e) => addressEmail(e) === m.email.toLowerCase());
      if (at >= 0) value = removeEntryAt(value, at);
    }
    void session.update({ [g.field]: value, groups: groups.filter((x) => x.id !== id) });
  };
  const suggest = (q: string) => {
    const low = q.toLowerCase();
    return p.groups.filter(
      (g) => g.name.toLowerCase().includes(low) && !groups.some((x) => x.id === g.id),
    );
  };
  /** "Mia Holm has no address, left out." for a member without one. */
  const leftOut = groups.flatMap((g) => g.members.filter((m) => !m.email).map((m) => m.name));
  return { groups, pickGroup, removeGroup, suggest, leftOut };
}

export function useBookingLinks(load: MailComposerV4Props["loadBookingLinks"]) {
  const [links, setLinks] = useState<BookingLink[] | null>(load ? null : []);
  useEffect(() => {
    if (!load) return;
    let gone = false;
    void load().then(
      (l) => !gone && setLinks(l),
      () => !gone && setLinks([]),
    );
    return () => {
      gone = true;
    };
  }, [load]);
  return links;
}

type Pending = { done: boolean; atMs?: number } | null;

/** Send, Send & Done and Send later, with what can stop them on the way. */
export function useSending(
  p: BodyProps,
  body: ReturnType<typeof useBody>,
  files: ReturnType<typeof useFiles>,
  editor: { current: ComposerEditorApi | null },
) {
  const { session, state } = p;
  const [error, setError] = useState<string | null>(null);
  const [askBlanks, setAskBlanks] = useState<Pending>(null);
  const [waiting, setWaiting] = useState<Pending>(null);
  const [sizeFail, setSizeFail] = useState(false);
  const live = files.uploads.filter((u) => !u.failed);
  const broken = files.uploads.some((u) => u.failed);
  /** Sends (or schedules); true once it went to the Outbox. */
  const run = async (opts: NonNullable<Pending>, force = false): Promise<boolean> => {
    setError(null);
    if (broken) {
      setError("A file couldn't be added. Remove it or add it again, then send.");
      return false;
    }
    if (live.length > 0) {
      setWaiting(opts);
      return false;
    }
    if (!force && body.openBlanks > 0) {
      setAskBlanks(opts);
      return false;
    }
    setAskBlanks(null);
    if (p.sizeLimit) {
      const size = checkSendSize(state.attachments, new Blob([state.bodyHtml]).size, p.sizeLimit);
      if (!size.ok) {
        setSizeFail(true);
        return false;
      }
    }
    try {
      // Explicit either way: v4 has Send and Send & Done side by side, so Settings'
      // "Done on send" doesn't turn a plain Send into Send & Done (proposed call).
      const res =
        opts.atMs !== undefined
          ? await session.schedule(opts.atMs)
          : await session.send(p.sizeLimit, { done: opts.done });
      if (!res.ok) setError(res.reason);
      return res.ok;
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Couldn't send it. It's still here.");
      return false;
    }
  };
  // "Sends when the upload finishes"; a file that couldn't be added stops it.
  const uploading = live.length > 0;
  useEffect(() => {
    if (!waiting || uploading) return;
    const opts = waiting;
    setWaiting(null);
    void run(opts);
  });
  return {
    error,
    askBlanks,
    waiting,
    sizeFail,
    clearSizeFail: () => setSizeFail(false),
    fail: (message: string) => setError(message),
    send: (done = false) => void run({ done }),
    /** Mail v4's Set aside: Send & Done, answering whether it went. */
    sendDone: () => run({ done: true }),
    sendAnyway: () => askBlanks && void run(askBlanks, true),
    keepWriting: () => {
      setAskBlanks(null);
      editor.current?.selectOpenBlank();
    },
    schedule: (atMs: number) => void run({ done: false, atMs }),
  };
}

/** The Send row sticks over the reader's bottom: the line being written stays above it. */
export function useCaretClear(inline: boolean, section: { current: HTMLElement | null }) {
  return () => {
    if (!inline) return;
    const sel = window.getSelection();
    const host = section.current;
    if (!sel || !host || !host.contains(sel.anchorNode)) return;
    const caret = caretRect();
    const row = host.querySelector("[data-composer-send-row]")?.getBoundingClientRect();
    const scroller = host.closest(".pane-scroll");
    if (!caret || !row || !scroller || caret.height === 0) return;
    const overlap = caret.bottom + 12 - row.top;
    if (overlap > 0) scroller.scrollTop += overlap;
  };
}

/** A template fills the recipients, the subject of a new email, the body and its files. */
export function useApplyTemplate(p: BodyProps, editor: { current: ComposerEditorApi | null }) {
  const { session, state } = p;
  return (t: V4Template) => {
    const ctx = {
      recipient: snippetRecipient(state.to, p.contacts),
      me: { name: state.fromName ?? "", email: state.fromAddr },
      subject: state.subject,
    };
    let to = state.to;
    for (const addr of t.to) to = addEntry(to, addr);
    let cc = state.cc;
    for (const addr of t.cc) cc = addEntry(cc, addr);
    const fresh = (state.kind === "new" || state.kind === "forward") && !state.subject.trim();
    const subject = t.subject && fresh ? templateSubject(t.subject, ctx) : state.subject;
    // A template's files are named, not stored: stand-ins until the engine can keep them.
    const added = t.files.map((f) => ({
      id: `template-file:${t.id}:${f.filename}`,
      filename: f.filename,
      contentType: "application/octet-stream",
      size: f.size,
    }));
    void session.update({ to, cc, subject, attachments: [...state.attachments, ...added] });
    editor.current?.insertTemplate(templateLines(t.body, ctx));
  };
}

/** The size banner's two ways out: Remove attachment, and Share as a link. */
export function useFailureActions(
  p: BodyProps,
  sending: ReturnType<typeof useSending>,
  editor: { current: ComposerEditorApi | null },
) {
  const { session, state } = p;
  const largest = () => {
    const list = state.attachments.filter((a) => !a.contentId);
    return list.reduce<(typeof list)[number] | null>(
      (best, a) => (!best || (a.size ?? 0) > (best.size ?? 0) ? a : best),
      null,
    );
  };
  // The attachments as they are now (an upload may have landed since this render).
  const drop = (id: string) =>
    void session.update({
      attachments: (session.active?.attachments ?? []).filter((a) => a.id !== id),
      lastError: null,
    });
  const removeLargest = () => {
    const big = largest();
    sending.clearSizeFail();
    if (big) drop(big.id);
  };
  const share = p.port?.shareAttachmentLink?.bind(p.port);
  const shareLink = share
    ? () => {
        const big = largest();
        if (!big) return;
        void share({ accountId: state.accountId, id: big.id, filename: big.filename }).then(
          ({ url }) => {
            sending.clearSizeFail();
            editor.current?.appendText(`${big.filename}: ${url}`);
            drop(big.id);
          },
          (e: unknown) =>
            sending.fail(
              e instanceof Error && e.message ? e.message : "Couldn't share the file as a link.",
            ),
        );
      }
    : undefined;
  return { removeLargest, shareLink };
}

/** ⌘↵ Send, ⌘⇧↵ Send & Done, ⌘⇧L Send later, ⌘; Template, ⌘⇧D pop out or put back, Esc. */
export function useComposerKeys(
  p: BodyProps,
  sending: ReturnType<typeof useSending>,
  open: { later: () => void; template: () => void; remind?: () => void },
) {
  const popped = p.mode === "popped";
  return (e: KeyboardEvent) => {
    // Keys from a menu's portal bubble here through React: they're the menu's.
    if (e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    const act = (run: () => void) => {
      e.preventDefault();
      run();
    };
    if (mod && key === "enter") act(() => sending.send(e.shiftKey && !popped));
    else if (mod && e.shiftKey && key === "l" && p.port?.scheduleSend) act(open.later);
    else if (mod && !e.shiftKey && key === ";") act(open.template);
    // ⌘⇧H: Remind me if no reply (call 157), on a reply where it can be set.
    else if (mod && e.shiftKey && key === "h" && open.remind) act(open.remind);
    else if (mod && e.shiftKey && key === "d") act(() => (popped ? p.onPutBack : p.onPopOut)?.());
    else if (e.key === "Escape") act(() => void p.session.close({ keepDraft: true }));
  };
}
