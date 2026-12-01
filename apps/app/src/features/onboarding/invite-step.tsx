import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import {
  AuthCard,
  AuthCardBody,
  AuthCardFooter,
  AuthCardHeader,
} from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { alreadyInLine, INVITE_COPY, inviteDescription, seatsLine, sendInvitesLabel } from "./copy";
import type { InviteRoom } from "./flow";
import {
  checkRows,
  editRow,
  filledRows,
  type InviteRow,
  newRow,
  pasteRows,
  splitPaste,
  tidyRows,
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
  /** The trial line (call 15a): Invite is the last step for two or a team. */
  trialLine?: string | null;
  /** Sends the rows' addresses, one by one; the page leaves once all went. */
  onSend: (rows: InviteRow[]) => Promise<SendResults>;
  onLater: () => void;
};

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
  trialLine,
  onSend,
  onLater,
}: Props) {
  const [rows, setRows] = useState<InviteRow[]>(() => [newRow()]);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const list = useRef<HTMLDivElement>(null);
  const [moreBelow, setMoreBelow] = useState(false);
  const titleId = useId();

  const free = room.free;
  const filled = filledRows(rows);
  const full = free !== null && filled.length >= free;
  const alreadyIn = alreadyInLine(workspaceName);

  // A paste or a send moves focus to a row that didn't exist a render ago.
  useEffect(() => {
    if (!focusId) return;
    inputs.current.get(focusId)?.focus();
    setFocusId(null);
  }, [focusId]);

  // The list fades at its foot while more rows wait below (the menus' mask).
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the rows change
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    const measure = () => setMoreBelow(box.scrollTop + box.clientHeight < box.scrollHeight - 1);
    measure();
    box.addEventListener("scroll", measure, { passive: true });
    return () => box.removeEventListener("scroll", measure);
  }, [rows]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (sending.current) return;
    const checked = checkRows(rows, known, { invalid: INVITE_COPY.invalid, alreadyIn });
    setRows(checked.rows);
    if (checked.blocked) {
      const first = checked.rows.find((row) => row.error === INVITE_COPY.invalid);
      if (first) setFocusId(first.id);
      return;
    }
    if (checked.toSend.length === 0) return;
    sending.current = true;
    setBusy(true);
    const results = await onSend(checked.toSend);
    sending.current = false;
    setBusy(false);
    // Sent rows leave the list; a refused one keeps its address and the reason.
    const kept = checked.rows
      .filter((row) => results[row.id] === undefined || results[row.id] !== null)
      .map((row) =>
        results[row.id] === undefined ? row : { ...row, error: results[row.id] ?? null },
      );
    const next = tidyRows(kept, free);
    setRows(next);
    const refused = next.find((row) => row.error && row.error !== alreadyIn);
    if (refused) setFocusId(refused.id);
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
            data-more-below={moreBelow || undefined}
            className="-m-(--invite-rows-pad) flex max-h-(--invite-rows-max-h) flex-col gap-3 overflow-y-auto p-(--invite-rows-pad) no-scrollbar"
          >
            {rows.map((row, i) => {
              const isLast = i === rows.length - 1;
              const empty = row.value.trim() === "";
              const quiet = row.error === alreadyIn;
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
                    }}
                    onPaste={(event) => {
                      const addresses = splitPaste(event.clipboardData.getData("text"));
                      if (!addresses) return;
                      event.preventDefault();
                      const next = pasteRows(rows, row.id, addresses, free);
                      setRows(next);
                      const target = next.at(-1);
                      if (target) setFocusId(target.id);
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
          <Button
            type="submit"
            disabled={filled.length === 0 || busy}
            aria-busy={busy || undefined}
          >
            {sendInvitesLabel(filled.length)}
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
