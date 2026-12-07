// What the route hands MailPage on top of the engine (MR-14/MR-11 wiring): the
// spine gestures over the runtime, today's tasks, the `l` link picker, the
// composer's aliases/snippets/contacts, the custom tabs and "Add as contact". Needs a
// <TasksProvider> above it (the Tasks inbox and today's tasks).

import { taskCategoryOf } from "@contracts/vocabularies";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import type { EntityRef } from "@/lib/entity-links";
import type { EmailSettingsItem } from "@/lib/runtime.types.email";
import { taskDueDay } from "@/lib/task-rows";
import { useAuth } from "@/providers/auth-provider";
import { useWorkspace } from "@/providers/workspace-provider";

import { useCalendarModule } from "../../calendar/hooks/use-calendar-module";
import { useMentionSearch } from "../../spine/hooks/use-mention-search";
import { MentionPicker } from "../../spine/ui/mention-picker";
import { endPosition, makeTask } from "../../tasks/helpers";
import { useTaskCommands, useTasksReader, useTasksSelector } from "../../tasks/tasks-context";
import { createMailSpineCommands } from "../commands/spine";
import { createMailCommands } from "../commands/triage";
import type { RecipientGroup } from "../compose/recipient-field";
import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
import type { MailContactDetail } from "../panels/contact-view";
import { contactDetailFrom, isDueOn, taskDetailFrom } from "../panels/panel-wiring";
import type { MailTaskDetail } from "../panels/task-view";
import { eventsBetween, todayEvents as eventsToday } from "../panels/today-events";
import type { TodayTask } from "../panels/today-panel";
import { isLinked, linkPickerHint } from "../reader/thread-links";
import type { MailWho } from "../reader/who-card";
import { type EmailSettingsMirror, startEmailSettingsMirror } from "../settings/mirror";
import { refreshOnSettingsChanged } from "../settings/settings-changed";
import { mailStore } from "../store/mail-store";
import type { MailLinkPickerArgs, MailPageProps } from "../ui/mail-page";
import {
  aliasesFromItems,
  createRuntimeSpinePort,
  customTabsFromItems,
  localDate,
  priorityPeopleFromItems,
  rulesFromItems,
  snippetsFromItems,
  type SpineRuntime,
  whoFromLinks,
} from "../ui/mail-page-wiring";
import { loadRuntimeBookingLinks } from "../v4/booking-links";
import type { BookingLink } from "../v4/composer-editor";
import { useProjectSuggest, withSuggested } from "../v4/link-suggest";
import { publishTaskFacts, type RowTaskFact } from "../v4/row-links";
import { templatesFromItems } from "../v4/templates";
import { useEmailTissue } from "./use-email-tissue";

const EMPTY: never[] = [];

/** "Tomasz" from "Tomasz Nowak". */
const firstWord = (name: string) => name.trim().split(/\s+/)[0] ?? "";
const noop = () => () => {};

type ContactRow = {
  id: string;
  name: string;
  emails: string[];
  title?: string | null;
  company?: string | null;
  companyId?: string | null;
};

function LinkPicker({
  open,
  onOpenChange,
  onPick,
  linked = [],
  onUnlink,
  suggested,
}: MailLinkPickerArgs) {
  const { runtime } = useAuth();
  const { selectedWorkspaceId } = useWorkspace();
  const search = useMentionSearch({
    runtime,
    workspaceId: selectedWorkspaceId,
    trigger: "ref",
    types: ["task", "contact", "note", "project"],
    canCreate: false,
    createType: null,
    includePeople: false,
    enabled: open,
  });
  // The panel's "Link to {project}" leads while nothing is typed, so ↵ takes it (169).
  const candidates = withSuggested(search.candidates, search.query ? null : suggested);
  return (
    <MentionPicker
      open={open}
      onOpenChange={onOpenChange}
      trigger={<span aria-hidden className="pointer-events-none absolute top-2 left-1/3 h-0 w-0" />}
      candidates={candidates}
      query={search.query}
      onQueryChange={search.setQuery}
      loading={search.loading && candidates.length === 0}
      placeholder="Link to a task, contact, note or project…"
      emptyLabel="Nothing to link."
      hintFor={(c) => (c.kind === "entity" ? linkPickerHint(linked, c.ref) : null)}
      onSelect={(c) => {
        if (c.kind !== "entity") return;
        const target = { type: c.ref.type, id: c.ref.id, label: c.label };
        // A row already linked toggles the link off (specs/mail-v3.md §8).
        if (onUnlink && isLinked(linked, c.ref)) onUnlink(target);
        else if (c.ref.id.startsWith("fixture:")) toast("The lab's project isn't in Moduo.");
        else onPick(target);
      }}
    />
  );
}

/** The fixture's lab Settings (custom tabs, aliases, snippets) in place of the mirror's,
 *  loaded on demand so the fixture stays out of the main bundle (MV-12). */
function useFixtureSettings(): EmailSettingsItem[] {
  const [items, setItems] = useState<EmailSettingsItem[]>(EMPTY);
  useEffect(() => {
    if (mailEngineMode() !== "fixture") return;
    let gone = false;
    let off = () => {};
    // The lab's items change when Settings → Mail edits them (MV4-12a).
    void import("../testing/fixture-settings-lab").then((m) => {
      if (gone) return;
      const read = () => setItems(m.labSettingsItems(mailFixtureScenario()));
      read();
      off = m.subscribeLabSettings(read);
    });
    return () => {
      gone = true;
      off();
    };
  }, []);
  return items;
}

type ComposeWorld = { groups: RecipientGroup[]; bookingLinks: BookingLink[] };

/** Mail v4's composer stand-ins in the fixture's v4 world (groups, booking links). */
function useFixtureComposeWorld(): ComposeWorld | null {
  const [world, setWorld] = useState<ComposeWorld | null>(null);
  useEffect(() => {
    if (mailEngineMode() !== "fixture") return;
    let gone = false;
    void import("../testing/fixture-settings").then((m) => {
      const w = m.v4ComposeWorld(mailFixtureScenario());
      if (
        !gone &&
        (w.groups.length || w.bookingLinks.length || mailFixtureScenario().includes("v4"))
      )
        setWorld(w);
    });
    return () => {
      gone = true;
    };
  }, []);
  return world;
}

export function useMailPageWiring(): Partial<MailPageProps> {
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId: workspaceId, modulePermissions, members } = useWorkspace();
  // Today panel events: the Calendar module's own data hook (its cache, live feed).
  const calendar = useCalendarModule(runtime, {
    userId,
    workspaceId,
    modulePermission: modulePermissions.calendar,
  });
  const inbox = useTasksSelector((d) => d.inbox);
  const liveTasks = useTasksSelector((d) => d.liveTasks);
  const buckets = useTasksSelector((d) => d.buckets);
  const statuses = useTasksSelector((d) => d.statuses);
  const tissue = useEmailTissue(runtime, workspaceId);
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [mirror, setMirror] = useState<EmailSettingsMirror | null>(null);

  useEffect(() => {
    if (!userId) return;
    const started = startEmailSettingsMirror(userId);
    setMirror(started?.mirror ?? null);
    // A save in Settings → Mail reaches the composer at once (MV4-12a).
    const off = started ? refreshOnSettingsChanged(started.mirror) : () => {};
    return () => {
      off();
      started?.stop();
    };
  }, [userId]);
  const synced = useSyncExternalStore(mirror?.subscribe ?? noop, mirror?.items ?? (() => EMPTY));
  const labItems = useFixtureSettings();
  const labCompose = useFixtureComposeWorld();
  const items = useMemo(
    () => (labItems.length ? [...synced, ...labItems] : synced),
    [synced, labItems],
  );

  useEffect(() => {
    if (!runtime || !workspaceId) return;
    let gone = false;
    void runtime.contacts.list(workspaceId).then(
      (b) => {
        if (gone) return;
        const company = new Map(b.companies.map((co) => [co.id, co.name]));
        setContacts(
          b.contacts.map((c) => ({
            id: c.id,
            name: c.name,
            emails: [c.email ?? "", ...c.emails.map((e) => e.value)]
              .map((e) => e.trim().toLowerCase())
              .filter(Boolean),
            title: c.title,
            company: c.companyId ? (company.get(c.companyId) ?? null) : null,
            companyId: c.companyId ?? null,
          })),
        );
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [runtime, workspaceId]);

  const today = localDate(Date.now());
  const todayTasks = useMemo<TodayTask[]>(
    () => liveTasks.filter((t) => isDueOn(t, today)).map((t) => ({ id: t.id, title: t.title })),
    [liveTasks, today],
  );

  // Mail v4's rows name each email's task and its due day, and a teammate's name when
  // it's theirs ("Task due Fri", "Assigned to Tomasz"): Tasks' side of the join.
  useEffect(() => {
    if (!workspaceId) return;
    const first = new Map(
      (members ?? []).map((m) => [m.userId, firstWord(m.displayName ?? "")] as const),
    );
    const facts = new Map<string, RowTaskFact>();
    for (const t of liveTasks) {
      const category = taskCategoryOf(t);
      const theirs = !!t.assigneeId && t.assigneeId !== userId;
      facts.set(t.id, {
        due: taskDueDay(t),
        open: category !== "done" && category !== "wont_do",
        assignee: theirs ? first.get(t.assigneeId ?? "") || "a teammate" : null,
      });
    }
    publishTaskFacts(workspaceId, facts);
  }, [workspaceId, liveTasks, members, userId]);

  // An invite's day in the reader (E6): Calendar's events from a week back to six months
  // ahead; unknown (nothing claimed about the day) while Calendar loads or can't be read.
  const readerEvents = useMemo(() => {
    if (calendar.loading || calendar.degraded) return undefined;
    const now = new Date(`${today}T12:00:00`).getTime();
    return eventsBetween(calendar.events, now - 7 * 86_400_000, now + 183 * 86_400_000);
  }, [calendar.events, calendar.loading, calendar.degraded, today]);

  const todayEvents = useMemo(
    // Noon of `today` (local), so the list re-cuts when the day rolls over.
    () => eventsToday(calendar.events, new Date(`${today}T12:00:00`).getTime()),
    [calendar.events, today],
  );

  const selfAliases = useMemo(() => aliasesFromItems(items).map((a) => a.address), [items]);
  const spine = useMemo(() => {
    if (!runtime || !workspaceId) return null;
    const refKeys = new Set(tissue.tissueRefs.map((r) => r.threadKey));
    const refIds = new Map(tissue.tissueRefs.map((r) => [r.threadKey, r.id] as const));
    // The fixture's threads have no cloud refs: its row flags read no links.
    const readsLinks = mailEngineMode() !== "fixture";
    const triage = createMailCommands(mailStore);
    return createMailSpineCommands(
      createRuntimeSpinePort({
        runtime: runtime as unknown as SpineRuntime,
        workspaceId,
        // Unsure (not read yet, failed, past the cap): it may exist, so Undo keeps it.
        hasRef: (key) => !tissue.complete || refKeys.has(key),
        refIdFor: readsLinks ? (key) => refIds.get(key) ?? null : undefined,
        realAccounts: readsLinks,
        contacts,
        // Your accounts and send-as aliases: the email's person is never you.
        selfAddresses: () => [
          ...mailStore.getState().accounts.map((acc) => acc.address),
          ...selfAliases,
        ],
        makeTask: ({ title, description, dueDate }) => {
          if (!inbox) throw new Error("Your Tasks inbox isn't ready yet.");
          const position = endPosition(liveTasks.filter((t) => t.bucketId === inbox.id));
          return makeTask({
            workspaceId,
            bucketId: inbox.id,
            title,
            description,
            dueDate,
            position,
          });
        },
        markDone: async (threadId) => {
          await triage.apply({ kind: "done", threadIds: [threadId] });
          return async () => void (await triage.undo());
        },
      }),
    );
  }, [
    runtime,
    workspaceId,
    tissue.tissueRefs,
    tissue.complete,
    contacts,
    inbox,
    liveTasks,
    selfAliases,
  ]);

  const customTabs = useMemo(() => customTabsFromItems(items), [items]);
  const rules = useMemo(() => rulesFromItems(items), [items]);
  const priorityPeople = useMemo(() => priorityPeopleFromItems(items), [items]);

  // The reader's who-card (MV-8): the contact, and what is open with them in the spine.
  const whoFor = useCallback(
    async (address: string): Promise<MailWho | null> => {
      const contact = contacts.find((c) => c.emails.includes(address.toLowerCase()));
      if (!contact || !runtime || !workspaceId) return null;
      const links = await runtime.spine
        .listLinks({ workspaceId, entityType: "contact", entityId: contact.id })
        .catch(() => []);
      return whoFromLinks({
        contact: {
          id: contact.id,
          name: contact.name,
          title: contact.title ?? null,
          company: contact.company ?? null,
        },
        links,
        openTaskIds: new Set(
          liveTasks.filter((t) => t.status !== "done" && t.status !== "archived").map((t) => t.id),
        ),
        events: calendar.events,
        nowMs: Date.now(),
      });
    },
    [contacts, runtime, workspaceId, liveTasks, calendar.events],
  );

  // The side panel's Contact view (§10): the open tasks, notes and meetings by name.
  const contactDetailFor = useCallback(
    async (address: string): Promise<MailContactDetail | null> => {
      const contact = contacts.find((c) => c.emails.includes(address.toLowerCase()));
      if (!contact || !runtime || !workspaceId) return null;
      const links = await runtime.spine
        .listLinks({ workspaceId, entityType: "contact", entityId: contact.id })
        .catch(() => []);
      const noteRefs = links
        .flatMap((l) => [
          { type: l.sourceType, id: l.sourceId },
          { type: l.targetType, id: l.targetId },
        ])
        .filter((r) => r.type === "note");
      const records = noteRefs.length
        ? await runtime.spine
            .getEntities({ workspaceId, refs: noteRefs as EntityRef[] })
            .catch(() => [])
        : [];
      return contactDetailFrom({
        contactId: contact.id,
        links,
        tasks: liveTasks,
        labels: new Map(records.map((r) => [`${r.type}:${r.id}`, r.label])),
        events: calendar.events,
        nowMs: Date.now(),
      });
    },
    [contacts, runtime, workspaceId, liveTasks, calendar.events],
  );

  // The side panel's Task view (§10): a linked task from the Tasks data, its assignee
  // named from the workspace's people.
  const people = useMemo(() => {
    const names = new Map(
      (members ?? []).map((m) => [m.userId, m.displayName?.trim() || null] as const),
    );
    return { selfId: userId ?? null, nameOf: (id: string) => names.get(id) ?? null };
  }, [members, userId]);
  const taskFor = useCallback(
    (taskId: string): MailTaskDetail | null => {
      const task = liveTasks.find((t) => t.id === taskId);
      return task
        ? taskDetailFrom(task, { projects: buckets, statuses, nowMs: Date.now(), people })
        : null;
    },
    [liveTasks, buckets, statuses, people],
  );

  // The just-made task's title, renamed in the side panel (specs/mail-improve.md AC13).
  const taskCommands = useTaskCommands();
  const onRenameTask = useCallback(
    (taskId: string, title: string) => taskCommands.patchTask(taskId, { title }),
    [taskCommands],
  );

  // Mail v4's Task view: the check on the email's task (MV4-5). It sets the state asked
  // for, so a task already there (Done under any status name) is left as it is. True only
  // when Tasks took the change: a refused write (no edit access, an archived project)
  // leaves the task as it was, and the panel then leaves the email alone too.
  const readTasks = useTasksReader();
  const completeTask = useCallback(
    (taskId: string, done: boolean) => {
      const task = liveTasks.find((t) => t.id === taskId);
      if (!task) return false;
      if ((taskCategoryOf(task) === "done") === done) return true;
      taskCommands.toggleDone(task);
      // Tasks shows a change it took at once; a refused one leaves the row as it was. (A
      // repeating task that moved on to its next date changed too.)
      const now = readTasks().liveTasks.find((t) => t.id === taskId);
      return (
        !!now && ((taskCategoryOf(now) === "done") === done || now.updatedAt !== task.updatedAt)
      );
    },
    [liveTasks, taskCommands, readTasks],
  );

  // `/book`: the fixture's links in its v4 world, else Calendar's open booking link.
  const loadBookingLinks = useCallback(async (): Promise<BookingLink[]> => {
    if (labCompose) return labCompose.bookingLinks;
    if (!runtime || !workspaceId || !userId) return [];
    return loadRuntimeBookingLinks(runtime.calendar, { workspaceId, userId }).catch(
      (e: unknown) => {
        console.warn("[mail] booking links:", e);
        return [];
      },
    );
  }, [labCompose, runtime, workspaceId, userId]);
  const templates = useMemo(() => templatesFromItems(items), [items]);

  // "Link to {project}" in the right panel (call 169), from what is already loaded.
  const suggestProjectFor = useProjectSuggest(workspaceId, {
    refs: tissue.tissueRefs,
    // A store read before Tasks loaded (or a test's) may have no projects yet.
    projects: buckets ?? EMPTY,
    contacts,
  });

  const composeContacts = useMemo(
    () => contacts.flatMap((c) => c.emails.map((email) => ({ name: c.name, email }))),
    [contacts],
  );

  return {
    spine,
    todayTasks,
    todayEvents,
    readerEvents,
    renderLinkPicker: (args) => <LinkPicker {...args} />,
    aliases: aliasesFromItems(items),
    snippets: snippetsFromItems(items),
    templates,
    // Contacts has no groups API yet: the v4 fixture's group stands in (16 b).
    groups: labCompose?.groups ?? EMPTY,
    loadBookingLinks,
    customTabs,
    rules,
    priorityPeople,
    contacts: composeContacts,
    whoFor,
    contactDetailFor,
    suggestProjectFor,
    taskFor,
    onRenameTask,
    completeTask,
    onAddContact: (email, name) => {
      if (!runtime || !workspaceId) return;
      void runtime.contacts.createContact({ workspaceId, name: name || email, email }).then(
        (c) => {
          setContacts((list) => [
            ...list,
            { id: c.id, name: c.name, emails: [email.toLowerCase()] },
          ]);
          toast(`Added ${c.name}`);
        },
        () => toast.error("Couldn't add the contact."),
      );
    },
  };
}
