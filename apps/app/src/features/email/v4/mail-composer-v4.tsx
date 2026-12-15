// Mail v4's composer (specs/mail-v4.md §4–§5; #reply, #templates, #snippets, #book,
// #new-email, #send-failed, 2a:composer-long, 2a:composer-uploading,
// 2a:composer-offline, 2a:composer-from, #popped). One component in three places:
// under the conversation (r: cursor in the body, the reader scrolled to it, the Send
// row stuck to the bottom of the reader while you write, 53 a), in the centre as
// "New email", and in the popped-out draft window. It edits the session's active
// compose like today's composer (every change saves the draft); the body is the
// Lexical editor (composer-editor.tsx), the signature sits under it.

import type { MailProvider } from "@contracts/mail";
import { ChevronRight, Expand, ImageIcon, Paperclip, Trash2, X } from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Progress } from "@/components/ui/progress";
import type { MailComposeEngine } from "@/lib/runtime.types.mail-compose";
import { undoToast } from "@/lib/undo-toast";
import { cn } from "@/lib/utils";

import { addressEmail, htmlToPlainText } from "../compose";
import { splitEntries } from "../compose/address-list";
import type { MailAlias } from "../compose/aliases";
import { takeBarTemplate } from "../compose/bar-compose";
import { fileSize } from "../compose/composer-parts";
import type { FromAccount } from "../compose/from-line";
import type { ComposeQuote } from "../compose/quote";
import {
  type Person,
  RecipientField,
  type RecipientGroup,
  type SuggestPeople,
} from "../compose/recipient-field";
import type { ComposeSession, ComposeState } from "../compose/session";
import { checkSendSize, type SendLimit } from "../compose/size-limit";
import { type MailSnippet, snippetRecipient } from "../compose/snippets";
import { KEYED_TOAST } from "../ui/mail-toast";
import { type BookingLink, ComposerEditor, type ComposerEditorApi } from "./composer-editor";
import {
  type Upload,
  useApplyTemplate,
  useBody,
  useBookingLinks,
  useCaretClear,
  useComposerKeys,
  useFailureActions,
  useFiles,
  useFrom,
  useGroups,
  useSending,
} from "./composer-hooks";
import { V4FromPicker, V4TemplatePicker } from "./composer-pickers";
import {
  type ComposerRemind,
  ComposerRemindMenu,
  ComposerRemindNote,
  useComposerRemind,
} from "./composer-remind";
import { keyText } from "./keys-platform";
import {
  V4ComposerBanner,
  V4OfflineBanner,
  V4SendFailedBanner,
  v4SendFailure,
} from "./send-failed-banner";
import { V4SendLaterMenu } from "./send-later-menu";
import { unfilledQuestion, type V4Template } from "./templates";

/** `aside`: a Set aside card's reply box (MV4-6): the body alone, no fields or Send row;
 *  the bar's Send & next (⌘↵) sends it and marks the email Done. */
export type V4ComposerMode = "inline" | "column" | "popped" | "aside";

/** What Set aside's page drives in its open reply box. */
export type V4AsideHandle = {
  /** Sends and marks the email Done; with nothing written the caret goes into the box.
   *  Answers whether it went. */
  sendNext(): Promise<boolean>;
  focus(): void;
};

export type MailComposerV4Props = {
  session: ComposeSession;
  mode: V4ComposerMode;
  port: MailComposeEngine | null;
  aliases: readonly MailAlias[];
  accounts: readonly FromAccount[];
  snippets: readonly MailSnippet[];
  templates: readonly V4Template[];
  contacts: readonly Person[];
  suggestPeople?: SuggestPeople;
  /** Contacts groups a recipient field offers (16 b). */
  groups: readonly RecipientGroup[];
  /** The person's booking links for `/book` (30 b), read when the composer opens. */
  loadBookingLinks?: () => Promise<BookingLink[]>;
  onOpenCalendar?: () => void;
  sizeLimit: SendLimit | null;
  provider: MailProvider | null;
  offline: boolean;
  spellCheck: boolean;
  now: () => number;
  /** ⌘⇧D and the pop-out button: the draft into its own window, or back. */
  onPopOut?: () => void;
  onPutBack?: () => void;
  /** `aside`: filled with the box's Send & next and focus. */
  asideRef?: { current: V4AsideHandle | null };
  /** `aside`: Esc in the box gives the keyboard back to the card. */
  onEscape?: () => void;
};

function useActive(session: ComposeSession): ComposeState | null {
  return useSyncExternalStore(session.subscribe, () => session.active);
}

export function MailComposerV4(props: MailComposerV4Props) {
  const active = useActive(props.session);
  if (!active) return null;
  return <ComposerV4Body key={active.key} {...props} state={active} />;
}

export type BodyProps = MailComposerV4Props & { state: ComposeState };

/** The keys as this platform writes them. */
function keys() {
  return {
    send: keyText("⌘↵"),
    done: keyText("⌘⇧↵"),
    later: keyText("⌘⇧L"),
    template: keyText("⌘;"),
    pop: keyText("⌘⇧D"),
  };
}

/** "Reply", "Reply all", "Forward", "New email": the composer's accessible name. */
export function v4ComposerLabel(kind: ComposeState["kind"]): string {
  if (kind === "reply") return "Reply";
  if (kind === "reply-all") return "Reply all";
  if (kind === "forward") return "Forward";
  return "New email";
}

function FieldRow(props: { label: string; children: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="flex min-h-(--ctrl-h) items-center gap-2 border-b border-hairline px-3.5 text-sm text-muted-foreground">
      <span className="shrink-0">{props.label}</span>
      <span className="flex min-w-0 flex-1 items-center">{props.children}</span>
      {props.trailing}
    </div>
  );
}

function savedText(state: ComposeState): string {
  if (state.lastError) return "In Outbox, not sent";
  return state.saved === "none" ? "" : "Saved";
}

function ComposerFields(
  p: BodyProps & {
    from: ReturnType<typeof useFrom>;
    grp: ReturnType<typeof useGroups>;
    fromOpen: boolean;
    setFromOpen: (o: boolean) => void;
  },
) {
  const { session, state, from } = p;
  const groups = p.grp;
  const [reveal, setReveal] = useState(false);
  const showCc = reveal || !!state.cc.trim() || groups.groups.some((g) => g.field === "cc");
  const showBcc = reveal || !!state.bcc.trim();
  const shared = { suggest: p.suggestPeople, contacts: p.contacts };
  const subject = state.kind === "new" || state.kind === "forward";
  // To, Cc, Bcc, Subject, then From only when there's a choice of address (Mike's list 21):
  // with one account it said what you already knew, first.
  const fromChoice = p.accounts.length > 1 || p.aliases.length > 0;
  const saved = (
    <span className="shrink-0 text-xs whitespace-nowrap text-subtle-foreground">
      {savedText(state)}
    </span>
  );
  const fromRow = (
    <FieldRow label="From">
      <V4FromPicker
        aliases={p.aliases}
        accounts={p.accounts}
        fromAddr={state.fromAddr}
        accountId={state.accountId}
        addressedTo={state.addressedTo ?? []}
        onPick={from.pick}
        open={p.fromOpen}
        onOpenChange={p.setFromOpen}
      />
    </FieldRow>
  );
  return (
    <>
      <RecipientField
        label="To"
        value={state.to}
        onChange={(to) => void session.update({ to })}
        autoFocus={p.mode === "column" && !state.to}
        groups={groups.groups.filter((g) => g.field === "to")}
        onRemoveGroup={groups.removeGroup}
        groupSuggest={groups.suggest}
        onPickGroup={(g) => groups.pickGroup("to", g)}
        trailing={
          <>
            {saved}
            {showCc && showBcc ? null : (
              <Button variant="ghost" size="sm" onClick={() => setReveal(true)}>
                Cc Bcc
              </Button>
            )}
          </>
        }
        {...shared}
      />
      <LeftOut names={groups.leftOut} />
      {showCc ? (
        <RecipientField
          label="Cc"
          value={state.cc}
          onChange={(cc) => void session.update({ cc })}
          groups={groups.groups.filter((g) => g.field === "cc")}
          onRemoveGroup={groups.removeGroup}
          groupSuggest={groups.suggest}
          onPickGroup={(g) => groups.pickGroup("cc", g)}
          {...shared}
        />
      ) : null}
      {showBcc ? <BccRow {...p} /> : null}
      {subject ? <SubjectRow session={session} value={state.subject} /> : null}
      {fromChoice ? fromRow : null}
    </>
  );
}

/** Bcc, with the From address's automatic Bcc and its note (16 b). */
function BccRow(p: BodyProps) {
  const { session, state } = p;
  const autoBcc = state.autoBcc ?? [];
  return (
    <RecipientField
      label="Bcc"
      value={state.bcc}
      onChange={(bcc) => {
        // An automatic Bcc you removed stays off for this email.
        const left = new Set(splitEntries(bcc).map(addressEmail));
        void session.update({ bcc, autoBcc: autoBcc.filter((a) => left.has(a)) });
      }}
      auto={autoBcc.length ? { emails: autoBcc, note: "added by this account" } : undefined}
      suggest={p.suggestPeople}
      contacts={p.contacts}
    />
  );
}

function SubjectRow({ session, value }: { session: ComposeSession; value: string }) {
  return (
    <FieldRow label="Subject">
      <Input
        variant="bare"
        size="sm"
        aria-label="Subject"
        placeholder="Subject"
        className="flex-1 text-foreground"
        value={value}
        onChange={(e) => void session.update({ subject: e.target.value })}
      />
    </FieldRow>
  );
}

/** "Mia Holm has no address, left out." for a group member without one. */
function LeftOut({ names }: { names: readonly string[] }) {
  if (names.length === 0) return null;
  return (
    <p className="border-b border-hairline px-3.5 py-1 text-xs text-muted-foreground">
      {`${names.join(", ")} ${names.length === 1 ? "has" : "have"} no address, left out.`}
    </p>
  );
}

/** The files: each a small card with its size; one still uploading has its bar
 *  ("18 of 42 MB", 2a:composer-uploading); the one over the limit is marked. */
function FileTiles(props: {
  files: readonly { id: string; filename: string; size?: number; contentType?: string }[];
  uploads: readonly Upload[];
  largest: string | null;
  onRemove: (id: string) => void;
  onDismiss: (key: string) => void;
}) {
  const list = useRef<HTMLUListElement | null>(null);
  const uploading = props.uploads.length > 0;
  // A file just dropped: its bar comes into view above the Send row.
  useEffect(() => {
    if (uploading) list.current?.scrollIntoView({ block: "nearest" });
  }, [uploading]);
  if (props.files.length === 0 && !uploading) return null;
  const mb = (n: number) => Math.round(n / (1024 * 1024));
  const icon = (type: string | undefined) =>
    type?.startsWith("image/") ? (
      <ImageIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
    ) : (
      <Paperclip aria-hidden className="size-3 shrink-0 text-muted-foreground" />
    );
  return (
    <ul
      ref={list}
      aria-label="Attachments"
      className="flex scroll-mb-16 flex-wrap gap-2 px-3.5 pb-2.5"
    >
      {props.files.map((f) => (
        <li
          key={f.id}
          className={cn(
            "group/file flex w-52 items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs",
            props.largest === f.filename ? "border-warning" : "border-border",
          )}
        >
          {icon(f.contentType)}
          <span className="min-w-0 flex-1 truncate text-foreground">{f.filename}</span>
          <span className="shrink-0 text-subtle-foreground tabular-nums">
            {fileSize(f.size ?? 0)}
          </span>
          <IconButton
            label={`Remove ${f.filename}`}
            icon={X}
            tooltip={null}
            className="-my-1 size-4 opacity-0 group-hover/file:opacity-100 focus-visible:opacity-100"
            onClick={() => props.onRemove(f.id)}
          />
        </li>
      ))}
      {props.uploads.map((u) =>
        u.failed ? (
          <li
            key={u.key}
            className="flex w-52 items-center gap-1.5 rounded-md border border-warning px-2 py-1.5 text-xs"
          >
            <Paperclip aria-hidden className="size-3 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-foreground">{`Couldn't add ${u.filename}`}</span>
            <IconButton
              label={`Remove ${u.filename}`}
              icon={X}
              tooltip={null}
              className="-my-1 size-4"
              onClick={() => props.onDismiss(u.key)}
            />
          </li>
        ) : (
          <li
            key={u.key}
            className="flex w-52 flex-col gap-1 rounded-md border border-border px-2 py-1.5 text-xs"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <Paperclip aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-foreground">{u.filename}</span>
              <span className="shrink-0 text-subtle-foreground tabular-nums">
                {`${mb(u.loaded)} of ${mb(u.size)} MB`}
              </span>
            </span>
            <Progress value={u.loaded} max={u.size} label={`Uploading ${u.filename}`} size="sm" />
          </li>
        ),
      )}
    </ul>
  );
}

/** The banner over the body: a failed send, a size check, offline, or Send's question. */
function ComposerBanner(
  p: BodyProps & {
    sending: ReturnType<typeof useSending>;
    openBlanks: number;
    onShareLink?: () => void;
    onRemoveLargest: () => void;
  },
) {
  const { state, sending } = p;
  const files = state.attachments.filter((a) => !a.contentId);
  let banner: ReactNode = null;
  if (sending.askBlanks) {
    banner = (
      <V4ComposerBanner
        tone="quiet"
        role="alert"
        icon={null}
        actions={
          <>
            <Button size="sm" onClick={sending.sendAnyway} autoFocus>
              Send
            </Button>
            <Button size="sm" variant="secondary" onClick={sending.keepWriting}>
              Keep writing
            </Button>
          </>
        }
      >
        {unfilledQuestion(p.openBlanks)}
      </V4ComposerBanner>
    );
  } else if (state.lastError || sending.sizeFail) {
    const failure = v4SendFailure(
      state.lastError ?? "552 attachment over the limit",
      files,
      p.provider,
      p.sizeLimit?.bytes ?? null,
    );
    banner = (
      <V4SendFailedBanner
        failure={failure}
        onShareLink={p.onShareLink}
        onRemoveAttachment={p.onRemoveLargest}
        onRetry={() => p.sending.send(false)}
      />
    );
  } else if (p.offline) banner = <V4OfflineBanner />;
  if (!banner) return null;
  return <div className="px-3.5 pt-2.5">{banner}</div>;
}

function SendRow(
  p: BodyProps & {
    sending: ReturnType<typeof useSending>;
    files: ReturnType<typeof useFiles>;
    laterOpen: boolean;
    setLaterOpen: (o: boolean) => void;
    tplOpen: boolean;
    setTplOpen: (o: boolean) => void;
    onTemplate: (t: V4Template) => void;
    onTemplateClosed: () => void;
    remind: ComposerRemind;
  },
) {
  const k = keys();
  const popped = p.mode === "popped";
  const hint =
    p.sending.waiting || p.files.uploads.length > 0 ? "Sends when the upload finishes" : null;
  // Under the reader's narrow widths the keys and the hint give way; the popped-out
  // window always shows them (#popped).
  const fold = popped ? "" : "@max-2xl:hidden";
  // Narrower still (Split's reader), Send later and Template keep only their icons.
  const narrow = popped ? undefined : "@max-xl:sr-only";
  // A hint ("Sends when the upload finishes") takes the room the secondary buttons'
  // keys had; the popped-out window is too narrow for them beside its own row's hint.
  const kbd = (text: string) =>
    hint || popped ? null : (
      <Kbd tone="inherit" className={fold}>
        {text}
      </Kbd>
    );
  return (
    <div
      data-composer-send-row
      className={cn(
        "flex min-w-0 flex-nowrap items-center gap-1 border-t border-hairline bg-card px-2.5 py-2",
        p.mode === "inline" && "sticky bottom-0 z-10 rounded-b-lg",
      )}
    >
      <Button className="gap-1.5 px-3" onClick={() => p.sending.send(false)}>
        Send
        <Kbd tone="inherit" className={fold}>
          {k.send}
        </Kbd>
      </Button>
      {popped ? null : (
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 px-2"
          onClick={() => p.sending.send(true)}
        >
          Send & Done
          {kbd(k.done)}
        </Button>
      )}
      {p.port?.scheduleSend ? (
        <V4SendLaterMenu
          open={p.laterOpen}
          onOpenChange={p.setLaterOpen}
          nowMs={p.now()}
          onPick={p.sending.schedule}
          keyHint={kbd(k.later)}
          labelClass={narrow}
        />
      ) : null}
      <V4TemplatePicker
        open={p.tplOpen}
        onOpenChange={p.setTplOpen}
        templates={p.templates}
        onPick={(t) => {
          p.setTplOpen(false);
          p.onTemplate(t);
        }}
        keyHint={kbd(k.template)}
        onClosed={p.onTemplateClosed}
        labelClass={narrow}
      />
      {p.files.pick ? (
        <IconButton label="Attach a file" icon={Paperclip} onClick={p.files.pick} />
      ) : null}
      <ComposerRemindMenu remind={p.remind} now={p.now} />
      <span className="flex min-w-0 flex-1 px-1">
        <ComposerRemindNote remind={p.remind} state={p.state} now={p.now} />
      </span>
      {hint ? (
        <span className={cn("truncate text-xs text-subtle-foreground", fold)}>{hint}</span>
      ) : null}
      {popped || !p.onPopOut ? null : (
        <IconButton
          label={`Pop out (${k.pop})`}
          tooltip={`Pop out ${k.pop}`}
          icon={Expand}
          onClick={p.onPopOut}
        />
      )}
      <IconButton
        label="Discard draft"
        icon={Trash2}
        onClick={() => void discardWithUndo(p.session)}
      />
    </div>
  );
}

/** Discard draft closes it at once, with Undo; the draft is deleted once the toast goes (W23). */
export async function discardWithUndo(session: ComposeSession) {
  const d = await session.discard();
  if (!d) return;
  undoToast("Draft discarded", {
    onUndo: () => void d.restore(),
    onCommit: () => void d.commit(),
    className: KEYED_TOAST,
  });
}

/** The original under a reply or a forward, folded: it goes after the signature (W2). */
function QuoteToggle({ quote }: { quote: ComposeQuote }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3" data-composer-quote={quote.kind}>
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        className="-ml-2 gap-1 px-2 text-muted-foreground"
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronRight aria-hidden className={cn(open && "rotate-90")} />
        {quote.kind === "forward" ? "Forwarded message" : "Quoted text"}
      </Button>
      {open ? (
        <p className="mt-1 border-l border-border pl-3 text-sm whitespace-pre-line text-muted-foreground">
          {quote.text}
        </p>
      ) : null}
    </div>
  );
}

function PutBackRow({ onPutBack }: { onPutBack?: () => void }) {
  if (!onPutBack) return null;
  return (
    <div className="flex items-center gap-2 border-t border-border py-1.5 pr-2.5 pl-3.5">
      {/* In the frame this sits in the Send row; the window is too narrow for both. */}
      <span className="min-w-0 flex-1 truncate text-xs text-subtle-foreground">
        Closing keeps it in Drafts
      </span>
      <Button variant="ghost" size="sm" className="gap-1.5" onClick={onPutBack}>
        Put back
        <Kbd tone="inherit">{keys().pop}</Kbd>
      </Button>
    </div>
  );
}

/**
 * Where the caret starts: in the reply's body; in a new email's once it has a recipient
 * (else in To). Popped out, the draft waits in its window and the keys go back to
 * triage; a failed reply that opened by itself (`quiet`) leaves them where they were.
 */
function bodyTakesFocus(mode: V4ComposerMode, state: ComposeState): boolean {
  if (mode === "inline" || mode === "aside") return !state.quiet;
  return mode === "column" && !!state.to;
}

/** The file the size check names as over the provider's limit, if any. */
function oversizeFile(state: ComposeState, limit: SendLimit | null) {
  const over = limit
    ? checkSendSize(state.attachments, new Blob([state.bodyHtml]).size, limit)
    : null;
  return over && !over.ok ? over.largest : null;
}

/** The signature (it sits under the body, outside the editor) and the folded original. */
function BodyTail({
  signatureHtml,
  quote,
}: {
  signatureHtml: string | undefined;
  quote: ComposeQuote | null | undefined;
}) {
  const sigText = htmlToPlainText(signatureHtml ?? "");
  return (
    <>
      {sigText ? (
        <p className="mt-3 text-sm whitespace-pre-line text-muted-foreground">{sigText}</p>
      ) : null}
      {quote ? <QuoteToggle quote={quote} /> : null}
    </>
  );
}

/** Under the files: what a forward or a copy can't bring, and why a send failed. */
function BodyNotes({ notice, error }: { notice: string | null | undefined; error: ReactNode }) {
  return (
    <>
      {notice ? <p className="px-3.5 pb-2 text-xs text-muted-foreground">{notice}</p> : null}
      {error ? (
        <p role="alert" className="px-3.5 pb-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </>
  );
}

function ComposerV4Body(p: BodyProps) {
  const { session, state } = p;
  const editor = useRef<ComposerEditorApi | null>(null);
  const section = useRef<HTMLElement | null>(null);
  const files = useFiles(p, editor);
  const aliasNow = p.aliases.find((a) => a.address === state.fromAddr) ?? null;
  const body = useBody(p, aliasNow);
  const from = useFrom(p, body);
  const groups = useGroups(p);
  const sending = useSending(p, body, files, editor);
  const bookingLinks = useBookingLinks(p.loadBookingLinks);
  const [laterOpen, setLaterOpen] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [fromOpen, setFromOpen] = useState(false);
  const inline = p.mode === "inline";
  const label = v4ComposerLabel(state.kind);
  const keepCaretClear = useCaretClear(inline, section);
  const applyTemplate = useApplyTemplate(p, editor);
  const failure = useFailureActions(p, sending, editor);
  const remind = useComposerRemind(session, state);
  const onKeyDown = useComposerKeys(p, sending, {
    later: () => setLaterOpen(true),
    template: () => setTplOpen(true),
    remind: remind.on ? remind.ask : undefined,
  });

  // The bar's New → Email from a template (SN-10): applied once, as ⌘; applies one.
  const fresh = state.kind === "new";
  useEffect(() => {
    if (!fresh) return;
    const t = takeBarTemplate();
    if (t) applyTemplate(t);
    // Once, when the new email opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // r: the reader scrolls to the reply (its top 10rem down, as the frame does).
  useEffect(() => {
    if (inline) section.current?.scrollIntoView({ block: "start" });
  }, [inline]);
  // r again on a conversation whose reply is open: back into it (W4).
  const focusSeq = state.focusSeq ?? 0;
  useEffect(() => {
    if (!focusSeq) return;
    section.current?.scrollIntoView({ block: "start" });
    editor.current?.focus();
  }, [focusSeq]);

  // Set aside's box: Send & next sends only what was written (never a blank reply).
  const sendNext = async () => {
    const blank = !body.latest.current.text.trim() && state.attachments.length === 0;
    if (!blank) return sending.sendDone();
    editor.current?.focus();
    return false;
  };
  const sendNextRef = useRef(sendNext);
  useEffect(() => {
    sendNextRef.current = sendNext;
  });
  const { asideRef, ...base } = p;
  useEffect(() => {
    if (!asideRef) return;
    asideRef.current = {
      sendNext: () => sendNextRef.current(),
      focus: () => editor.current?.focus(),
    };
    return () => {
      asideRef.current = null;
    };
  }, [asideRef]);
  if (p.mode === "aside")
    return (
      <AsideBox
        {...base}
        editorRef={editor}
        body={body}
        files={files}
        sending={sending}
        failure={failure}
        onSendNext={sendNext}
        bookingLinks={bookingLinks}
      />
    );
  return (
    <section
      ref={section}
      aria-label={label}
      data-composer-v4={p.mode}
      className={cn(
        "@container flex flex-col bg-card",
        p.mode !== "popped" && "scroll-mt-40 rounded-lg border border-border",
      )}
      onKeyDown={onKeyDown}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        if (e.defaultPrevented || e.dataTransfer.files.length === 0) return;
        e.preventDefault();
        files.onFiles([], [...e.dataTransfer.files]);
      }}
    >
      <ComposerFields
        {...p}
        from={from}
        grp={groups}
        fromOpen={fromOpen}
        setFromOpen={setFromOpen}
      />
      <ComposerBanner
        {...p}
        openBlanks={body.openBlanks}
        sending={sending}
        onShareLink={failure.shareLink}
        onRemoveLargest={failure.removeLargest}
      />
      <div
        className={cn(
          "px-3.5 py-3",
          p.mode === "column" && "min-h-56",
          p.mode === "popped" && "max-h-72 overflow-y-auto",
        )}
      >
        <ComposerEditor
          initialHtml={body.initialHtml}
          label={`${label} text`}
          placeholder={state.kind === "forward" ? "Add a note" : ""}
          autoFocus={bodyTakesFocus(p.mode, state)}
          spellCheck={p.spellCheck}
          onChange={body.onChange}
          onTyped={keepCaretClear}
          onFiles={files.onFiles}
          snippets={p.snippets}
          snippetCtx={{
            recipient: snippetRecipient(state.to, p.contacts),
            me: { name: state.fromName ?? "", email: state.fromAddr },
          }}
          bookingLinks={bookingLinks}
          onOpenCalendar={p.onOpenCalendar}
          apiRef={editor}
        />
        <BodyTail signatureHtml={aliasNow?.signatureHtml} quote={state.quote} />
      </div>
      <FileTiles
        files={state.attachments.filter((a) => !a.contentId)}
        uploads={files.uploads}
        largest={oversizeFile(state, p.sizeLimit)}
        onRemove={(id) => {
          // The file the size check named is gone: its banner goes with it.
          sending.clearSizeFail();
          void session.update({ attachments: state.attachments.filter((a) => a.id !== id) });
        }}
        onDismiss={files.dismiss}
      />
      <BodyNotes notice={state.notice} error={sending.error} />
      <SendRow
        {...p}
        sending={sending}
        files={files}
        laterOpen={laterOpen}
        setLaterOpen={setLaterOpen}
        tplOpen={tplOpen}
        setTplOpen={setTplOpen}
        onTemplate={applyTemplate}
        onTemplateClosed={() => editor.current?.focus()}
        remind={remind}
      />
      {p.mode === "popped" ? <PutBackRow onPutBack={p.onPutBack} /> : null}
    </section>
  );
}

/** A Set aside card's reply (MV4-6): its banner, then the box ("Reply…", or the saved
 *  draft marked "Draft"); no fields and no Send row, the bar's mode has Send & next. */
function AsideBox(
  p: BodyProps & {
    editorRef: { current: ComposerEditorApi | null };
    body: ReturnType<typeof useBody>;
    files: ReturnType<typeof useFiles>;
    sending: ReturnType<typeof useSending>;
    failure: ReturnType<typeof useFailureActions>;
    onSendNext: () => Promise<boolean>;
    bookingLinks: ReturnType<typeof useBookingLinks>;
  },
) {
  const { state, session, body, sending } = p;
  const [written, setWritten] = useState(() => !!body.latest.current.text.trim());
  const files = state.attachments.filter((a) => !a.contentId);
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key === "Enter") {
      e.preventDefault();
      void p.onSendNext();
    } else if (e.key === "Escape") {
      e.preventDefault();
      p.onEscape?.();
    }
  };
  return (
    <section
      aria-label="Reply"
      data-composer-v4="aside"
      className="flex flex-col gap-2"
      onKeyDown={onKeyDown}
    >
      <ComposerBanner
        {...p}
        openBlanks={body.openBlanks}
        sending={sending}
        onShareLink={p.failure.shareLink}
        onRemoveLargest={p.failure.removeLargest}
      />
      <div
        data-aside-box
        className={cn(
          "flex min-h-16 items-baseline gap-2 rounded-md border px-3 py-2.5 text-sm",
          written || state.saved !== "none"
            ? "border-border bg-muted"
            : "border-dashed border-border",
        )}
      >
        {state.saved !== "none" ? (
          <span className="shrink-0 text-2xs font-semibold text-muted-foreground">Draft</span>
        ) : null}
        <div className="min-w-0 flex-1">
          <ComposerEditor
            initialHtml={body.initialHtml}
            label="Reply text"
            placeholder="Reply…"
            compact
            autoFocus={!state.quiet}
            spellCheck={p.spellCheck}
            onChange={(c) => {
              setWritten(!!c.text.trim());
              body.onChange(c);
            }}
            onFiles={p.files.onFiles}
            snippets={p.snippets}
            snippetCtx={{
              recipient: snippetRecipient(state.to, p.contacts),
              me: { name: state.fromName ?? "", email: state.fromAddr },
            }}
            bookingLinks={p.bookingLinks}
            onOpenCalendar={p.onOpenCalendar}
            apiRef={p.editorRef}
          />
        </div>
      </div>
      <FileTiles
        files={files}
        uploads={p.files.uploads}
        largest={null}
        onRemove={(id) =>
          void session.update({ attachments: state.attachments.filter((a) => a.id !== id) })
        }
        onDismiss={p.files.dismiss}
      />
      {sending.error ? (
        <p role="alert" className="text-sm text-destructive">
          {sending.error}
        </p>
      ) : null}
    </section>
  );
}
