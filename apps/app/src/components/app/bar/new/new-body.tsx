// New's body in the bar (specs/search-and-new.md §4, SN-8; frames #new-task, #new-inbox,
// #new-viewonly, #new-offline). The shared top is the same for every type: the type's token,
// the line, where it goes, the tabs row, then the pills row. Task and Inbox are the Task
// body laid out for the bar; Project, Note, Event and Booking link are their own (SN-9);
// Person and Message keep their capture body under the shared top until SN-10.
//
// "Here": a module page says what its New files into (`provideNewHere`); an opener (a
// module's "+ New", chat's "Make a task") passes its own request. What was open rides
// along as an offer (33 b).

import {
  Building2,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  CircleCheck,
  FileText,
  Hash,
  Inbox,
  Info,
  LayoutGrid,
  type LucideIcon,
  Mail,
  MessageSquare,
  User,
} from "lucide-react";
import { type ComponentType, type ReactNode, useEffect, useState } from "react";

import { BookingNewBody, EventNewBody } from "../../../../features/calendar/bar-type";
import { ChannelNewBody, MessageNewBody } from "../../../../features/chat/bar-type";
import { CompanyNewBody, PersonNewBody } from "../../../../features/contacts/bar-type";
import { EmailNewBody } from "../../../../features/email/bar-type";
import { useMailComposesHere } from "../../../../features/email/engine/on-engine";
import { NoteNewBody } from "../../../../features/notes/bar-type";
import { useFlags } from "../../../../hooks/use-flag";
import {
  CAPTURE_TYPES,
  type CaptureContext,
  type CaptureRequest,
  type CaptureTypeDef,
} from "../../../../lib/capture-registry";
import { getCaptureSource } from "../../../../lib/capture-source";
import { newHereFor } from "../../../../lib/new-here";
import { cn } from "../../../../lib/utils";
import { useWorkspace } from "../../../../providers/workspace-provider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../../../ui/dropdown-menu";
import { moduleHiddenByFlag } from "../../app-chrome-constants";
import type { NewFootHints } from "../hint-line";
import {
  type BarModuleId,
  type BarTab,
  NEW_TYPE_INFO,
  type NewTypeId,
  type NewTypeInfo,
  newTypeOf,
} from "../scope";
import type { NewTypeBodyProps } from "./new-frame";
import { ProjectNewBody } from "./project-body";
import { useOnline } from "./use-online";

const TYPE_ICON: Record<NewTypeId, LucideIcon> = {
  inbox: Inbox,
  task: CircleCheck,
  project: LayoutGrid,
  note: FileText,
  event: CalendarDays,
  booking: CalendarClock,
  email: Mail,
  person: User,
  company: Building2,
  message: MessageSquare,
  channel: Hash,
};

export type NewBodyProps = {
  scope: BarModuleId;
  /** The tab's second type (its number pressed again, 23 a). */
  second: boolean;
  /** The line, shared with Search so ⌘K and ⌘N keep the words. */
  query: string;
  onQuery: (query: string) => void;
  tabs: readonly BarTab[];
  /** The tabs row, drawn under the line. */
  tabsRow: ReactNode;
  numberLabel: (n: number) => string;
  /** What the opener asked for (null: "here"). */
  request: CaptureRequest | null;
  /** Bumped on every opening of the bar. */
  openId: number;
  onPick: (scope: BarModuleId, second: boolean) => void;
  onClose: () => void;
  registerEscape: (handler: (() => boolean) | null) => void;
  /** The line took focus: keys typed before it stop being held for it. */
  onLineFocus: () => void;
  /** The foot (the bar's hint line), told which keys work. */
  foot: (hints: NewFootHints) => ReactNode;
};

/**
 * The registered capture type whose rights make `info`: a project is made with Tasks'
 * rights, a booking link with Calendar's (SN-9).
 */
function captureDefFor(info: NewTypeInfo): CaptureTypeDef | undefined {
  const type = info.captureType ?? (info.id === "booking" ? "event" : "task");
  return CAPTURE_TYPES.find((t) => t.type === type);
}

/** What ↵, ⌘↵ and ⇧↵ do for the types whose words differ from a task's (SN-9). */
type KeyWords = Pick<NewFootHints, "enter" | "next" | "shift">;
const KEYS: Partial<Record<NewTypeId, KeyWords>> = {
  note: { enter: "Open in Notes", next: "Save, next", shift: "Body" },
  event: { enter: "Add", next: "Add, next", shift: "Notes" },
  booking: { enter: "Make link", next: "Make, next", shift: null },
};

/** "Here" in a module whose page says it (Notes' folder, Calendar's day; SN-9). */
function hereFor(info: NewTypeInfo): CaptureRequest | null {
  if (info.id === "task") return newHereFor("tasks");
  if (info.id === "note") return newHereFor("notes");
  if (info.id === "event") return newHereFor("calendar");
  return null;
}

/**
 * Types with their own body on the shared top (SN-10): the module whose edit right makes
 * them (the server's own check, which the old one-line Contacts capture leaves to the
 * server), and what their foot says. Email has no module right: it's yours, made on this
 * computer (`useMailComposesHere`, Mail 59 b).
 */
const OWN_BODIES: Partial<
  Record<
    NewTypeId,
    {
      Body: ComponentType<NewTypeBodyProps>;
      module: "contacts" | "chat" | null;
      hints: Partial<NewFootHints>;
    }
  >
> = {
  email: { Body: EmailNewBody, module: null, hints: { enter: "Open the composer", next: null } },
  person: { Body: PersonNewBody, module: "contacts", hints: {} },
  company: { Body: CompanyNewBody, module: "contacts", hints: {} },
  message: {
    Body: MessageNewBody,
    module: "chat",
    hints: { enter: "Pick", next: null, shift: "New line" },
  },
  channel: { Body: ChannelNewBody, module: "chat", hints: {} },
};

/** What the Task body opens with: the opener's request, else "here", and what was open. */
function contextFor(
  info: NewTypeInfo,
  request: CaptureRequest | null,
  openId: number,
  openToken: object,
): CaptureContext {
  const here = request ?? hereFor(info);
  // Inbox is your Inbox: never a project's "here".
  const asked: CaptureRequest =
    info.id === "inbox" ? { ...here, destination: undefined } : { ...here };
  return {
    ...asked,
    source: asked.source !== undefined ? asked.source : getCaptureSource(),
    openId,
    openToken,
    ...(info.id === "inbox" ? { inbox: true } : {}),
    // An opener's words (chat's "Make a task") are this open's own draft, as in the old
    // capture; what the person types is their kept draft, which Esc keeps.
    ...(asked.draft !== undefined ? { held: { current: null } } : {}),
  };
}

export function NewBody(props: NewBodyProps) {
  const { content, canAdd, task, hints } = useNewContent(props);
  return (
    <>
      {content}
      {props.foot({ ...hints, task, canAdd })}
    </>
  );
}

/**
 * Whether this person can make `info` here: its capture type's rights, or for a type with
 * its own body its module's edit right (Email: Mail on this computer instead).
 */
function useNewRights(info: NewTypeInfo, def: CaptureTypeDef | undefined) {
  const { modulePermissions } = useWorkspace();
  const flags = useFlags();
  const mailHere = useMailComposesHere();
  const canMake = (d: CaptureTypeDef | undefined) =>
    Boolean(d?.canWrite(modulePermissions) && !moduleHiddenByFlag(d.module, flags.on));
  const canModule = (m: "contacts" | "chat") =>
    (modulePermissions[m] === "edit" || modulePermissions[m] === "admin") &&
    !moduleHiddenByFlag(m, flags.on);
  const own = OWN_BODIES[info.id];
  const writable = !own ? canMake(def) : own.module ? canModule(own.module) : mailHere;
  return { canMake, writable, mailMissing: info.id === "email" && !mailHere };
}

function useNewContent(props: NewBodyProps): {
  content: ReactNode;
  canAdd: boolean;
  task: boolean;
  hints?: Partial<NewFootHints>;
} {
  const { scope, second, query, tabs, numberLabel, openId } = props;
  const info = newTypeOf(scope, second);
  const online = useOnline();
  const def = captureDefFor(info);
  const ownType = OWN_BODIES[info.id];
  const { canMake, writable, mailMissing } = useNewRights(info, def);
  // A body's own word for ↵ as you type (Message: Pick, then Send), for this open and type.
  const [live, setLive] = useState<{ key: string; hints: Partial<NewFootHints> } | null>(null);
  // Until the line has focus, keys typed after the verb land in `query`: the body is drawn
  // again with them (it reads its words once, when it mounts).
  const [focused, setFocused] = useState(false);
  useEffect(() => setFocused(false), [openId]);
  // One context per open and type (the old shell's was state too): the body's draft
  // effects key on it, and "here" and the source are read when it opens, not per key.
  const ctxKey = `${info.id}:${openId}`;
  const [kept, setKept] = useState<{
    key: string;
    openId: number;
    // One object per open, shared by its types' contexts ("Draft restored" once per open);
    // a remounted bar starts fresh even when its open numbers restart.
    token: object;
    context: CaptureContext;
  } | null>(null);
  let frozen = kept;
  if (frozen?.key !== ctxKey) {
    const token = kept?.openId === openId ? kept.token : {};
    frozen = {
      key: ctxKey,
      openId,
      token,
      context: contextFor(info, props.request, openId, token),
    };
    setKept(frozen);
  }

  const token = (
    <NewToken
      info={info}
      off={!writable}
      tabs={tabs}
      numberLabel={numberLabel}
      onPick={props.onPick}
    />
  );
  const tabLabel = tabs.find((t) => t.id === info.scope)?.label ?? info.label;
  const blocked = blockedNote({ info, writable, mailMissing, online, tabLabel, tabs, numberLabel });

  const task = info.captureType === "task";
  if (blocked) {
    return {
      task,
      canAdd: false,
      content: (
        <QuietNew
          token={token}
          tabsRow={props.tabsRow}
          placeholder={info.placeholder}
          words={query}
        >
          {blocked}
        </QuietNew>
      ),
    };
  }

  const key = `${info.id}:${openId}:${focused ? "" : query}`;
  const onFocusCapture = () => {
    if (focused) return;
    setFocused(true);
    props.onLineFocus();
  };

  if (info.id === "project") {
    return {
      task,
      canAdd: true,
      content: (
        <div className="contents" onFocusCapture={onFocusCapture}>
          <ProjectNewBody
            key={key}
            token={token}
            tabsRow={props.tabsRow}
            draft={query}
            onDraftChange={props.onQuery}
            onDone={props.onClose}
            registerEscape={props.registerEscape}
          />
        </div>
      ),
    };
  }

  if (ownType) {
    const Own = ownType.Body;
    return {
      task,
      canAdd: true,
      hints: liveHints(ownType.hints, live, ctxKey),
      content: (
        <div className="contents" onFocusCapture={onFocusCapture}>
          <Own
            key={key}
            token={token}
            tabsRow={props.tabsRow}
            draft={query}
            onDraftChange={props.onQuery}
            onDone={props.onClose}
            registerEscape={props.registerEscape}
            onHints={(hints) => setLive({ key: ctxKey, hints })}
          />
        </div>
      ),
    };
  }

  // Note, Event and Booking link (SN-9): their own bodies on the shared top.
  const own = ownBody({ info, key, token, props, context: frozen.context });
  if (own) {
    return {
      task,
      canAdd: true,
      hints: KEYS[info.id],
      content: (
        <div className="contents" onFocusCapture={onFocusCapture}>
          {own}
        </div>
      ),
    };
  }

  if (!def || !info.captureType) {
    return {
      task,
      canAdd: false,
      content: (
        <QuietNew
          token={token}
          tabsRow={props.tabsRow}
          placeholder={info.placeholder}
          words={query}
        >
          {`A new ${info.label.toLowerCase()} is made from ${tabLabel} for now.`}
        </QuietNew>
      ),
    };
  }

  const Body = def.Body;
  const context = frozen.context;
  if (task) {
    const calendar = tabs.find((t) => t.id === "calendar");
    const eventWritable = canMake(CAPTURE_TYPES.find((t) => t.type === "event"));
    return {
      task,
      canAdd: true,
      content: (
        <div className="contents" onFocusCapture={onFocusCapture}>
          <Body
            key={key}
            draft={query}
            onDraftChange={props.onQuery}
            writable
            onDone={props.onClose}
            context={context}
            registerEscape={props.registerEscape}
            bar={{
              token,
              tabs: props.tabsRow,
              placeholder: info.placeholder,
              // The Inbox offers the event it might be (AC25); it never switches by itself.
              makeEvent:
                info.id === "inbox" && calendar && eventWritable
                  ? { key: numberLabel(calendar.n), take: () => props.onPick("calendar", false) }
                  : null,
            }}
          />
        </div>
      ),
    };
  }

  // Any other registered type: its capture body under the shared top.
  return {
    task,
    canAdd: true,
    content: (
      <div className="flex flex-col" onFocusCapture={onFocusCapture}>
        <div className="flex min-w-0 items-center gap-2 px-3 pt-2.5 pb-1">{token}</div>
        {props.tabsRow}
        <Body
          key={key}
          draft={query}
          onDraftChange={props.onQuery}
          writable
          onDone={props.onClose}
          context={context}
          registerEscape={props.registerEscape}
        />
      </div>
    ),
  };
}

/** A body's foot words, with what it said as you typed in this open and type. */
function liveHints(
  base: Partial<NewFootHints>,
  live: { key: string; hints: Partial<NewFootHints> } | null,
  ctxKey: string,
): Partial<NewFootHints> {
  return live?.key === ctxKey ? { ...base, ...live.hints } : base;
}

/** Note's, Event's and Booking link's own body (SN-9), or null for the other types. */
function ownBody(a: {
  info: NewTypeInfo;
  key: string;
  token: ReactNode;
  props: NewBodyProps;
  context: CaptureContext;
}): ReactNode {
  const { info, key, token, props, context } = a;
  const shared = {
    token,
    tabsRow: props.tabsRow,
    draft: props.query,
    onDraftChange: props.onQuery,
    onDone: props.onClose,
  };
  if (info.id === "note") return <NoteNewBody key={key} {...shared} here={context.noteFolder} />;
  if (info.id === "event") return <EventNewBody key={key} {...shared} day={context.calendarDay} />;
  if (info.id === "booking") return <BookingNewBody key={key} {...shared} />;
  return null;
}

/** Why this type can't be made here now (view only, offline), or null (§4.5). */
function blockedNote(a: {
  info: NewTypeInfo;
  writable: boolean;
  /** Email, where Mail doesn't run (the web): it needs the desktop app (Mail 59 b). */
  mailMissing: boolean;
  online: boolean;
  tabLabel: string;
  tabs: readonly BarTab[];
  numberLabel: (n: number) => string;
}): string | null {
  if (a.mailMissing) return "Mail needs the desktop app. Your mail lives on your computer.";
  if (a.writable) {
    return a.info.online && !a.online
      ? "Needs a connection. Tasks and notes still work offline; they go out when you're back."
      : null;
  }
  const taskTab = a.tabs.find((t) => t.id === "tasks");
  const orTask =
    a.info.captureType === "task" || !taskTab
      ? ""
      : `, or press ${a.numberLabel(taskTab.n)} for a task`;
  return `View only in ${a.tabLabel}. Ask an owner for edit access${orTask}.`;
}

/** The type's token at the line's left: its icon and word; a menu of the tab's types. */
function NewToken({
  info,
  off,
  tabs,
  numberLabel,
  onPick,
}: {
  info: NewTypeInfo;
  off: boolean;
  tabs: readonly BarTab[];
  numberLabel: (n: number) => string;
  onPick: (scope: BarModuleId, second: boolean) => void;
}) {
  // The Inbox's token is a task, as in frame #new-inbox (its menu row says where it lands).
  const Icon = TYPE_ICON[info.id === "inbox" ? "task" : info.id];
  const types = Object.values(NEW_TYPE_INFO).filter((t) => tabs.some((tab) => tab.id === t.scope));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-slot="bar-new-token"
          aria-label={`Make: ${info.label}`}
          className={cn(
            "flex h-(--ctrl-h-sm) shrink-0 items-center gap-1.5 rounded-md bg-state-active pr-2 pl-1.5 text-sm font-medium text-foreground",
            "transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-active-hover",
            "outline-none focus-visible:ring-2 focus-visible:ring-ring",
            off && "opacity-50",
          )}
        >
          <Icon className="size-icon-sm text-muted-foreground" aria-hidden />
          {info.label}
          <ChevronDown className="size-icon-xs text-muted-foreground" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48">
        <DropdownMenuRadioGroup
          value={info.id}
          onValueChange={(id) => {
            const next = NEW_TYPE_INFO[id as NewTypeId];
            if (next) onPick(next.scope, next.second);
          }}
        >
          {types.map((t) => {
            const TIcon = TYPE_ICON[t.id];
            const tab = tabs.find((x) => x.id === t.scope);
            return (
              <DropdownMenuRadioItem key={t.id} value={t.id}>
                <TIcon aria-hidden />
                {t.id === "inbox" ? "Task in Inbox" : t.label}
                {tab ? (
                  <DropdownMenuShortcut>
                    {t.second ? `${numberLabel(tab.n)} twice` : numberLabel(tab.n)}
                  </DropdownMenuShortcut>
                ) : null}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A type you can't make here right now: the top as usual, the line quiet, and why. */
function QuietNew({
  token,
  tabsRow,
  placeholder,
  words,
  children,
}: {
  token: ReactNode;
  tabsRow: ReactNode;
  placeholder: string;
  /** What was typed: kept on the line, for when you switch to a type you can make. */
  words: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col" data-slot="bar-new-quiet">
      <div className="flex min-w-0 items-start gap-2 px-3 pt-2.5 pb-1">
        {token}
        <span
          className={cn(
            "min-w-0 flex-1 truncate py-0.5 text-base",
            words ? "text-foreground" : "text-subtle-foreground",
          )}
        >
          {words || placeholder}
        </span>
      </div>
      {tabsRow}
      <p
        className="flex items-center gap-1.5 border-t border-hairline px-3 pt-2 pb-2.5 text-sm text-muted-foreground"
        aria-live="polite"
      >
        <Info aria-hidden className="size-icon-sm shrink-0" />
        {children}
      </p>
    </div>
  );
}
