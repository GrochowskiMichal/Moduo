// HW-11 — the Focus timer's expanded view and settings (the studio's
// `expanded1` for `timer`). The box: the word and the round's dots, the time
// large, the bar and the controls on the left; on the right the task being
// timed, its whole checklist (a step opens in Tasks) and the lengths, said
// once. Settings: the lengths themselves, which are the app's Focus lengths
// (Settings, Focus), so they're labelled app-wide.

import { Input } from "@/components/ui/input";
import type { FocusPrefs } from "@/lib/focus-prefs";
import { useFocusPrefs } from "@/lib/focus-prefs";
import { cn } from "@/lib/utils";

import { ROW_FOCUS_RING } from "../../kit";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";
import { openEntity } from "../../widget-nav";
import {
  StepMark,
  TaskMeta,
  TimerBar,
  TimerButton,
  TimerDigits,
  TimerWord,
  useFocusTimerView,
} from "./focus-timer-widget";

/** The time's room in the box: the studio draws it at 120 px. */
const DIGITS_W = 360;
const DIGITS_H = 120;

const LENGTHS_LABEL = "Lengths (app-wide, from Focus settings)";

export function FocusTimerExpanded({ canWrite }: ExpandedSlotProps) {
  const { view, actions } = useFocusTimerView(canWrite);
  const running = view.state === "running";
  const task = view.task;
  return (
    <div className="flex gap-12 pt-3">
      <div className="flex shrink-0 flex-col">
        <TimerWord view={view} />
        <div className="mt-1.5">
          <TimerDigits
            value={view.clock}
            label={`${view.word}, ${view.clock}`}
            maxWidth={DIGITS_W}
            maxHeight={DIGITS_H}
          />
        </div>
        <TimerBar progress={view.progress} className="mt-3.5 w-75" />
        <div className="mt-5 flex gap-2">
          <TimerButton control={view.primary} quiet={running} actions={actions} />
          {view.secondary ? <TimerButton control={view.secondary} quiet actions={actions} /> : null}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        {task ? (
          <>
            <p className="text-md leading-5.25 text-foreground">{task.title}</p>
            <TaskMeta task={task} />
            {task.steps.length > 0 ? (
              <ul className="mt-3.5 flex flex-col">
                {task.steps.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => openEntity("task", s.id)}
                      className={cn(
                        "-mx-2 flex h-7 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm hover:bg-state-hover",
                        ROW_FOCUS_RING,
                      )}
                    >
                      <StepMark done={s.done} />
                      <span
                        className={cn(
                          "min-w-0 truncate",
                          s.done
                            ? "text-muted-foreground line-through decoration-subtle-foreground"
                            : "text-foreground",
                        )}
                      >
                        {s.title}
                      </span>
                      {s.done ? <span className="sr-only">, done</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : (
          <p className="text-base leading-5 text-muted-foreground">{view.detail}</p>
        )}
        <div className="mt-6 flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">{LENGTHS_LABEL}</p>
          <p className="text-sm text-foreground">{view.lengths}</p>
        </div>
      </div>
    </div>
  );
}

type LengthKey = keyof Pick<
  FocusPrefs,
  "workMinutes" | "breakMinutes" | "longBreakMinutes" | "sessionsBeforeLongBreak"
>;

// The ranges `lib/focus-prefs.ts` keeps (Settings, Focus allows the same).
const FIELDS: readonly { key: LengthKey; label: string; unit: string; min: number; max: number }[] =
  [
    { key: "workMinutes", label: "Focus", unit: "min", min: 1, max: 180 },
    { key: "breakMinutes", label: "Break", unit: "min", min: 1, max: 180 },
    { key: "longBreakMinutes", label: "Long break", unit: "min", min: 1, max: 180 },
    { key: "sessionsBeforeLongBreak", label: "Long break after", unit: "blocks", min: 1, max: 12 },
  ];

/** The lengths: the app's Focus lengths, the same ones Settings, Focus edits. */
export function FocusTimerSettings(_props: SettingsFormProps) {
  const { prefs, setPrefs } = useFocusPrefs();
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">{LENGTHS_LABEL}</p>
      {FIELDS.map((f) => (
        <label
          key={f.key}
          htmlFor={`focus-timer-${f.key}`}
          className="flex items-center justify-between gap-3 text-sm text-foreground"
        >
          <span>{f.label}</span>
          <span className="flex items-center gap-2">
            <Input
              id={`focus-timer-${f.key}`}
              type="number"
              size="sm"
              min={f.min}
              max={f.max}
              value={String(prefs[f.key])}
              onChange={(e) => {
                // As Settings, Focus: a number is saved as typed (the prefs
                // clamp it); a cleared field saves nothing.
                const n = Number.parseInt(e.target.value, 10);
                if (Number.isFinite(n)) setPrefs({ [f.key]: n });
              }}
              className="w-20 text-right tabular-nums"
            />
            <span className="w-10 text-xs text-muted-foreground">{f.unit}</span>
          </span>
        </label>
      ))}
    </div>
  );
}
