import { useEffect, useId, useRef, useState } from "react";

import {
  AuthCard,
  AuthCardBody,
  AuthCardFooter,
  AuthCardHeader,
} from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMoreBelowRef } from "@/components/ui/menu-scroll";

import { alreadyInLine, INVITE_COPY, inviteDescription, seatsLine, sendInvitesLabel } from "./copy";
import type { InviteRoom } from "./flow";
import {
  addressKey,
  checkRows,
  editRow,
  filledRows,
  type InviteRow,
  pasteRows,
  sendableCount,
  splitPaste,
  tidyRows,
  withEmptyRow,
} from "./invite-rows";
import { StepBar } from "./step-bar";

/** What happened to each address sent: null when it went, else the row's line. */
export type SendResults = Record<string, string | null>;

type Props = {
  madeFor: "duo" | "team";
  workspaceName: string;
  step: number;
  count: number;
  /** The seats left, from the server (AO-S1's `billing_plan_state`). */
  room: InviteRoom;
  /** Addresses already in the workspace (the person's own): their rows aren't sent. */
  known: ReadonlySet<string>;
  /** Addresses with an invite already pending: their rows aren't sent again. */
  invited?: ReadonlySet<string>;
  /** The trial line (call 15a): Invite is the last step for two or a team. */
  trialLine?: string | null;
  /** Sends the rows' addresses, one by one; the page leaves once all went. */
  onSend: (rows: InviteRow[]) => Promise<SendResults>;
  onLater: () => void;
};

const NONE: ReadonlySet<string> = new Set();

const LINK_CLASS =
  "rounded-sm text-xs text-muted-foreground underline decoration-muted-foreground/60 underline-offset-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50";

/**
 * O4 and O4b, Invite (AO-6; calls 16a, 33a; frames O4 and O4b in
 * .design/auth-onboarding/prototypes/round-4.html). A row per address and
 * always one empty row at the end ("Add another, or paste a list"): typing
 * in it adds the next, and a pasted list fills a row per address. Past five
 * rows the list scrolls inside the card, so the buttons never move. Every
 * invite is for one address: there's no copy-link control.
 */
export function InviteStep({
  madeFor,
  workspaceName,
  step,
  count,
  room,
  known,
  invited = NONE,
  trialLine,
  onSend,
  onLater,
}: Props) {
  // No room at all (a plan of one): no row, only the seats line and Later.
  const [rows, setRows] = useState<InviteRow[]>(() => withEmptyRow([], room.free));
  // Invites that went from this step take seats: the room shrinks by them.
  const [sentCount, setSentCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  // The row to focus once the rows it's among have drawn (every setter below also sets rows).
  const focusNext = useRef<string | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  // The list fades at its foot while more rows wait below (the menus' mask).
  const list = useMoreBelowRef<HTMLDivElement>();
  const titleId = useId();

  const free = room.free === null ? null : Math.max(0, room.free - sentCount);
  const filled = filledRows(rows);
  const sendable = sendableCount(rows, known, invited);
  const full = free !== null && filled.length >= free;
  const alreadyIn = alreadyInLine(workspaceName);
  /** Lines that say why a row isn't sent, not that something is wrong. */
  const isNote = (line: string | null) => line === alreadyIn || line === INVITE_COPY.alreadyInvited;
  const noteFor = (value: string) => {
    const key = addressKey(value);
    if (known.has(key)) return alreadyIn;
    return invited.has(key) ? INVITE_COPY.alreadyInvited : null;
  };

  // A paste or a send moves focus to a row that didn't exist a render ago.
  useEffect(() => {
    const id = focusNext.current;
    if (!id) return;
    focusNext.current = null;
    inputs.current.get(id)?.focus();
  });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (sending.current) return;
    const checked = checkRows(
      rows,
      known,
      { invalid: INVITE_COPY.invalid, alreadyIn, alreadyInvited: INVITE_COPY.alreadyInvited },
      invited,
    );
    setRows(checked.rows);
    if (checked.blocked) {
      const first = checked.rows.find((row) => row.error === INVITE_COPY.invalid);
      if (first) focusNext.current = first.id;
      return;
    }
    if (checked.toSend.length === 0) return;
    sending.current = true;
    setBusy(true);
    let results: SendResults = {};
    try {
      results = await onSend(checked.toSend);
    } finally {
      sending.current = false;
      setBusy(false);
    }
    const went = checked.toSend.filter((row) => results[row.id] === null).length;
    const roomNow = free === null ? null : Math.max(0, free - went);
    setSentCount((count) => count + went);
    // Sent rows leave the list; a refused one keeps its address and the reason.
    const kept = checked.rows
      .filter((row) => results[row.id] === undefined || results[row.id] !== null)
      .map((row) =>
        results[row.id] === undefined ? row : { ...row, error: results[row.id] ?? null },
      );
    const next = tidyRows(kept, roomNow);
    setRows(next);
    const refused = next.find((row) => row.error && !isNote(row.error));
    if (refused) focusNext.current = refused.id;
  };

  return (
    <AuthCard width="md" data-slot="invite-step">
      <AuthCardHeader
        mark={false}
        lead={<StepBar step={step} count={count} />}
        title={<span id={titleId}>{INVITE_COPY.title[madeFor]}</span>}
        description={inviteDescription(workspaceName)}
      />
      <form onSubmit={(event) => void submit(event)} noValidate aria-labelledby={titleId}>
        <AuthCardBody>
          <div
            ref={list}
            data-slot="invite-rows"
            // No room at all: no list, so no gap above the seats line.
            hidden={rows.length === 0}
            className="-m-(--invite-rows-pad) flex max-h-(--invite-rows-max-h) flex-col gap-3 overflow-y-auto p-(--invite-rows-pad) no-scrollbar"
          >
            {rows.map((row, i) => {
              const isLast = i === rows.length - 1;
              const empty = row.value.trim() === "";
              const quiet = isNote(row.error);
              const errorId = `${row.id}-line`;
              return (
                <div key={row.id} className="flex shrink-0 flex-col gap-1.5">
                  <Input
                    ref={(node) => {
                      if (node) inputs.current.set(row.id, node);
                      else inputs.current.delete(row.id);
                    }}
                    // The step opens on its first row.
                    autoFocus={i === 0}
                    type="email"
                    inputMode="email"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-label={INVITE_COPY.rowLabel}
                    placeholder={isLast && empty ? INVITE_COPY.addRow : undefined}
                    value={row.value}
                    disabled={busy}
                    aria-invalid={(row.error && !quiet) || undefined}
                    aria-describedby={row.error ? errorId : undefined}
                    onChange={(event) =>
                      setRows((now) => editRow(now, row.id, event.target.value, free))
                    }
                    onBlur={() => {
                      if (empty && !isLast) setRows((now) => tidyRows(now, free));
                      // An address already in says so as soon as it's left, not only on Send.
                      else if (!empty && noteFor(row.value)) {
                        const note = noteFor(row.value);
                        setRows((now) =>
                          now.map((r) => (r.id === row.id ? { ...r, error: note } : r)),
                        );
                      }
                    }}
                    onPaste={(event) => {
                      const addresses = splitPaste(event.clipboardData.getData("text"));
                      if (!addresses) return;
                      event.preventDefault();
                      const next = pasteRows(rows, row.id, addresses, free);
                      setRows(next);
                      const target = next.at(-1);
                      if (target) focusNext.current = target.id;
                    }}
                  />
                  {row.error ? (
                    <p
                      id={errorId}
                      role={quiet ? undefined : "alert"}
                      className={
                        quiet ? "text-xs text-muted-foreground" : "text-xs text-destructive"
                      }
                    >
                      {row.error}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
          {full && room.limit !== null ? (
            <p data-slot="seats-line" className="text-xs text-muted-foreground">
              {seatsLine(room.limit, room.teamTrial)}
            </p>
          ) : null}
          <Button type="submit" disabled={sendable === 0 || busy} aria-busy={busy || undefined}>
            {sendInvitesLabel(sendable)}
          </Button>
        </AuthCardBody>
      </form>
      <AuthCardFooter>
        <button type="button" disabled={busy} onClick={onLater} className={LINK_CLASS}>
          {INVITE_COPY.later}
        </button>
        {trialLine ? (
          <p data-slot="trial-line" className="text-xs text-subtle-foreground">
            {trialLine}
          </p>
        ) : null}
      </AuthCardFooter>
    </AuthCard>
  );
}
