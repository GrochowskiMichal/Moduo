// Settings → Mail in Mail v4, prop-driven (specs/mail-v4.md §14, AC62; #settings-mail,
// 2a:settings-reconnect, 2a:settings-noacct): Accounts and aliases, Display,
// Notifications, Writing, Sorting, On this computer, Out of office. Each Edit or
// Manage opens its page inside the section (`MailPageV4`). `MailSectionV4` wires it.

import { ExternalLink, Plus } from "lucide-react";
import type { ReactNode } from "react";

import { LABEL_COLORS } from "@/components/tag-colors";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import type { MailBehavior } from "@/features/email/engine/behavior";
import {
  MAIL_NOTIFY_MODES,
  type MailNotifyMode,
  type MailNotifyModes,
  NOTIFY_MODE_LABEL,
  notifyModeFor,
} from "@/features/email/v4/notify-modes";
import type { EmailSettingsItem } from "@/lib/runtime.types.email";
import type { MailAccount } from "@/lib/runtime.types.mail-engine";

import { PrefGroup, PrefRow } from "../../sections/preferences-section";
import {
  accountLine,
  agentsLine,
  autoBccLine,
  DENSITY_ITEMS,
  HISTORY_ITEMS,
  historyLine,
  INBOX_ITEMS,
  LAYOUT_ITEMS,
  namesLine,
  needsReconnect,
  outOfOfficeLinks,
  plural,
  reconnectLine,
  signaturesLine,
} from "./model";

export type MailPageV4 =
  | { kind: "manage"; accountId: string }
  | {
      kind: "signatures" | "autoBcc" | "templates" | "rules" | "priority" | "grouped" | "blocked";
    };

export type MailDisplayPatch = Partial<Pick<MailBehavior, "layout" | "inbox" | "density">>;

/** This computer's part: absent on the web, where mail isn't on the computer. */
export type MailComputerV4 = {
  /** The depth every account keeps (null when they differ or it isn't known). */
  depth: string | null;
  /** The accounts keep different depths: no segment is on, and a choice sets all. */
  mixed?: boolean;
  /** The depths the engine keeps; the others' segments are off. */
  depths: readonly string[];
  bytes: number | null;
  onDepth: (depth: string) => void;
  isDefault: boolean;
  onDefault: () => void;
};

export type MailViewV4Props = {
  /** False until the accounts are read: nothing is said about them before. */
  loaded: boolean;
  accounts: readonly MailAccount[];
  items: readonly EmailSettingsItem[];
  behavior: Pick<MailBehavior, "layout" | "inbox" | "density" | "screener">;
  onDisplay: (patch: MailDisplayPatch) => void;
  onScreener: (on: boolean) => void;
  modes: MailNotifyModes;
  /** The engine counts Priority people's mail: an account nobody set reads Priority
   *  people, else People (call 132 b). */
  priorityCounted?: boolean;
  onMode: (accountId: string, mode: MailNotifyMode) => void;
  groupedNames: readonly string[];
  templates: number;
  snippets: number;
  /** Calendar's booking link (its full address), else null. */
  bookingLink: string | null;
  computer: MailComputerV4 | null;
  /** Null when the engine can't change it (the switch is then off and disabled). */
  onAgentsBodies: ((accountId: string, on: boolean) => void) | null;
  onOpen: (page: MailPageV4) => void;
  onReconnect: (accountId: string) => void;
  onConnect: () => void;
  onOpenUrl: (url: string) => void;
  /** Mail on the web: accounts are connected in the desktop app, so no Connect here. */
  web?: boolean;
  /** "Suggest follow-ups" (call 163), kept per person on this computer. */
  followUps?: { on: boolean; onChange: (on: boolean) => void };
};

const MODE_ITEMS = MAIL_NOTIFY_MODES.map((m) => ({ value: m, label: NOTIFY_MODE_LABEL[m] }));

function Edit({
  label,
  onClick,
  children = "Edit",
}: {
  label: string;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <Button size="sm" variant="outline" aria-label={label} onClick={onClick}>
      {children}
    </Button>
  );
}

function AccountDot({ index }: { index: number }) {
  const hue = LABEL_COLORS[index % LABEL_COLORS.length];
  return (
    <span
      data-label={hue}
      aria-hidden
      className="tag-dot mr-1.5 inline-block size-2 shrink-0 rounded-full"
    />
  );
}

function AccountsGroupV4(p: MailViewV4Props) {
  if (p.loaded && p.accounts.length === 0) {
    return (
      <PrefGroup label="Accounts">
        <div className="flex flex-col items-center gap-2 py-4">
          <span className="text-sm text-muted-foreground">
            {p.web ? "Mail accounts live in the desktop app." : "No accounts on this computer"}
          </span>
          {p.web ? null : (
            <Button size="sm" onClick={p.onConnect}>
              <Plus aria-hidden />
              Connect an account
            </Button>
          )}
        </div>
      </PrefGroup>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <PrefGroup label="Accounts and aliases">
        {p.accounts.map((a, i) => {
          const broken = needsReconnect(a);
          const name = a.displayName || a.address;
          return (
            <PrefRow
              key={a.id}
              title={
                <span className="flex items-center" data-settings-account={a.id}>
                  <AccountDot index={i} />
                  {name}
                </span>
              }
              description={
                broken ? (
                  <span className="text-warning">{reconnectLine(a)}</span>
                ) : (
                  accountLine(a, p.items)
                )
              }
            >
              {/* A signed-out account keeps Manage: Remove from this computer is there. */}
              <span className="flex items-center gap-2">
                {broken ? (
                  <Button size="sm" onClick={() => p.onReconnect(a.id)}>
                    Reconnect
                  </Button>
                ) : null}
                <Edit
                  label={`Manage ${name}`}
                  onClick={() => p.onOpen({ kind: "manage", accountId: a.id })}
                >
                  Manage
                </Edit>
              </span>
            </PrefRow>
          );
        })}
      </PrefGroup>
      {p.web ? null : (
        <Button size="sm" variant="outline" className="self-start" onClick={p.onConnect}>
          <Plus aria-hidden />
          Connect another account
        </Button>
      )}
    </div>
  );
}

function Segments(p: {
  label: string;
  value: string;
  items: { value: string; label: string; disabled?: boolean }[];
  onChange: (v: string) => void;
}) {
  return (
    <SegmentedControl
      size="sm"
      aria-label={p.label}
      value={p.value}
      items={p.items}
      onValueChange={p.onChange}
    />
  );
}

function DisplayGroup(p: MailViewV4Props) {
  const b = p.behavior;
  return (
    <PrefGroup label="Display">
      <PrefRow
        title="Layout"
        description="Full opens an email in place of the list; Split shows both"
      >
        <Segments
          label="Layout"
          value={b.layout}
          items={LAYOUT_ITEMS}
          onChange={(v) => p.onDisplay({ layout: v as MailBehavior["layout"] })}
        />
      </PrefRow>
      <PrefRow title="Inbox">
        <Segments
          label="Inbox"
          value={b.inbox}
          items={INBOX_ITEMS}
          onChange={(v) => p.onDisplay({ inbox: v as MailBehavior["inbox"] })}
        />
      </PrefRow>
      <PrefRow title="Density">
        <Segments
          label="Density"
          value={b.density}
          items={DENSITY_ITEMS}
          onChange={(v) => p.onDisplay({ density: v as MailBehavior["density"] })}
        />
      </PrefRow>
    </PrefGroup>
  );
}

function NotificationsGroup(p: MailViewV4Props) {
  if (p.accounts.length === 0) return null;
  return (
    <PrefGroup label="Notifications">
      {p.accounts.map((a) => {
        const name = a.displayName || a.address;
        return (
          <PrefRow key={a.id} title={name}>
            <Segments
              label={`Notifications for ${name}`}
              value={notifyModeFor(p.modes, a.id, p.priorityCounted)}
              items={MODE_ITEMS}
              onChange={(v) => p.onMode(a.id, v as MailNotifyMode)}
            />
          </PrefRow>
        );
      })}
    </PrefGroup>
  );
}

function WritingGroup(p: MailViewV4Props) {
  const addresses = p.items.filter((i) => i.kind === "alias").length;
  return (
    <PrefGroup label="Writing">
      <PrefRow title="Signatures" description={signaturesLine(addresses || p.accounts.length)}>
        <Edit label="Edit signatures" onClick={() => p.onOpen({ kind: "signatures" })} />
      </PrefRow>
      <PrefRow title="Auto Cc / Bcc" description={autoBccLine(p.items, p.accounts)}>
        <Edit label="Edit Auto Cc / Bcc" onClick={() => p.onOpen({ kind: "autoBcc" })} />
      </PrefRow>
      <PrefRow
        title="Templates and snippets"
        description={`${plural(p.templates, "template")}, ${plural(p.snippets, "snippet")}`}
      >
        <Edit label="Edit templates and snippets" onClick={() => p.onOpen({ kind: "templates" })} />
      </PrefRow>
      <PrefRow
        title="Booking link"
        description={
          p.bookingLink
            ? `${p.bookingLink.replace(/^https?:\/\//, "")}, from Calendar`
            : "None yet, from Calendar"
        }
      >
        {p.bookingLink ? (
          <Edit label="Open your booking link" onClick={() => p.onOpenUrl(p.bookingLink ?? "")}>
            Open
          </Edit>
        ) : null}
      </PrefRow>
    </PrefGroup>
  );
}

function SortingGroup(p: MailViewV4Props) {
  const of = (kind: string) => p.items.filter((i) => i.kind === kind);
  const people = of("priority_person").map((i) => String(i.value.name || i.value.address || ""));
  const blocked = of("blocked_sender").length;
  const rules = of("rule").length;
  return (
    <PrefGroup label="Sorting">
      <PrefRow title="Screener" description="New senders wait until you allow them">
        <Switch
          aria-label="Screener"
          checked={p.behavior.screener}
          onCheckedChange={p.onScreener}
        />
      </PrefRow>
      {p.followUps ? (
        <PrefRow
          title="Suggest follow-ups"
          description="Follow-ups lists emails you sent that got no reply in 3 days"
        >
          <Switch
            aria-label="Suggest follow-ups"
            checked={p.followUps.on}
            onCheckedChange={p.followUps.onChange}
          />
        </PrefRow>
      ) : null}
      <PrefRow title="Rules" description={rules ? plural(rules, "rule") : "None"}>
        <Edit label="Edit rules" onClick={() => p.onOpen({ kind: "rules" })} />
      </PrefRow>
      <PrefRow title="Priority people" description={namesLine(people)}>
        <Edit label="Edit Priority people" onClick={() => p.onOpen({ kind: "priority" })} />
      </PrefRow>
      <PrefRow title="Grouped senders" description={namesLine(p.groupedNames, 3)}>
        <Edit label="Edit grouped senders" onClick={() => p.onOpen({ kind: "grouped" })} />
      </PrefRow>
      <PrefRow title="Blocked senders" description={blocked ? String(blocked) : "None"}>
        <Edit label="Edit blocked senders" onClick={() => p.onOpen({ kind: "blocked" })} />
      </PrefRow>
    </PrefGroup>
  );
}

function ComputerGroup(p: MailViewV4Props) {
  const c = p.computer;
  if (!c || p.accounts.length === 0) return null;
  const items = HISTORY_ITEMS.map((h) => ({ ...h, disabled: !c.depths.includes(h.value) }));
  return (
    <PrefGroup label="On this computer">
      <PrefRow title="History kept" description={historyLine(c.depth, c.bytes, c.mixed)}>
        <Segments
          label="History kept"
          value={c.mixed ? "" : (c.depth ?? "")}
          items={items}
          onChange={c.onDepth}
        />
      </PrefRow>
      <PrefRow title="Default mail app" description="Open mailto: links in Moduo">
        <Switch
          aria-label="Default mail app"
          checked={c.isDefault}
          onCheckedChange={(on) => (on ? c.onDefault() : undefined)}
        />
      </PrefRow>
      {p.accounts.map((a) => {
        const on = a.agentsReadBodies === true;
        const set = p.onAgentsBodies;
        return (
          <PrefRow key={a.id} title="Agents can read email bodies" description={agentsLine(a, on)}>
            <Switch
              aria-label={`Agents can read email bodies in ${a.displayName || a.address}`}
              checked={on}
              disabled={!set}
              onCheckedChange={(v) => set?.(a.id, v)}
            />
          </PrefRow>
        );
      })}
    </PrefGroup>
  );
}

function OutOfOfficeGroup(p: MailViewV4Props) {
  const links = outOfOfficeLinks(p.accounts);
  return (
    <PrefGroup label="Out of office">
      <PrefRow title="Set it with your provider" description="Moduo doesn't send automatic replies">
        {links.length > 0 ? (
          <span className="flex flex-wrap items-center justify-end gap-2">
            {links.map((link) => (
              <Button
                key={link.url}
                size="sm"
                variant="outline"
                onClick={() => p.onOpenUrl(link.url)}
              >
                {link.label}
                <ExternalLink aria-hidden />
              </Button>
            ))}
          </span>
        ) : null}
      </PrefRow>
    </PrefGroup>
  );
}

export function MailViewV4(p: MailViewV4Props) {
  const none = p.loaded && p.accounts.length === 0;
  return (
    <div className="flex flex-col gap-8" data-mail-settings="v4">
      <AccountsGroupV4 {...p} />
      {none ? null : (
        <>
          <DisplayGroup {...p} />
          <NotificationsGroup {...p} />
          <WritingGroup {...p} />
          <SortingGroup {...p} />
          <ComputerGroup {...p} />
          <OutOfOfficeGroup {...p} />
        </>
      )}
    </div>
  );
}
