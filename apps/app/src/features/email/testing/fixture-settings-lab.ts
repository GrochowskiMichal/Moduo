// The lab's Settings items on the fixture engine (MV4-12a): what Settings → Mail and the
// Mail page both read in fixture mode, editable in memory so a template made in
// Settings shows in the composer's picker without touching any real Settings row. The
// `settings` scenario beside `v4` adds what #settings-mail sums: 4 rules, 5 Priority
// people and 2 blocked senders.

import type { EmailSettingsItem } from "@/lib/runtime.types.email";

import { fixtureSettingsItems } from "./fixture-settings";

const at = "2026-11-03T09:00:00.000Z";

const row = (
  id: string,
  kind: EmailSettingsItem["kind"],
  position: number,
  value: Record<string, unknown>,
) => ({ id, kind, position, value, updatedAt: at, deletedAt: null }) as EmailSettingsItem;

const rule = (id: string, i: number, field: string, value: string, action: string, arg?: string) =>
  row(id, "rule", i, {
    conditions: [{ field, value }],
    actions: [arg ? { action, arg } : { action }],
  });

function settingsExtras(): EmailSettingsItem[] {
  const people = [
    ["Ana Ruiz", "ana@fjordline.example"],
    ["Dana Whitfield", "dana@kestrel.example"],
    ["Tomasz Nowak", "tomasz@northwind.studio"],
    ["Lena Park", "lena@northwind.studio"],
    ["Sam Oduya", "sam@harbourbank.example"],
  ];
  return [
    rule("rule-v4-1", 0, "from", "billing@stripe.example", "skip_inbox"),
    rule("rule-v4-2", 1, "domain", "github.example", "put_in_tab", "notifications"),
    rule("rule-v4-3", 2, "subject_contains", "invoice", "add_label", "Finance"),
    rule("rule-v4-4", 3, "from", "noreply@linear.example", "mark_read"),
    ...people.map(([name, address], i) =>
      row(`priority-v4-${i}`, "priority_person", i, { name, address }),
    ),
    row("blocked-v4-1", "blocked_sender", 0, { address: "deals@promo.example" }),
    row("blocked-v4-2", "blocked_sender", 1, { address: "win@lottery.example" }),
  ];
}

let rows: EmailSettingsItem[] | null = null;
const listeners = new Set<() => void>();

export function labSettingsItems(scenario: readonly string[]): EmailSettingsItem[] {
  rows ??= [
    ...fixtureSettingsItems(scenario),
    ...(scenario.includes("v4") && scenario.includes("settings") ? settingsExtras() : []),
  ];
  return rows;
}

export function subscribeLabSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function emit(next: EmailSettingsItem[]) {
  rows = next;
  for (const l of listeners) l();
}

export function upsertLabSetting(
  input: Pick<EmailSettingsItem, "id" | "kind" | "value" | "position">,
) {
  const now = new Date().toISOString();
  const have = rows ?? [];
  const next = { ...input, updatedAt: now, deletedAt: null };
  emit(
    have.some((r) => r.id === input.id)
      ? have.map((r) => (r.id === input.id ? next : r))
      : [...have, next],
  );
}

export function removeLabSetting(id: string) {
  emit((rows ?? []).filter((r) => r.id !== id));
}

/** Forgets the lab's edits (tests). */
export function resetLabSettingsForTest(): void {
  rows = null;
}
