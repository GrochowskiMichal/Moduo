// The pages behind Settings → Mail's Manage and Edit (Mail v4, §14): each opens inside
// the section with Back to Mail. They reuse today's editors where their words already
// follow v4's (aliases and signatures, snippets, Priority people, blocked senders,
// rules in v4's words) and add what v4 names: Auto Bcc per address, templates,
// grouped senders, and an account's page (storage, Clear, Remove from this computer,
// which today's account card held). Every removal asks in the page.

import { MAIL_BLOCK_DESTINATIONS, type MailBlockDestination } from "@contracts/mail";
import { ChevronLeft, RefreshCw } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { MailBehavior } from "@/features/email/engine/behavior";
import type { EmailSettingsItem } from "@/lib/runtime.types.email";
import type { MailAccount } from "@/lib/runtime.types.mail-engine";
import type { MailStorageStats } from "@/lib/runtime.types.mail-settings";

import { PrefGroup, PrefRow } from "../../sections/preferences-section";
import { ChoiceSelect } from "../controls";
import { AddressList, AliasesGroup, type ItemActions, RulesGroup } from "../items-groups";
import { capChoiceGb, DISK_CAP_CHOICES_GB, formatGb } from "../model";
import type { RuleApplyPort } from "../rule-apply";
import type { MailPageV4 } from "./mail-view-v4";
import { aliasesOf, needsReconnect, reconnectLine } from "./model";
import { TemplatesEditor } from "./templates-editor";

const TITLE: Record<Exclude<MailPageV4["kind"], "manage">, string> = {
  signatures: "Signatures",
  autoBcc: "Auto Cc / Bcc",
  templates: "Templates and snippets",
  rules: "Rules",
  priority: "Priority people",
  grouped: "Grouped senders",
  blocked: "Blocked senders",
};

const BLOCK_LABEL: Record<MailBlockDestination, string> = {
  trash: "Deleted",
  spam: "Spam",
  archive: "Archive",
  folder: "A folder…",
};

export type GroupedEntry = { key: string; label: string };

export type AccountPageActions = {
  syncNow?: (accountId: string) => void;
  reconnect: (accountId: string) => void;
  remove: (accountId: string) => void;
  setCap?: (accountId: string, gb: number) => void;
  clearAttachments?: (accountId: string) => void;
  clearDownloaded?: (accountId: string) => void;
};

export type MailPagesV4Props = {
  page: MailPageV4;
  onBack: () => void;
  accounts: readonly MailAccount[];
  items: readonly EmailSettingsItem[];
  actions: ItemActions;
  ruleApply: RuleApplyPort | null;
  grouped: readonly GroupedEntry[];
  onUngroup: (key: string) => void;
  behavior: Pick<MailBehavior, "blockDestination" | "blockFolder">;
  onBehavior: (patch: Partial<MailBehavior>) => void;
  stats: readonly MailStorageStats[];
  account: AccountPageActions;
};

/** A destructive button that asks once, in the page. */
function Ask({
  label,
  confirm,
  onConfirm,
}: {
  label: string;
  confirm: string;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
        {label}
      </Button>
    );
  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
        Cancel
      </Button>
      <Button
        size="sm"
        variant="destructive"
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {confirm}
      </Button>
    </div>
  );
}

function AccountPage({
  account: a,
  stats,
  actions,
}: {
  account: MailAccount;
  stats: MailStorageStats | undefined;
  actions: AccountPageActions;
}) {
  const broken = needsReconnect(a);
  const caps = DISK_CAP_CHOICES_GB.map((g) => ({ value: String(g), label: `${g} GB` }));
  return (
    <div className="flex flex-col gap-8">
      <PrefGroup label={a.address}>
        <PrefRow
          title={
            broken ? "Needs reconnecting" : a.syncState === "offline" ? "Offline" : "Up to date"
          }
          description={broken ? reconnectLine(a) : undefined}
        >
          {broken ? (
            <Button size="sm" onClick={() => actions.reconnect(a.id)}>
              Reconnect
            </Button>
          ) : actions.syncNow ? (
            <Button size="sm" variant="outline" onClick={() => actions.syncNow?.(a.id)}>
              <RefreshCw aria-hidden />
              Sync now
            </Button>
          ) : null}
        </PrefRow>
      </PrefGroup>
      {stats ? (
        <PrefGroup label="On this computer">
          <PrefRow
            title="Storage"
            description={`Mail ${formatGb(stats.mailBytes)}, attachments ${formatGb(stats.attachmentBytes)}`}
          >
            {actions.setCap ? (
              <ChoiceSelect
                label={`Room for ${a.address}`}
                className="w-24"
                value={String(capChoiceGb(stats.diskCapBytes))}
                choices={caps}
                onChange={(v) => actions.setCap?.(a.id, Number(v))}
              />
            ) : null}
          </PrefRow>
          {actions.clearAttachments ? (
            <PrefRow
              title="Downloaded attachments"
              description="They download again when you open them"
            >
              <Ask
                label="Clear"
                confirm="Clear attachments"
                onConfirm={() => actions.clearAttachments?.(a.id)}
              />
            </PrefRow>
          ) : null}
          {actions.clearDownloaded ? (
            <PrefRow title="Downloaded mail" description="Senders and subjects stay searchable">
              <Ask
                label="Clear"
                confirm="Clear downloaded mail"
                onConfirm={() => actions.clearDownloaded?.(a.id)}
              />
            </PrefRow>
          ) : null}
        </PrefGroup>
      ) : null}
      <PrefGroup label="Remove">
        <PrefRow
          title="Remove from this computer"
          description="Its mail on this computer is deleted; it stays with your provider"
        >
          <Ask
            label="Remove…"
            confirm={`Remove ${a.displayName || a.address}`}
            onConfirm={() => actions.remove(a.id)}
          />
        </PrefRow>
      </PrefGroup>
    </div>
  );
}

/** Auto Bcc per address: today's composer adds these to a new email or a forward. */
function AutoBccPage({
  accounts,
  items,
  actions,
}: {
  accounts: readonly MailAccount[];
  items: readonly EmailSettingsItem[];
  actions: ItemActions;
}) {
  const rows = accounts.flatMap((a) => {
    const aliases = aliasesOf(items, a.id);
    return aliases.length
      ? aliases.map((i) => ({ a, item: i as EmailSettingsItem | null }))
      : [{ a, item: null }];
  });
  return (
    <PrefGroup label="Auto Bcc" description="Added to each new email or forward from the address.">
      {rows.map(({ a, item }) => {
        const address = item ? String(item.value.address ?? "") : a.address;
        const current =
          item && Array.isArray(item.value.autoBcc) ? item.value.autoBcc.join(", ") : "";
        const save = (raw: string) => {
          const autoBcc = raw
            .split(",")
            .map((x) => x.trim().toLowerCase())
            .filter((x) => x.includes("@"));
          if (item) return actions.update(item, { ...item.value, autoBcc });
          if (autoBcc.length === 0) return;
          // No alias row yet: the account's own address becomes one (its default From).
          actions.add("alias", {
            accountId: a.id,
            address: a.address,
            name: a.displayName,
            isDefault: true,
            signatureHtml: "",
            autoBcc,
          });
        };
        return (
          <PrefRow key={item?.id ?? a.id} title={address}>
            <Input
              aria-label={`Auto Bcc for ${address}`}
              placeholder="name@example.com"
              className="w-64"
              defaultValue={current}
              onBlur={(e) => {
                if (e.target.value !== current) save(e.target.value);
              }}
            />
          </PrefRow>
        );
      })}
    </PrefGroup>
  );
}

function GroupedPage({
  grouped,
  onUngroup,
}: {
  grouped: readonly GroupedEntry[];
  onUngroup: (key: string) => void;
}) {
  return (
    <PrefGroup label="Grouped senders" description="Each folds into one row in the inbox.">
      {grouped.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">
          Nothing grouped yet. Group a sender from an email's ⋯ menu.
        </p>
      ) : (
        grouped.map((g) => (
          <PrefRow key={g.key} title={g.label}>
            <Button
              size="sm"
              variant="outline"
              aria-label={`Ungroup ${g.label}`}
              onClick={() => onUngroup(g.key)}
            >
              Ungroup
            </Button>
          </PrefRow>
        ))
      )}
    </PrefGroup>
  );
}

function BlockedPage(p: MailPagesV4Props) {
  const choices = MAIL_BLOCK_DESTINATIONS.map((d) => ({ value: d, label: BLOCK_LABEL[d] }));
  return (
    <div className="flex flex-col gap-8">
      <AddressList
        kind="blocked_sender"
        label="Blocked senders"
        description="Their new mail goes where Block sends it."
        items={p.items as EmailSettingsItem[]}
        actions={p.actions}
      />
      <PrefGroup label="Blocked mail">
        <PrefRow title="Goes to">
          <div className="flex items-center gap-2">
            <ChoiceSelect
              label="Blocked mail goes to"
              className="w-32"
              value={p.behavior.blockDestination}
              choices={choices}
              onChange={(v) => p.onBehavior({ blockDestination: v as MailBlockDestination })}
            />
            {p.behavior.blockDestination === "folder" ? (
              <Input
                aria-label="Blocked mail folder"
                className="w-32"
                defaultValue={p.behavior.blockFolder ?? ""}
                onBlur={(e) => p.onBehavior({ blockFolder: e.target.value.trim() || null })}
              />
            ) : null}
          </div>
        </PrefRow>
      </PrefGroup>
    </div>
  );
}

function pageBody(p: MailPagesV4Props): ReactNode {
  const items = p.items as EmailSettingsItem[];
  switch (p.page.kind) {
    case "signatures":
      return <AliasesGroup items={items} actions={p.actions} accounts={[...p.accounts]} />;
    case "autoBcc":
      return <AutoBccPage accounts={p.accounts} items={items} actions={p.actions} />;
    case "templates":
      return <TemplatesEditor items={items} actions={p.actions} />;
    case "rules":
      return <RulesGroup items={items} actions={p.actions} ruleApply={p.ruleApply} v4 />;
    case "priority":
      return (
        <AddressList
          kind="priority_person"
          label="Priority people"
          description="Their mail is marked Priority and notifies an account set to Priority people."
          items={items}
          actions={p.actions}
        />
      );
    case "grouped":
      return <GroupedPage grouped={p.grouped} onUngroup={p.onUngroup} />;
    case "blocked":
      return <BlockedPage {...p} />;
    default:
      return null;
  }
}

export function MailPagesV4(p: MailPagesV4Props) {
  const page = p.page;
  const account = page.kind === "manage" ? p.accounts.find((a) => a.id === page.accountId) : null;
  const title =
    page.kind === "manage"
      ? account?.displayName || account?.address || "Account"
      : TITLE[page.kind];
  const top = useRef<HTMLDivElement>(null);
  // A page opens at its top, wherever Settings was scrolled.
  useEffect(() => {
    // A block body: Chrome's scrollIntoView answers a promise, which isn't a cleanup.
    void top.current?.scrollIntoView?.({ block: "start" });
  }, []);
  return (
    <div ref={top} className="flex scroll-mt-6 flex-col gap-6" data-mail-settings-page={page.kind}>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" aria-label="Back to Mail" onClick={p.onBack}>
          <ChevronLeft aria-hidden />
          Mail
        </Button>
        <h3 className="font-display text-lg text-foreground">{title}</h3>
      </div>
      {page.kind === "manage" ? (
        account ? (
          <AccountPage
            account={account}
            stats={p.stats.find((s) => s.accountId === account.id)}
            actions={p.account}
          />
        ) : null
      ) : (
        pageBody(p)
      )}
    </div>
  );
}
