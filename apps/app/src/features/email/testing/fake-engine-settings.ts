// MV4-12a: Settings → Mail on the fixture engine (the `v4` world only), standing in
// for the engine lane until the real engine has it: Priority people's unread per
// account (the badge of an account set to "Priority people"), when Google signed
// Moduo out (2a:settings-reconnect), and this computer's settings port (storage,
// the default mail app and the history depths, "2 years" included) with the
// history depth the web runtime can't set.

import type { MailEngine } from "@/lib/runtime.types.mail-engine";
import type { MailSettingsEngine, MailStorageStats } from "@/lib/runtime.types.mail-settings";

import type { ThreadState } from "./fake-engine";

const DAY = 86_400_000;
const GB = 1024 ** 3;

/** Unread Inbox conversations from Priority people, per account. */
export function priorityByAccount(threads: Map<string, ThreadState>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of threads.values()) {
    const r = t.row;
    if (!r.unread || !r.priority || t.role !== "inbox" || r.snoozedUntilMs !== null) continue;
    if (r.setAsideAtMs != null) continue;
    out[r.accountId] = (out[r.accountId] ?? 0) + 1;
  }
  return out;
}

export type FakeSettingsLab = {
  settings: MailSettingsEngine;
  setHistoryDepth(input: { accountId: string; depth: string }): Promise<void>;
};

const LAB = new WeakMap<object, FakeSettingsLab>();

/** The lab's settings port for this fixture engine (null outside the `v4` world). */
export function fakeSettingsFor(engine: object | null): FakeSettingsLab | null {
  return engine ? (LAB.get(engine) ?? null) : null;
}

/** The v4 world's storage, as #settings-mail sums it ("Last 2 years, 3.2 GB"). */
const STORAGE: Record<number, Omit<MailStorageStats, "accountId">> = {
  0: { diskCapBytes: 5 * GB, mailBytes: 2.1 * GB, attachmentBytes: 0.6 * GB, messageCount: 41_200 },
  1: { diskCapBytes: 2 * GB, mailBytes: 0.4 * GB, attachmentBytes: 0.1 * GB, messageCount: 6_800 },
};

export function v4SettingsParts(d: { engine: MailEngine; now: () => number }) {
  const { engine, now } = d;
  const depths = new Map<string, string>();
  let isDefault = true;
  const list = engine.listAccounts.bind(engine);
  engine.listAccounts = async () =>
    (await list()).map((a) => ({
      ...a,
      historyDepth: depths.get(a.id) ?? a.historyDepth ?? "twoYears",
      // 2a:settings-reconnect: "Google signed Moduo out on 24 Nov." (five days back).
      ...(a.syncState === "reconnect" ? { signedOutAtMs: now() - 5 * DAY } : {}),
    }));
  const settings: MailSettingsEngine = {
    async storageStats() {
      return (await list()).map((a, i) => ({ accountId: a.id, ...(STORAGE[i] ?? STORAGE[1]!) }));
    },
    async setDiskCap() {},
    async clearAttachments() {
      return 0;
    },
    async clearDownloaded() {
      return 0;
    },
    async makeDefaultMailApp() {
      isDefault = true;
      return true;
    },
    async isDefaultMailApp() {
      return isDefault;
    },
    historyDepths: ["threeMonths", "sixMonths", "twelveMonths", "twoYears", "everything"],
  };
  LAB.set(engine, {
    settings,
    async setHistoryDepth({ accountId, depth }) {
      depths.set(accountId, depth);
    },
  });
}
