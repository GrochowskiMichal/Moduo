// HW-3 — what a widget adds to its expanded view (specs/home-widgets.md,
// "Every widget block": an expanded slot and its settings).
//
//   Expanded   the box's body: the full list, one-step actions, quick edits
//              and create by title (H23 a). No item detail: an item opens in
//              its module. `item` is the row the tile was clicked on (H26 a):
//              highlight it. Header extras (Inbox's list switch) go in
//              <ExpandedHeaderExtra> from ui/expanded-view.tsx. Without a
//              slot the box draws the tile large, until the widget's block.
//   Settings   the widget's own options, under Title row and Size (and Name,
//              HW-7). Write through `updateConfig`; the live tile beside the
//              form redraws as you edit (H24 a).
//
// Register both here by kind; the frame and the box read nothing else.

import type { ComponentType } from "react";

import { LazyBoardExpanded } from "@/features/anw/lazy";
import { SoundspaceExpandedLazy } from "@/features/soundspace/ui/soundspace-widget-lazy";

import { isKnownKind } from "../engine/grid-engine";
import type { WidgetInstance, WidgetKind, WidgetType } from "../engine/types";
import { ActivityExpandedLazy } from "../ui/widgets/activity-lazy";
import { AgendaExpandedLazy } from "../ui/widgets/agenda-lazy";
import { CatchUpExpandedLazy } from "../ui/widgets/catch-up-lazy";
import { ClockExpandedLazy, ClockSettingsLazy } from "../ui/widgets/clock-lazy";
import { CloseDayExpandedLazy } from "../ui/widgets/close-day-lazy";
import { CountdownExpandedLazy, CountdownSettingsLazy } from "../ui/widgets/countdown-lazy";
import { DeadlinesExpandedLazy } from "../ui/widgets/deadlines-widget-lazy";
import { FocusExpandedLazy } from "../ui/widgets/focus-lazy";
import {
  FocusTimerExpandedLazy,
  FocusTimerSettingsLazy,
} from "../ui/widgets/focus-timer-widget-lazy";
import { HabitsExpandedLazy } from "../ui/widgets/habits-lazy";
import { HubExpandedLazy, HubSettingsLazy } from "../ui/widgets/hub-lazy";
import { InboxExpandedLazy, InboxSettingsLazy } from "../ui/widgets/inbox-widget-lazy";
import { MonthExpandedLazy } from "../ui/widgets/month-lazy";
import { OnMyPlateExpandedLazy } from "../ui/widgets/on-my-plate-widget-lazy";
import { PeopleToReachExpandedLazy } from "../ui/widgets/people-to-reach-lazy";
import { PinnedNoteExpandedLazy, PinnedNoteSettingsLazy } from "../ui/widgets/pinned-note-lazy";
import {
  ProjectProgressExpandedLazy,
  ProjectProgressSettingsLazy,
} from "../ui/widgets/project-progress-lazy";
import { RecentNotesExpandedLazy } from "../ui/widgets/recent-notes-lazy";
import { TeamNowExpandedLazy, TeamNowSettingsLazy } from "../ui/widgets/team-now-lazy";
import { TimeExpandedLazy } from "../ui/widgets/time-lazy";
import { TodayExpandedLazy } from "../ui/widgets/today-widget-lazy";
import { UpNextExpandedLazy } from "../ui/widgets/up-next-widget-lazy";
import { UpcomingExpandedLazy } from "../ui/widgets/upcoming-lazy";
import { ViewExpandedLazy, ViewSettingsLazy } from "../ui/widgets/view-widget-lazy";
import { WaitingOnExpandedLazy, WaitingOnSettingsLazy } from "../ui/widgets/waiting-on-lazy";
import { WeatherExpandedLazy, WeatherSettingsLazy } from "../ui/widgets/weather-lazy";
import { LEGACY_SETTINGS_FORMS } from "./settings-forms";

export interface ExpandedSlotProps {
  widget: WidgetInstance;
  /** false on a "view" member: hide one-step controls, rows still open. */
  canWrite: boolean;
  updateConfig: (patch: Record<string, unknown>) => void;
  /** The row the tile was clicked on, to highlight (H26 a). */
  item?: string;
  /** Close the box (after an action that leaves Home). */
  close: () => void;
}

export interface SettingsFormProps {
  widget: WidgetInstance;
  updateConfig: (patch: Record<string, unknown>) => void;
}

export type ExpandedSlotComponent = ComponentType<ExpandedSlotProps>;
export type SettingsFormComponent = ComponentType<SettingsFormProps>;

export interface WidgetSlots {
  Expanded?: ExpandedSlotComponent;
  Settings?: SettingsFormComponent;
}

/** Each widget block adds its kind here: `{ Expanded, Settings }`. */
const WIDGET_SLOTS: Partial<Record<WidgetType, WidgetSlots>> = {
  clock: { Expanded: ClockExpandedLazy, Settings: ClockSettingsLazy },
  // HW-10:
  focus: { Expanded: FocusExpandedLazy },
  // HW-12:
  today: { Expanded: TodayExpandedLazy },
  // HW-51:
  agenda: { Expanded: AgendaExpandedLazy },
  // HW-11:
  "focus-timer": { Expanded: FocusTimerExpandedLazy, Settings: FocusTimerSettingsLazy },
  // HW-15:
  view: { Expanded: ViewExpandedLazy, Settings: ViewSettingsLazy },
  // HW-14:
  deadlines: { Expanded: DeadlinesExpandedLazy },
  // HW-18:
  inbox: { Expanded: InboxExpandedLazy, Settings: InboxSettingsLazy },
  // HW-41:
  weather: { Expanded: WeatherExpandedLazy, Settings: WeatherSettingsLazy },
  // HW-21:
  "on-my-plate": { Expanded: OnMyPlateExpandedLazy },
  // HW-20:
  "waiting-on": { Expanded: WaitingOnExpandedLazy, Settings: WaitingOnSettingsLazy },
  // HW-16:
  "close-day": { Expanded: CloseDayExpandedLazy },
  // HW-42:
  countdown: { Expanded: CountdownExpandedLazy, Settings: CountdownSettingsLazy },
  // HW-13:
  "up-next": { Expanded: UpNextExpandedLazy },
  // HW-22:
  "people-to-reach": { Expanded: PeopleToReachExpandedLazy },
  // HW-23:
  team: { Expanded: TeamNowExpandedLazy, Settings: TeamNowSettingsLazy },
  // HW-25:
  "catch-up": { Expanded: CatchUpExpandedLazy },
  // HW-24 (in the lazy ANW chunk):
  board: { Expanded: LazyBoardExpanded },
  // HW-30:
  hub: { Expanded: HubExpandedLazy, Settings: HubSettingsLazy },
  // HW-35:
  activity: { Expanded: ActivityExpandedLazy },
  // HW-36:
  "recent-notes": { Expanded: RecentNotesExpandedLazy },
  // HW-44:
  habits: { Expanded: HabitsExpandedLazy },
  soundspace: { Expanded: SoundspaceExpandedLazy },
  // HW-43:
  time: { Expanded: TimeExpandedLazy },
  // HW-50:
  upcoming: { Expanded: UpcomingExpandedLazy },
  // HW-48:
  "project-progress": {
    Expanded: ProjectProgressExpandedLazy,
    Settings: ProjectProgressSettingsLazy,
  },
  // HW-53:
  "pinned-note": { Expanded: PinnedNoteExpandedLazy, Settings: PinnedNoteSettingsLazy },
  // HW-52:
  month: { Expanded: MonthExpandedLazy },
};

/** A kind's slots; a kind this client doesn't know has none. */
export function widgetSlots(type: WidgetKind): WidgetSlots {
  if (!isKnownKind(type)) return {};
  const own = WIDGET_SLOTS[type];
  return { Expanded: own?.Expanded, Settings: own?.Settings ?? LEGACY_SETTINGS_FORMS[type] };
}
