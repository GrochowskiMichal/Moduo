// HW-47 — Getting started (W51, specs/home-widgets.md AC3–AC5): the first
// Home's setup steps, each ticked by a real fact and each opening its own
// setup. Frames: the studio's `startW` (studio-group4.js). Pure rules:
// features/dashboard/getting-started.ts.
//
//   the bar      a progress bar and "2 of 5" on top;
//   2×1          the steps left, the next one with its button from 260 px
//                wide inside (else a chevron), "N more steps" when they don't fit;
//   2×2          from 220 px tall inside every step, the done ones struck through;
//   all done     "You're all set", "This leaves Home on its own" from 200 px wide.
//
// A step's row runs its setup (there is no expanded view to open: the
// studio's note), as does the next step's button, the tile's one-step control.
// × on the title row takes the tile off Home for good (call 30: the normal
// widget remove). Once every step is done and every fact is read, the live
// tile leaves Home by itself after "You're all set"
// has shown on screen for a while, if every step was already done when Home
// opened (see `mayLeave`).

import { Check, ChevronRight, X } from "lucide-react";
import { type ReactNode, type Ref, useContext, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { DESKTOP_CHANNEL, desktopDownloads } from "@/features/settings/about";
import { dispatchOpenSettings } from "@/features/settings/settings-events";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { dispatchOpenCapture } from "@/lib/capture-open";
import { openExternalHttpUrl } from "@/lib/external-url";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";

import { useDashboardSource } from "../../context/dashboard-data-context";
import { DASHBOARD_TOGGLE_EDIT_EVENT } from "../../edit-mode-events";
import {
  ALL_SET_DETAIL,
  ALL_SET_DETAIL_MIN_W,
  ALL_SET_LEAVE_MS,
  ALL_SET_TITLE,
  BUTTON_MIN_W,
  calendarConnected,
  capturedATask,
  GETTING_STARTED_NAME,
  listedSteps,
  mayLeave,
  PROGRESS_H,
  progressLabel,
  shapeSteps,
  type Step,
  type StepFacts,
  type StepId,
  type StepsModel,
  teamInvited,
} from "../../getting-started";
import { fitRows } from "../../kit/fit";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import { ONE_STEP } from "../../kit/keys";
import { Keep, MoreLine, Tile, TileList, TileRow, TileRowControl } from "../../kit/tile";
import { useTileActions } from "../../kit/tile-actions";
import { useRowHeights, useTileBox, useTileLayout } from "../../kit/tile-box";
import { WidgetState } from "../../kit/widget-state";
import type { WidgetComponentProps } from "../../registry/types";

/** The studio's `g4allSet`: a list with its dots, and a tick on top. */
export const ALL_SET_DRAWING = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 22h40M20 34h40M20 46h26" />
      <circle cx="13" cy="22" r="2.5" />
      <circle cx="13" cy="34" r="2.5" />
      <circle cx="13" cy="46" r="2.5" />
    </g>
    <circle
      className={cn(ILL_DETAIL, "fill-card")}
      cx="68"
      cy="52"
      r="12"
      stroke="currentColor"
      strokeWidth={1.25}
    />
    <path
      className={ILL_DETAIL}
      d="m63 52 3.5 3.5L73 49"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </>
);

// ── The drawing ──────────────────────────────────────────────────────────────

export interface GettingStartedBodyProps {
  model: StepsModel;
  /** Run a step's setup. */
  onStep: (id: StepId) => void;
  /** × on the title row: take the tile off Home. Absent: no × (a preview, the box). */
  onDismiss?: () => void;
  /** "You're all set", so the live tile can tell when it's on screen. */
  stateRef?: Ref<HTMLDivElement>;
}

/** The title row's ×. */
function Dismiss({ onDismiss }: { onDismiss?: () => void }) {
  if (!onDismiss) return null;
  return (
    <IconButton
      icon={X}
      variant="ghost"
      label="Remove Getting started from Home"
      tooltip="Remove"
      className="-mt-1 -mr-1 text-subtle-foreground"
      onClick={onDismiss}
    />
  );
}

/** A step's ring: empty, or filled with a tick once done. */
function StepMark({ done }: { done: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-4 shrink-0 place-items-center rounded-full border-2",
        done ? "border-foreground bg-foreground text-card" : "border-muted-foreground",
      )}
    >
      {done ? <Check className="size-icon-xs" strokeWidth={3.5} /> : null}
    </span>
  );
}

function StepRow({
  step,
  height,
  button,
  onStep,
}: {
  step: Step;
  height: number;
  /** The next step, wide enough for its button. */
  button: boolean;
  onStep: (id: StepId) => void;
}) {
  const content = (
    <>
      <StepMark done={step.done} />
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-base",
          step.done
            ? "text-muted-foreground line-through decoration-subtle-foreground"
            : "text-foreground",
        )}
      >
        {step.title}
      </span>
      {step.done ? (
        <span className="sr-only">Done</span>
      ) : button ? (
        <TileRowControl>
          <Button
            size="sm"
            {...ONE_STEP}
            aria-label={`${step.action}: ${step.title}`}
            onClick={() => onStep(step.id)}
          >
            <Keep>{step.action}</Keep>
          </Button>
        </TileRowControl>
      ) : (
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-subtle-foreground" />
      )}
    </>
  );
  // A done step has nothing left to open.
  if (step.done) {
    return (
      <TileRow height={height} className="gap-2.5">
        {content}
      </TileRow>
    );
  }
  return (
    <TileRow height={height} onClick={() => onStep(step.id)} label={step.title} className="gap-2.5">
      {content}
    </TileRow>
  );
}

/** The bar and "2 of 5". */
function Progress({ done, total }: { done: number; total: number }) {
  return (
    <div className="flex h-6.5 shrink-0 items-center gap-3">
      <div
        role="progressbar"
        aria-label="Setup steps done"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/15"
      >
        {/* The bar's length is geometry from the steps, not a design value. */}
        <div
          className="h-full rounded-full bg-foreground/70"
          style={{ width: `${(done / total) * 100}%` }}
        />
      </div>
      <span className="min-w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        <Keep>{progressLabel(done, total)}</Keep>
      </span>
    </div>
  );
}

function Steps({ model, onStep }: Pick<GettingStartedBodyProps, "model" | "onStep">) {
  const { inner, title } = useTileLayout();
  const heights = useRowHeights();
  const list = listedSteps(model, inner.height);
  const fit = fitRows(list.length, inner.height - PROGRESS_H, [{ lines: 1, height: heights.one }]);
  const button = inner.width >= BUTTON_MIN_W;
  return (
    <TileList className="mt-1">
      {list.slice(0, fit.shown).map((step) => (
        <StepRow
          key={step.id}
          step={step}
          height={fit.variant.height}
          button={button && step.id === model.next}
          onStep={onStep}
        />
      ))}
      <MoreLine count={fit.more} unit="steps" name={title ? undefined : GETTING_STARTED_NAME} />
    </TileList>
  );
}

/** Getting started's tile, drawn from its steps: pure, for stories and tests. */
export function GettingStartedBody({
  model,
  onStep,
  onDismiss,
  stateRef,
}: GettingStartedBodyProps) {
  const box = useTileBox();
  if (model.allDone) {
    // No × here, as drawn: the tile leaves on its own.
    return (
      <Tile name={GETTING_STARTED_NAME}>
        <div ref={stateRef} className="flex min-h-0 min-w-0 flex-1 flex-col">
          <WidgetState
            kind="empty"
            title={ALL_SET_TITLE}
            detail={box.width >= ALL_SET_DETAIL_MIN_W ? ALL_SET_DETAIL : undefined}
            illustration={ALL_SET_DRAWING}
          />
        </div>
      </Tile>
    );
  }
  return (
    <Tile name={GETTING_STARTED_NAME} right={<Dismiss onDismiss={onDismiss} />}>
      {/* One column at every width: the studio draws no split. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Progress done={model.done} total={model.total} />
        <Steps model={model} onStep={onStep} />
      </div>
    </Tile>
  );
}

// ── The live tile ────────────────────────────────────────────────────────────

/** Where each step's setup is. */
export function runStep(id: StepId): void {
  switch (id) {
    case "capture":
      dispatchOpenCapture();
      return;
    case "calendar":
      dispatchOpenSettings({ section: "integrations" });
      return;
    case "mac": {
      const mac = desktopDownloads(DESKTOP_CHANNEL ?? "production").find(
        (d) => d.platform === "mac",
      );
      openExternalHttpUrl(mac?.href);
      return;
    }
    case "invite":
      dispatchOpenSettings({ section: "access" });
      return;
    case "customise":
      window.dispatchEvent(new CustomEvent(DASHBOARD_TOGGLE_EDIT_EVENT));
      return;
  }
}

/**
 * "You're all set" is on screen: the tab showing, and the tile inside the
 * window (not on another Home page, which the pager keeps off screen).
 */
const readTab = () => typeof document === "undefined" || document.visibilityState !== "hidden";

function useOnScreen(): { ref: (el: HTMLDivElement | null) => void; seen: boolean } {
  const [tab, setTab] = useState(readTab);
  const [inView, setInView] = useState(false);
  const [el, ref] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    const onChange = () => setTab(readTab());
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  useEffect(() => {
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(false);
      return;
    }
    const io = new IntersectionObserver(([entry]) => setInView(!!entry?.isIntersecting), {
      threshold: 0.5,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [el]);
  return { ref, seen: tab && inView };
}

/**
 * Whether every step was already done at the first full read after this tile
 * opened (null until that read). See `mayLeave`'s `doneWhenOpened`.
 */
function useDoneWhenOpened(settled: boolean, allDone: boolean): boolean {
  const [opened, setOpened] = useState<boolean | null>(null);
  useEffect(() => {
    if (opened === null && settled) setOpened(allDone);
  }, [opened, settled, allDone]);
  return opened === true;
}

/**
 * Once `ready`, the tile leaves Home after ALL_SET_LEAVE_MS. Any change back
 * (a fact unread, the tile off screen) starts the wait over. Never on unmount.
 */
function useLeaveWhenReady(ready: boolean, remove: (() => void) | undefined): void {
  const removeRef = useRef(remove);
  useEffect(() => {
    removeRef.current = remove;
  });
  useEffect(() => {
    if (!ready) return;
    const id = window.setTimeout(() => removeRef.current?.(), ALL_SET_LEAVE_MS);
    return () => window.clearTimeout(id);
  }, [ready]);
}

/** The facts behind the five steps, from the data context and the workspace. */
export function useGettingStarted(): { model: StepsModel; settled: boolean; loading: boolean } {
  const { userId } = useAuth();
  const tasks = useDashboardSource("tasks");
  const calendar = useDashboardSource("calendar");
  const extra = useDashboardSource("gettingStarted");
  const workspace = useContext(WorkspaceContext);
  const members = workspace?.members;
  const invites = workspace?.invites;
  const facts = useMemo<StepFacts>(
    () => ({
      capture: capturedATask(tasks.data.tasks, userId),
      calendar: calendarConnected(calendar.data.accounts, userId),
      mac: extra.data.macApp,
      invite: teamInvited(members ?? [], invites ?? [], userId),
      customise: extra.data.madeYours,
    }),
    [tasks.data.tasks, calendar.data.accounts, extra.data, members, invites, userId],
  );
  const model = useMemo(() => shapeSteps(facts), [facts]);
  const sources = [tasks, calendar, extra];
  // The members list holds you once it's read; empty means not read yet.
  const peopleRead = !!workspace && !workspace.loading && (members?.length ?? 0) > 0;
  return {
    model,
    // Every fact read and none failed: only then can "every step done" be trusted.
    settled: peopleRead && sources.every((s) => !s.loading && !s.error),
    // A fact still on its way: draw nothing rather than steps that tick one
    // by one as their reads land (`loading` is only ever the first read).
    loading: sources.some((s) => s.loading),
  };
}

export function GettingStartedWidget(_props: WidgetComponentProps) {
  const { model, settled, loading } = useGettingStarted();
  // Only a live tile on Home can take itself off (not a preview, the box or edit mode).
  const { remove } = useTileActions();
  const doneWhenOpened = useDoneWhenOpened(settled, model.allDone);
  const screen = useOnScreen();
  useLeaveWhenReady(
    mayLeave({
      allDone: model.allDone,
      settled,
      live: !!remove,
      doneWhenOpened,
      seen: screen.seen,
    }),
    remove,
  );
  if (loading) return <Loading />;
  return (
    <GettingStartedBody model={model} onStep={runStep} onDismiss={remove} stateRef={screen.ref} />
  );
}

function Loading(): ReactNode {
  return (
    <Tile name={GETTING_STARTED_NAME}>
      <WidgetState kind="loading" />
    </Tile>
  );
}
