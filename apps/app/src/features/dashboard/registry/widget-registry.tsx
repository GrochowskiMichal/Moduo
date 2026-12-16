// DB-5 — the type → component half of the registry (app-only; pulls React, so
// it never enters a vitest graph — the pure metadata lives in catalog.ts). The
// 9 module widgets ship real bodies; the other 7 render ComingSoonWidget until
// DB-6/DB-7 replace their entries.

import { LazyBoardWidget } from "@/features/anw/lazy";
import { SoundspaceWidgetLazy } from "@/features/soundspace/ui/soundspace-widget-lazy";

import type { WidgetType } from "../engine/types";
import { ActivityWidgetLazy } from "../ui/widgets/activity-lazy";
import { AgendaWidgetLazy } from "../ui/widgets/agenda-lazy";
import { CatchUpWidgetLazy } from "../ui/widgets/catch-up-lazy";
import { ClockWidgetLazy } from "../ui/widgets/clock-lazy";
import { CloseDayWidgetLazy } from "../ui/widgets/close-day-lazy";
import { CountdownWidgetLazy } from "../ui/widgets/countdown-lazy";
import { DeadlinesWidgetLazy } from "../ui/widgets/deadlines-widget-lazy";
import { FocusWidgetLazy } from "../ui/widgets/focus-lazy";
import { FocusTimerWidgetLazy } from "../ui/widgets/focus-timer-widget-lazy";
import { GettingStartedWidgetLazy } from "../ui/widgets/getting-started-lazy";
import { HabitsWidgetLazy } from "../ui/widgets/habits-lazy";
import { HubWidgetLazy } from "../ui/widgets/hub-lazy";
import { InboxWidgetLazy } from "../ui/widgets/inbox-widget-lazy";
import { MonthWidgetLazy } from "../ui/widgets/month-lazy";
import { OnMyPlateWidgetLazy } from "../ui/widgets/on-my-plate-widget-lazy";
import { PeopleToReachWidgetLazy } from "../ui/widgets/people-to-reach-lazy";
import { PinnedNoteWidgetLazy } from "../ui/widgets/pinned-note-lazy";
import { ProjectProgressWidgetLazy } from "../ui/widgets/project-progress-lazy";
import { QuickCaptureWidgetLazy } from "../ui/widgets/quick-capture-lazy";
import { RecentNotesWidgetLazy } from "../ui/widgets/recent-notes-lazy";
import { TeamNowWidgetLazy } from "../ui/widgets/team-now-lazy";
import { TimeWidgetLazy } from "../ui/widgets/time-lazy";
import { TodayWidgetLazy } from "../ui/widgets/today-widget-lazy";
import { UpNextWidgetLazy } from "../ui/widgets/up-next-widget-lazy";
import { UpcomingWidgetLazy } from "../ui/widgets/upcoming-lazy";
import { ViewWidgetLazy } from "../ui/widgets/view-widget-lazy";
import { WaitingOnWidgetLazy } from "../ui/widgets/waiting-on-lazy";
import { WeatherWidgetLazy } from "../ui/widgets/weather-lazy";
import { WIDGET_CATALOG } from "./catalog";
import type { WidgetComponent, WidgetDefinition } from "./types";

const WIDGET_COMPONENTS: Record<WidgetType, WidgetComponent> = {
  // HW-10: W09 Focus (its own chunk).
  focus: FocusWidgetLazy,
  // HW-36: a saved Notes tile loads as Recent notes; this only covers a blob
  // read before that (retireReplacedKinds).
  notes: RecentNotesWidgetLazy,
  // HW-12: a saved calendar tile loads as Today; this only covers a blob read
  // before that (retireReplacedKinds).
  calendar: TodayWidgetLazy,
  // HW-43: a saved timetracking tile loads as Time; this only covers a blob
  // read before that (retireReplacedKinds).
  timetracking: TimeWidgetLazy,
  // HW-18: a saved email tile loads as Inbox; this only covers a blob read
  // before that (retireReplacedKinds).
  email: InboxWidgetLazy,
  // HW-35: a saved Recently linked tile loads as Activity; this only covers a
  // blob read before that (retireReplacedKinds).
  "recently-linked": ActivityWidgetLazy,
  // HW-35: W35 Activity (its own chunk).
  activity: ActivityWidgetLazy,
  // HW-22: saved Needs attention and Reconnect tiles load as People to reach;
  // this only covers a blob read before that (retireReplacedKinds).
  "needs-attention": PeopleToReachWidgetLazy,
  reconnect: PeopleToReachWidgetLazy,
  // DB-6 (utility + new) + DB-7 (habits):
  clock: ClockWidgetLazy,
  // HW-41: W45 Weather (its own chunk).
  weather: WeatherWidgetLazy,
  // HW-11: a saved pomodoro tile loads as Focus timer; this only covers a
  // blob read before that (retireReplacedKinds).
  pomodoro: FocusTimerWidgetLazy,
  // HW-42: W46 Countdown (its own chunk).
  countdown: CountdownWidgetLazy,
  // HW-45: W31 Quick capture (its own chunk).
  "quick-capture": QuickCaptureWidgetLazy,
  // HW-44: W47 Habits (its own chunk).
  habits: HabitsWidgetLazy,
  // HW-30: a saved Pinned tile loads as a Hub; this only covers a blob read
  // before that (retireReplacedKinds).
  pinned: HubWidgetLazy,
  // HW-25: a saved chat tile loads as Catch up; this only covers a blob read
  // before that (retireReplacedKinds).
  chat: CatchUpWidgetLazy,
  // HW-23: W28 Team now keeps the `team` kind (its own chunk, with Chat's now line).
  team: TeamNowWidgetLazy,
  // HW-50: W48 Upcoming (its own chunk).
  upcoming: UpcomingWidgetLazy,
  // HW-44: W12 Soundspace (its own chunk).
  soundspace: SoundspaceWidgetLazy,
  // ANW-12:
  board: LazyBoardWidget,
  // HW-12:
  today: TodayWidgetLazy,
  // HW-51: W03 Agenda (its own chunk).
  agenda: AgendaWidgetLazy,
  // HW-11:
  "focus-timer": FocusTimerWidgetLazy,
  // HW-15:
  view: ViewWidgetLazy,
  // HW-14:
  deadlines: DeadlinesWidgetLazy,
  // HW-20: W14 Waiting on (its own chunk).
  "waiting-on": WaitingOnWidgetLazy,
  // HW-18:
  inbox: InboxWidgetLazy,
  // HW-21:
  "on-my-plate": OnMyPlateWidgetLazy,
  // HW-16: W53 Close the day (its own chunk).
  "close-day": CloseDayWidgetLazy,
  // HW-13:
  "up-next": UpNextWidgetLazy,
  // HW-22 (its own chunk):
  "people-to-reach": PeopleToReachWidgetLazy,
  // HW-25: W50 Catch up (its own chunk).
  "catch-up": CatchUpWidgetLazy,
  // HW-36: W33 Recent notes (its own chunk).
  "recent-notes": RecentNotesWidgetLazy,
  // HW-30 (its own chunk):
  hub: HubWidgetLazy,
  // HW-43: W11 Time (its own chunk).
  time: TimeWidgetLazy,
  // HW-47: W51 Getting started (its own chunk).
  "getting-started": GettingStartedWidgetLazy,
  // HW-48: W25 Project progress (its own chunk).
  "project-progress": ProjectProgressWidgetLazy,
  // HW-53: W32 Pinned note (its own chunk).
  "pinned-note": PinnedNoteWidgetLazy,
  // HW-52: W04 Month (its own chunk).
  month: MonthWidgetLazy,
};

export function getWidgetComponent(type: WidgetType): WidgetComponent {
  return WIDGET_COMPONENTS[type];
}

export function getWidgetDefinition(type: WidgetType): WidgetDefinition {
  return { ...WIDGET_CATALOG[type], Component: WIDGET_COMPONENTS[type] };
}
