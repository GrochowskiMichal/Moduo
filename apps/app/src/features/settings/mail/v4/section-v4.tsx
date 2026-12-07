// Settings → Mail with Mail v4 on (MV4-12a, specs/mail-v4.md §14, AC62, AC64): connects
// `MailViewV4` and its pages to the runtime. Loaded only when `moduo:mail:v4` is on
// (MailSection lazy-loads it), so today's Settings → Mail is unchanged with it off.
//
// One source for each setting: Display and the Screener go through Mail's own path
// (the mail store, the behavior mirror and the account's prefs), the notification
// modes through `v4/notify-modes`, grouped senders through `v4/grouped-senders`, and
// items (signatures, Auto Bcc, templates, rules, people) through the settings mirror,
// which then tells the open Mail page to pull them. In the lab (the fixture engine)
// items are the lab's, edited in memory.

import { useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { disconnectMailAccount, unsentCopy } from "@/features/email/disconnect";
import {
  mailEngineMode,
  mailFixtureScenario,
  readMailBehavior,
  sanitizeMailBehavior,
  writeMailBehavior,
} from "@/features/email/engine/behavior";
import {
  type EmailSettingsMirror,
  startEmailSettingsMirror,
} from "@/features/email/settings/mirror";
import { announceEmailSettingsChanged } from "@/features/email/settings/settings-changed";
import { mailStore } from "@/features/email/store/mail-store";
import { useMailStore } from "@/features/email/store/use-mail-store";
import type { FakeSettingsLab } from "@/features/email/testing/fake-engine-settings";
import { ConnectSlot, type MailConnectRequest } from "@/features/email/ui/connect-slot";
import { loadRuntimeBookingLinks } from "@/features/email/v4/booking-links";
import { saveMailDisplay, useMailDisplay } from "@/features/email/v4/display";
import { ungroupFor, useGroupedSenders } from "@/features/email/v4/grouped-senders";
import { countsPriority, setNotifyMode, useNotifyModes } from "@/features/email/v4/notify-modes";
import {
  useSuggestFollowUps,
  writeSuggestFollowUps,
} from "@/features/email/v4/suggested-followups";
import { templatesFromItems } from "@/features/email/v4/templates";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { getRuntime, isTauriRuntime } from "@/lib/runtime";
import type { EmailRuntime, EmailSettingsItem } from "@/lib/runtime.types.email";
import type { MailAccount } from "@/lib/runtime.types.mail-engine";
import type { MailSettingsEngine, MailStorageStats } from "@/lib/runtime.types.mail-settings";
import { useAuth } from "@/providers/auth-provider";

import { SettingsSectionShell } from "../../sections/section-shell";
import type { ItemActions } from "../items-groups";
import { gbToBytes, itemsOfKind, newItemId, nextPosition } from "../model";
import { ruleApplyPort } from "../rule-apply-port";
import { type MailComputerV4, type MailPageV4, MailViewV4 } from "./mail-view-v4";
import { sharedDepth, TODAY_DEPTHS, toV4Account } from "./model";
import { type AccountPageActions, MailPagesV4 } from "./pages-v4";

const EMPTY: EmailSettingsItem[] = [];
const noop = () => () => {};
const lab = () => mailEngineMode() === "fixture";

function fail(what: string) {
  return (e: unknown) => toast.error(e instanceof Error ? e.message : `Couldn't ${what}.`);
}

type LabModule = typeof import("@/features/email/testing/fixture-settings-lab");

/** The settings items: the mirror's, or the lab's on the fixture engine. */
function useItems(userId: string | null, pending: Map<string, Promise<unknown>>) {
  const [mirror, setMirror] = useState<EmailSettingsMirror | null>(null);
  const [labMod, setLab] = useState<LabModule | null>(null);
  useEffect(() => {
    if (lab()) {
      void import("@/features/email/testing/fixture-settings-lab").then(setLab);
      return;
    }
    if (!userId) return;
    const started = startEmailSettingsMirror(userId);
    setMirror(started?.mirror ?? null);
    return () => started?.stop();
  }, [userId]);
  const synced = useSyncExternalStore(mirror?.subscribe ?? noop, mirror?.items ?? (() => EMPTY));
  const labItems = useSyncExternalStore(
    labMod?.subscribeLabSettings ?? noop,
    () => labMod?.labSettingsItems(mailFixtureScenario()) ?? EMPTY,
  );
  const items = labMod ? labItems : synced;
  const actions = useMemo<ItemActions>(() => {
    const write = (input: Pick<EmailSettingsItem, "id" | "kind" | "value" | "position">) => {
      if (labMod) return labMod.upsertLabSetting(input);
      const saved = mirror?.upsert(input);
      if (!saved) return;
      // A new rule's "apply to existing" waits for this save (rule-apply-port.ts).
      pending.set(
        input.id,
        saved.catch(() => {}),
      );
      void saved.then(announceEmailSettingsChanged, fail("save that"));
    };
    return {
      add: (kind, value) => {
        const id = newItemId();
        write({ id, kind, value, position: nextPosition(itemsOfKind(items, kind)) });
        return id;
      },
      update: (item, value, position) =>
        write({ id: item.id, kind: item.kind, value, position: position ?? item.position }),
      remove: (id) => {
        if (labMod) return labMod.removeLabSetting(id);
        void mirror?.remove(id).then(announceEmailSettingsChanged, fail("delete that"));
      },
    };
  }, [items, labMod, mirror, pending]);
  return { items, actions };
}

/** The accounts: the mail store's while the engine runs, else a one-off read. */
function useAccountsV4() {
  const engine = useMailStore((s) => s.engine);
  const live = useMailStore((s) => s.accounts);
  const loadedLive = useMailStore((s) => s.counts !== null);
  const [read, setRead] = useState<MailAccount[] | null>(null);
  const email = getRuntime()?.email;
  useEffect(() => {
    if (engine || !email) return;
    void email.listAccounts().then(
      (rows) => setRead((rows as Record<string, unknown>[]).map(toV4Account)),
      () => setRead([]),
    );
  }, [engine, email]);
  // A change made here (agents, depth) reaches every reader of the store.
  const reread = useCallback(async () => {
    if (!engine) return;
    const accounts = await engine.listAccounts();
    mailStore.setState({ accounts });
  }, [engine]);
  return engine
    ? { engine, accounts: live, loaded: loadedLive, reread }
    : { engine, accounts: read ?? [], loaded: read !== null || !email, reread };
}

/** This computer's settings port: the engine's, or the lab's on the fixture engine. */
function useComputerPort(engine: object | null) {
  const [labPort, setLabPort] = useState<FakeSettingsLab | null>(null);
  useEffect(() => {
    if (!lab() || !engine) return;
    void import("@/features/email/testing/fake-engine-settings").then((m) =>
      setLabPort(m.fakeSettingsFor(engine)),
    );
  }, [engine]);
  const email = getRuntime()?.email;
  const settings: MailSettingsEngine | null = labPort?.settings ?? email?.settings ?? null;
  const setDepth = labPort
    ? labPort.setHistoryDepth
    : email
      ? (input: { accountId: string; depth: string }) => email.setHistoryDepth(input)
      : null;
  return { settings, setDepth };
}

/** Behavior changes through Mail's own path (the store, the mirror, the account). */
function useBehaviorV4(userId: string | null) {
  const behavior = useMailStore((s) => s.behavior);
  const hasEngine = useMailStore((s) => s.engine !== null);
  useEffect(() => {
    // No engine (the web): the store never read this person's behavior.
    if (!hasEngine) mailStore.setState({ behavior: readMailBehavior() });
  }, [hasEngine]);
  const [, setDisplay] = useMailDisplay(mailStore);
  const setBehavior = useCallback(
    (patch: Parameters<typeof saveMailDisplay>[1]) => {
      const next = sanitizeMailBehavior({ ...mailStore.getState().behavior, ...patch });
      mailStore.setState({ behavior: next });
      writeMailBehavior(next);
      saveMailDisplay(userId, patch);
    },
    [userId],
  );
  return { behavior, setDisplay, setBehavior };
}

/** The booking link Calendar offers (`/book`'s), as "moduo.app/b/northwind". */
function useBookingLink(): string | null {
  const { userId, runtime } = useAuth();
  const selectedWorkspaceId = useContext(WorkspaceContext)?.selectedWorkspaceId ?? null;
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    const done = (url: string | undefined) => {
      if (!gone) setLink(url ?? null);
    };
    if (lab()) {
      void import("@/features/email/testing/fixture-settings").then((m) =>
        done(m.v4ComposeWorld(mailFixtureScenario()).bookingLinks[0]?.url),
      );
    } else if (runtime && selectedWorkspaceId && userId) {
      void loadRuntimeBookingLinks(runtime.calendar, {
        workspaceId: selectedWorkspaceId,
        userId,
      }).then(
        (links) => done(links[0]?.url),
        () => done(undefined),
      );
    }
    return () => {
      gone = true;
    };
  }, [runtime, selectedWorkspaceId, userId]);
  return link;
}

function useStorage(settings: MailSettingsEngine | null, accountsKey: string) {
  const [stats, setStats] = useState<MailStorageStats[]>([]);
  const [isDefault, setIsDefault] = useState(false);
  const reload = useCallback(async () => {
    if (!settings) return;
    setStats(await settings.storageStats());
    setIsDefault(await settings.isDefaultMailApp());
  }, [settings]);
  useEffect(() => {
    void accountsKey;
    void reload().catch(() => {});
  }, [reload, accountsKey]);
  return { stats, isDefault, reload };
}

type After = (p: Promise<unknown>, what: string, done?: string) => void;

/** On this computer's rows: history kept (every account at once) and the default mail app. */
function computerProps(a: {
  settings: MailSettingsEngine | null;
  setDepth: ((input: { accountId: string; depth: string }) => Promise<unknown>) | null;
  accounts: readonly MailAccount[];
  stats: readonly MailStorageStats[];
  isDefault: boolean;
  after: After;
}): MailComputerV4 | null {
  const { settings, setDepth, accounts, stats, after } = a;
  if (!settings) return null;
  // Accounts that keep different depths read as mixed; a choice here sets every one.
  const { depth, mixed } = sharedDepth(accounts);
  return {
    depth,
    mixed,
    depths: settings.historyDepths ?? TODAY_DEPTHS,
    bytes: stats.length ? stats.reduce((n, s) => n + s.mailBytes + s.attachmentBytes, 0) : null,
    onDepth: (depth) => {
      if (!setDepth) return;
      after(
        Promise.all(accounts.map((x) => setDepth({ accountId: x.id, depth }))),
        "change the history kept",
      );
    },
    isDefault: a.isDefault,
    onDefault: () =>
      after(
        settings.makeDefaultMailApp().then((ok) => {
          if (!ok) throw new Error("Your computer didn't make Moduo the default mail app.");
        }),
        "make Moduo the default",
        "Moduo is now the default mail app",
      ),
  };
}

/** An account's page: Sync now, Reconnect, Remove from this computer, room and Clear. */
function accountActions(a: {
  email: EmailRuntime | undefined;
  settings: MailSettingsEngine | null;
  reconnect: (id: string) => void;
  after: After;
  onRemoved: () => void;
}): AccountPageActions {
  const { email, settings, reconnect, after } = a;
  return {
    reconnect,
    syncNow: email
      ? (id) => after(email.syncNow({ accountId: id }), "sync that account")
      : undefined,
    remove: (id) => {
      if (!email) return;
      void disconnectMailAccount(
        email,
        id,
        (unsent, proceed) =>
          toast(unsentCopy(unsent), { action: { label: "Remove anyway", onClick: proceed } }),
        () => {
          toast.success("Removed from this computer");
          a.onRemoved();
        },
      ).catch(fail("remove the account"));
    },
    setCap: settings
      ? (id, gb) =>
          after(settings.setDiskCap({ accountId: id, bytes: gbToBytes(gb) }), "set the room")
      : undefined,
    clearAttachments: settings
      ? (id) => after(settings.clearAttachments(id), "clear attachments", "Attachments cleared")
      : undefined,
    clearDownloaded: settings
      ? (id) =>
          after(settings.clearDownloaded(id), "clear downloaded mail", "Downloaded mail cleared")
      : undefined,
  };
}

export function MailSectionV4() {
  const { userId } = useAuth();
  const email = getRuntime()?.email;
  const [pending] = useState(() => new Map<string, Promise<unknown>>());
  const { items, actions } = useItems(userId, pending);
  const { engine, accounts, loaded, reread } = useAccountsV4();
  const { settings, setDepth } = useComputerPort(engine);
  const { stats, isDefault, reload } = useStorage(settings, accounts.map((a) => a.id).join());
  const { behavior, setDisplay, setBehavior } = useBehaviorV4(userId);
  const modes = useNotifyModes(userId);
  const priorityCounted = useMailStore((s) => countsPriority(s.counts));
  const suggestFollowUps = useSuggestFollowUps(userId);
  const grouped = useGroupedSenders(userId);
  const bookingLink = useBookingLink();
  const [page, setPage] = useState<MailPageV4 | null>(null);
  const [connect, setConnect] = useState<MailConnectRequest | null>(null);
  const ruleApply = useMemo(() => ruleApplyPort(engine, pending), [engine, pending]);

  const groupedEntries = useMemo(
    () => [
      ...grouped.senders.map((s) => ({ key: s, label: s })),
      ...grouped.domains.map((d) => ({ key: `@${d}`, label: d })),
    ],
    [grouped],
  );
  const after = (p: Promise<unknown>, what: string, done?: string) =>
    void p
      .then(() => {
        if (done) toast.success(done);
        return Promise.all([reread(), reload()]);
      })
      .catch(fail(what));
  const reconnect = (id: string) =>
    setConnect({ reconnect: accounts.find((a) => a.id === id) ?? null });
  const onRemoved = () => {
    setPage(null);
    void reread().catch(() => {});
  };

  const computer = computerProps({ settings, setDepth, accounts, stats, isDefault, after });
  const setBodies = engine?.setAgentsReadBodies?.bind(engine);

  return (
    <SettingsSectionShell title="Mail">
      {page ? (
        <MailPagesV4
          page={page}
          onBack={() => setPage(null)}
          accounts={accounts}
          items={items}
          actions={actions}
          ruleApply={ruleApply}
          grouped={groupedEntries}
          onUngroup={(key) => ungroupFor(userId, key)}
          behavior={behavior}
          onBehavior={setBehavior}
          stats={stats}
          account={accountActions({ email, settings, reconnect, after, onRemoved })}
        />
      ) : (
        <MailViewV4
          loaded={loaded}
          accounts={accounts}
          items={items}
          behavior={behavior}
          onDisplay={setDisplay}
          onScreener={(on) => setBehavior({ screener: on })}
          followUps={
            engine?.followUpSuggestions
              ? { on: suggestFollowUps, onChange: (on) => writeSuggestFollowUps(userId, on) }
              : undefined
          }
          modes={modes}
          priorityCounted={priorityCounted}
          onMode={(id, mode) => setNotifyMode(userId, id, mode)}
          groupedNames={groupedEntries.map((g) => g.label)}
          templates={templatesFromItems(items).length}
          snippets={items.filter((i) => i.kind === "snippet").length}
          bookingLink={bookingLink}
          computer={computer}
          onAgentsBodies={
            setBodies ? (id, on) => after(setBodies(id, on), "change what agents can read") : null
          }
          onOpen={setPage}
          onReconnect={reconnect}
          onConnect={() => setConnect({ reconnect: null })}
          // The web has no mail engine: accounts are connected in the desktop app.
          web={!engine && !isTauriRuntime() && !lab()}
          onOpenUrl={(url) => {
            const open = getRuntime()?.window.openExternalUrl;
            if (open) void open(url);
            else window.open(url, "_blank", "noopener");
          }}
        />
      )}
      <ConnectSlot
        request={connect}
        onClose={() => {
          setConnect(null);
          void reread().catch(() => {});
        }}
      />
    </SettingsSectionShell>
  );
}
