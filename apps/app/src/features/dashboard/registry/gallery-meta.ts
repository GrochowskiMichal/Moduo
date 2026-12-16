// DB-8 — presentational metadata for the Add-widget gallery (icon + one-line
// description per type). Kept out of the pure catalog so catalog.ts stays
// React/lucide-free for the unit test.

import {
  Activity,
  AlarmClock,
  AudioLines,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  CheckSquare,
  CircleCheck,
  Clock,
  CloudSun,
  CornerDownLeft,
  FileText,
  Flag,
  Folder,
  Hourglass,
  Inbox,
  Link2,
  List,
  type LucideIcon,
  Mail,
  Moon,
  Pin,
  Repeat,
  StickyNote,
  Timer,
  Type,
  UserRoundPlus,
  Users,
  UsersRound,
} from "lucide-react";

import type { WidgetType } from "../engine/types";

export const WIDGET_GALLERY_META: Record<WidgetType, { icon: LucideIcon; description: string }> = {
  focus: { icon: CheckSquare, description: "Your queue's next tasks, to check off or start." },
  notes: { icon: FileText, description: "Recently touched notes." },
  "recent-notes": {
    icon: FileText,
    description:
      "Your recently touched notes with their first line. A globe marks a published one.",
  },
  calendar: { icon: CalendarDays, description: "What's left on today's schedule." },
  timetracking: { icon: Timer, description: "Your tracked task time this week." },
  // HW-43:
  time: { icon: Timer, description: "Your tracked time over the last 7 days, by project." },
  email: { icon: Mail, description: "Unread + snoozed + follow-ups (desktop)." },
  "recently-linked": { icon: Link2, description: "The spine's most recent links." },
  activity: {
    icon: Activity,
    description: "What happened across your work, newest first, links included.",
  },
  "needs-attention": { icon: Users, description: "Contacts that need a nudge." },
  reconnect: { icon: UserRoundPlus, description: "People you haven't touched lately." },
  clock: { icon: Clock, description: "Local time + extra timezones." },
  weather: { icon: CloudSun, description: "The sky at a place: now, its day, the next hours." },
  pomodoro: { icon: Timer, description: "A focus / break timer." },
  "focus-timer": {
    icon: Timer,
    description: "Your Focus run's clock: start, pause and see the task you're timing.",
  },
  view: { icon: List, description: "Any saved list: a Tasks view or a Chat channel." },
  deadlines: { icon: Flag, description: "Your next due dates across projects, as days left." },
  "up-next": {
    icon: AlarmClock,
    description: "Your next meeting with a countdown and Join, else your next task.",
  },
  "waiting-on": {
    icon: Hourglass,
    description: "Tasks and mail waiting on someone else, oldest first.",
  },
  "close-day": {
    icon: Moon,
    description: "What's still open at the end of the day, each with its one step.",
  },
  countdown: { icon: Hourglass, description: "Counts down to a date, an event or a due date." },
  "quick-capture": { icon: Type, description: "Drop a task into the Inbox." },
  habits: { icon: Repeat, description: "Tick off a daily habit and keep your streak." },
  pinned: { icon: Pin, description: "Pin any note, task, contact…" },
  chat: {
    icon: Inbox,
    description: "What's waiting for you in Chat: mentions, replies, messages.",
  },
  team: { icon: UsersRound, description: "What each person has on: Focus, in progress, due." },
  upcoming: { icon: CalendarClock, description: "Your coming days, from Tasks' Upcoming." },
  // HW-24: agents are drawn like people (H41 b), so no robot.
  board: { icon: Users, description: "What your agents need from you, and who's at work." },
  soundspace: {
    icon: AudioLines,
    description: "Rain, fire, noise or binaural beats, placed around your head.",
  },
  today: {
    icon: CalendarDays,
    description: "Your meetings and planned work today, with what's next.",
  },
  // HW-51:
  agenda: {
    icon: CalendarRange,
    description: "Your next seven days of meetings and events, from now, by day.",
  },
  "on-my-plate": {
    icon: CornerDownLeft,
    description: "What waits on you: tasks handed or assigned to you, mentions and messages.",
  },
  inbox: {
    icon: Mail,
    description: "Unread mail, what comes back today and what waits for a reply (Mac).",
  },
  "people-to-reach": {
    icon: UserRoundPlus,
    description: "A follow-up that's due, a lead gone quiet, someone you haven't talked to.",
  },
  "catch-up": {
    icon: Inbox,
    description: "What's waiting for you in Chat: mentions, replies, messages.",
  },
  // HW-47:
  "getting-started": {
    icon: CircleCheck,
    description: "A few setup steps that tick themselves as you go, each opening its setup.",
  },
  // HW-48:
  "project-progress": {
    icon: Folder,
    description: "One project's open work against its done, and what's due next.",
  },
  // HW-53:
  "pinned-note": {
    icon: StickyNote,
    description: "One note's content, with checklists you can tick.",
  },
  // HW-52:
  month: {
    icon: CalendarDays,
    description: "This month with your busy days marked; a day opens with its events.",
  },
  hub: {
    icon: Pin,
    description: "One client, project or item: its people, next meeting, open tasks and latest.",
  },
};
