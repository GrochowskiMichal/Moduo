// What each module's first-visit modal shows (AO-10, call 31a): at most three
// highlights, each a short clip with a title and a line or two. A module with
// no entry has no modal (and no "Show me around") until its rebuild adds one.
//
// - Tasks: the three steps of its earlier welcome (TV-U17), with their clips.
// - Calendar: one highlight, drawn as a still (frame M1) until its rebuild
//   records the real clip.

import { type ComponentType, lazy, type ReactNode, Suspense } from "react";

import { Kbd } from "../../components/ui/kbd";
import type { FirstVisitModule } from "../../lib/preferences";
import { FOCUS_WHAT_IT_IS, FocusKeyHints } from "../tasks/ui/focus-empty-state";
import { FirstVisitClip } from "./clip";

// Only Calendar (a lazy route) shows it: kept out of the first load. A chunk
// that can't load (offline, an old tab) leaves the box empty, like a broken clip.
const CalendarStill = lazy(async (): Promise<{ default: ComponentType }> => {
  try {
    return { default: (await import("./calendar-still")).CalendarStill };
  } catch {
    return { default: NoStill };
  }
});

function NoStill() {
  return null;
}

export type FirstVisitHighlight = {
  id: string;
  title: string;
  /** One or two sentences; may carry a short list of keys. */
  body: ReactNode;
  /** The clip or still, filling the media box. */
  media: ReactNode;
};

export type FirstVisitEntry = {
  module: FirstVisitModule;
  /** One to three. */
  highlights: readonly FirstVisitHighlight[];
};

export const MAX_HIGHLIGHTS = 3;

/**
 * Tasks' clips: frames recorded from the real app by
 * `tests/clips/welcome-clips.spec.ts`. Re-record them whenever the UI changes.
 */
export const TASKS_CLIPS = {
  yours: ["/welcome/tasks-1-1.jpg", "/welcome/tasks-1-2.jpg", "/welcome/tasks-1-3.jpg"],
  focus: ["/welcome/tasks-2-1.jpg", "/welcome/tasks-2-2.jpg", "/welcome/tasks-2-3.jpg"],
  keys: [
    "/welcome/tasks-3-1.jpg",
    "/welcome/tasks-3-2.jpg",
    "/welcome/tasks-3-3.jpg",
    "/welcome/tasks-3-4.jpg",
  ],
} as const;

const TASKS: FirstVisitEntry = {
  module: "tasks",
  highlights: [
    {
      id: "yours",
      title: "Above the line is yours",
      body: "Inbox, Focus, Upcoming and My tasks are yours alone. Below the line, All and your projects hold the work you share. File a task from your Inbox into a project, or assign it, and it moves there.",
      media: <FirstVisitClip frames={TASKS_CLIPS.yours} />,
    },
    {
      id: "focus",
      title: "Line things up in Focus",
      body: (
        <>
          <span className="block">{FOCUS_WHAT_IT_IS}</span>
          <ul className="mt-2 flex flex-col gap-1.5">
            <FocusKeyHints where="to Focus" />
          </ul>
        </>
      ),
      media: <FirstVisitClip frames={TASKS_CLIPS.focus} />,
    },
    {
      id: "keys",
      title: "@, # and / work everywhere",
      body: (
        <>
          <span className="block">
            Type them in a task’s name or in capture. They work the same everywhere in Moduo.
          </span>
          <ul className="mt-2 flex flex-col gap-1.5">
            <li>
              <Kbd>@</Kbd> assigns, files and links
            </li>
            <li>
              <Kbd>#</Kbd> tags
            </li>
            <li>
              <Kbd>/</Kbd> runs commands, like <Kbd>/tomorrow</Kbd>
            </li>
          </ul>
        </>
      ),
      media: <FirstVisitClip frames={TASKS_CLIPS.keys} />,
    },
  ],
};

const CALENDAR: FirstVisitEntry = {
  module: "calendar",
  highlights: [
    {
      id: "plan",
      title: "Calendar plans your day",
      body: "Drag a task onto the day to give it time. Your connected calendars sit beside your tasks.",
      media: (
        <Suspense fallback={null}>
          <CalendarStill />
        </Suspense>
      ),
    },
  ],
};

const REGISTRY: Partial<Record<FirstVisitModule, FirstVisitEntry>> = {
  tasks: TASKS,
  calendar: CALENDAR,
};

/**
 * Whether Help offers "Show me around" here: the open module has content and
 * the person can use it (a module their role can't open shows no modal).
 */
export function offersShowMeAround(
  module: FirstVisitModule | null,
  permissions: Partial<Record<string, string>>,
): module is FirstVisitModule {
  if (!module || !firstVisitEntry(module)) return false;
  return permissions[module] !== "none";
}

/** The module's modal content, or null when it has none yet. */
export function firstVisitEntry(module: FirstVisitModule | null): FirstVisitEntry | null {
  return module ? (REGISTRY[module] ?? null) : null;
}
