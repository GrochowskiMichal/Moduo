// The Mail v4 composer's pickers (specs/mail-v4.md §4): Template ⌘; (#templates:
// "Type to filter templates", each with its blanks or files) and the From picker
// (2a:composer-from: each address with "sent to this", "alias" or its account's
// name, then "The signature follows the address.").

import { ChevronDown, FileText } from "lucide-react";
import type { ReactNode } from "react";

import type { LabelColor } from "@/components/tag-colors";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import type { MailAlias } from "../compose/aliases";
import type { FromAccount } from "../compose/from-line";
import { templateMeta, type V4Template } from "./templates";

export function V4TemplatePicker(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templates: readonly V4Template[];
  onPick: (t: V4Template) => void;
  keyHint: ReactNode;
  /** Where the keys go when it closes (the body, so ⌘↵ still sends). */
  onClosed?: () => void;
  /** The label's classes (it folds to the icon where the row is narrow). */
  labelClass?: string;
}) {
  return (
    <Popover open={props.open} onOpenChange={props.onOpenChange}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" aria-expanded={props.open} className="gap-1.5 px-2">
          <FileText aria-hidden />
          <span className={props.labelClass}>Template</span>
          {props.keyHint}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        className="w-80 p-1"
        aria-label="Templates"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          props.onClosed?.();
        }}
      >
        <Command loop>
          <CommandInput placeholder="Type to filter templates" aria-label="Filter templates" />
          <CommandList className="max-h-72 p-0.5">
            <CommandEmpty>No templates yet. Make one in Settings → Mail → Templates.</CommandEmpty>
            {props.templates.map((t) => (
              // Filter on the name only (an id in `value` would match its letters).
              <CommandItem key={t.id} value={t.name} onSelect={() => props.onPick(t)}>
                <FileText aria-hidden />
                <span className="min-w-0 flex-1 truncate">{t.name}</span>
                <span className="shrink-0 text-xs text-subtle-foreground">{templateMeta(t)}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function AccountMark({ hue }: { hue: LabelColor | undefined }) {
  return (
    <span data-label={hue ?? "gray"} className="tag-dot size-2 shrink-0 rounded-xs" aria-hidden />
  );
}

/** "sent to this", "alias", or the account's name for another account's address. */
export function fromNote(
  alias: MailAlias,
  ctx: { addressedTo: readonly string[]; accountId: string; accounts: readonly FromAccount[] },
): string {
  if (ctx.addressedTo.some((a) => a.toLowerCase() === alias.address.toLowerCase()))
    return "sent to this";
  if (alias.accountId === ctx.accountId) return alias.isDefault ? "" : "alias";
  return ctx.accounts.find((a) => a.id === alias.accountId)?.label ?? "";
}

export function V4FromPicker(props: {
  aliases: readonly MailAlias[];
  accounts: readonly FromAccount[];
  fromAddr: string;
  /** The compose's own account and the addresses the email was sent to. */
  accountId: string;
  addressedTo: readonly string[];
  onPick: (alias: MailAlias) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  if (props.aliases.length < 2)
    return <span className="min-w-0 truncate text-foreground">{props.fromAddr}</span>;
  const hueOf = (a: MailAlias) => props.accounts.find((x) => x.id === a.accountId)?.hue;
  // The account the original came to is the reference for "alias" (not the one picked now).
  const ctx = {
    addressedTo: props.addressedTo,
    accountId: props.accountId,
    accounts: props.accounts,
  };
  return (
    <DropdownMenu modal={false} open={props.open} onOpenChange={props.onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`From ${props.fromAddr}, change address`}
          className={cn("-my-1 min-w-0 gap-1 px-1.5 text-foreground")}
        >
          <span className="truncate">{props.fromAddr}</span>
          <ChevronDown aria-hidden className="size-icon-sm text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-84">
        <DropdownMenuRadioGroup
          value={props.fromAddr}
          onValueChange={(addr) => {
            const next = props.aliases.find((a) => a.address === addr);
            if (next) props.onPick(next);
          }}
        >
          {props.aliases.map((a) => (
            <DropdownMenuRadioItem key={a.id} value={a.address}>
              <AccountMark hue={hueOf(a)} />
              <span className="min-w-0 flex-1 truncate">{a.address}</span>
              <span className="shrink-0 text-2xs text-subtle-foreground">{fromNote(a, ctx)}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <p className="px-2 py-1 text-xs text-muted-foreground">
          The signature follows the address.
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
