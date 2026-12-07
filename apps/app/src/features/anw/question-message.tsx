/**
 * A D.I.'s question in the D.I. channel (ANW-11, decisions 12–14; AC16, AC17):
 * the question, its numbered options and, once decided, the answer. No
 * buttons: the asked person answers only by Reply, and their first reply is
 * the answer (a number or an option's label picks it).
 */

import { Check } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { getRuntime } from "@/lib/runtime";
import type { AnwQuestion } from "@/lib/runtime.types.anw";
import { formatStamp } from "@/lib/time-format";
import { cn } from "@/lib/utils";

/** The line under the options: how to answer, or how it ended. */
export function questionOutcome(q: AnwQuestion, nameOf: (id: string) => string): string {
  const picked = q.answerOption != null ? `${q.answerOption}. ${q.answer ?? ""}` : (q.answer ?? "");
  switch (q.state) {
    case "answered":
      return `${q.answeredBy ? nameOf(q.answeredBy) : "Someone"} answered: ${picked}`;
    case "defaulted":
      return `No reply in time · took the default: ${picked}`;
    case "expired":
      return "No reply in time · expired";
    case "cancelled":
      return "Cancelled";
    default: {
      const how = q.options
        ? `Reply with 1–${q.options.length} or your own answer`
        : "Reply to answer";
      return q.dueAt ? `${how} · due ${formatStamp(q.dueAt)}` : how;
    }
  }
}

export function QuestionMessage({
  question,
  nameOf,
  selfId,
}: {
  question: AnwQuestion;
  nameOf: (id: string) => string;
  selfId: string | null;
}) {
  const to = question.addressedTo === selfId ? "you" : nameOf(question.addressedTo);
  return (
    <div
      data-slot="anw-question"
      data-state={question.state}
      className="min-w-0 text-md leading-normal"
    >
      <p className="break-words">
        <span className="text-muted-foreground">Asks {to}: </span>
        {question.question}
      </p>
      {question.options ? (
        <ol className="mt-0.5 flex flex-col gap-0.5">
          {question.options.map((label, i) => {
            const picked = question.answerOption === i + 1;
            return (
              <li
                key={label}
                data-picked={picked ? "" : undefined}
                aria-current={picked ? "true" : undefined}
                className={cn("flex items-baseline gap-1.5", picked ? "font-medium" : undefined)}
              >
                <span className="text-muted-foreground tabular-nums">{i + 1}.</span>
                <span className="min-w-0 break-words">{label}</span>
                {picked ? (
                  <Check className="size-icon-xs shrink-0 self-center" aria-label="picked" />
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}
      <p data-slot="anw-question-outcome" className="mt-0.5 text-xs text-muted-foreground">
        {questionOutcome(question, nameOf)}
      </p>
    </div>
  );
}

/**
 * The card for a question message: read through the runtime, again whenever
 * the message's row changes (the server touches it on an answer, a default or
 * an expiry). Until it's read, or when it can't be, the message's own text.
 */
export function QuestionCard({
  questionId,
  version,
  nameOf,
  selfId,
  fallback,
}: {
  questionId: string;
  /** The message's `updatedAt`. */
  version: string | null | undefined;
  nameOf: (id: string) => string;
  selfId: string | null;
  fallback: ReactNode;
}) {
  const [question, setQuestion] = useState<AnwQuestion | null>(null);
  useEffect(() => {
    const anw = getRuntime()?.anw;
    if (!anw?.getQuestion) return;
    let active = true;
    anw.getQuestion(questionId).then(
      (q) => {
        if (active) setQuestion(q);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [questionId, version]);
  if (!question || question.id !== questionId) return <>{fallback}</>;
  return <QuestionMessage question={question} nameOf={nameOf} selfId={selfId} />;
}
