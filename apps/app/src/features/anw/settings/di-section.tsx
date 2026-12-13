// The mandate and request controls an agent's sheet uses (ANW-2, ANW-15;
// CREW-4 moved the section itself to crew-section.tsx). A mandate is a level
// per module; the presets (DI_MANDATE_PRESETS, AC13) are whole mandates, and
// one that matches none is Custom, shown as the per-module levels.

import { DI_MANDATE_PRESETS, type DiRequestPolicy } from "@contracts/vocabularies";
import { useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../../components/ui/alert-dialog";
import { SegmentedControl } from "../../../components/ui/segmented-control";
import type { DiMandate } from "../../../lib/runtime.types.anw";

/** The mandate the server gives an agent created without one: Pencil for Tasks and Calendar, Watch for the rest. */
export const DEFAULT_MANDATE: DiMandate = {
  tasks: "pencil",
  calendar: "pencil",
  notes: "watch",
  contacts: "watch",
  chat: "watch",
};

/** The modules in the order they're listed. */
export const MODULES: { key: keyof DiMandate; label: string }[] = [
  { key: "tasks", label: "Tasks" },
  { key: "calendar", label: "Calendar" },
  { key: "notes", label: "Notes" },
  { key: "contacts", label: "Contacts" },
  { key: "chat", label: "Chat" },
];

const LEVELS = [
  { value: "watch", label: "Watch" },
  { value: "pencil", label: "Pencil" },
  { value: "act", label: "Act" },
] as const;

const LEVEL_LABEL: Record<DiMandate[keyof DiMandate], string> = {
  watch: "Watch",
  pencil: "Pencil",
  act: "Act",
};

export type MandatePreset = keyof typeof DI_MANDATE_PRESETS | "custom";

/** The presets in the order shown (AC13). */
export const PRESETS: { value: MandatePreset; label: string }[] = [
  { value: "builder", label: "Builder" },
  { value: "assistant", label: "Assistant" },
  { value: "observer", label: "Observer" },
  { value: "custom", label: "Custom" },
];

export const PRESET_LABEL = Object.fromEntries(PRESETS.map((p) => [p.value, p.label])) as Record<
  MandatePreset,
  string
>;

/** The preset a mandate is, or Custom when it matches none. */
export function presetOf(mandate: DiMandate): MandatePreset {
  for (const [name, preset] of Object.entries(DI_MANDATE_PRESETS)) {
    if (MODULES.every((m) => preset[m.key] === mandate[m.key])) {
      return name as MandatePreset;
    }
  }
  return "custom";
}

/** The modules whose level differs, with the new level. */
export function mandateChanges(from: DiMandate, to: DiMandate): Partial<DiMandate> {
  const changed: Partial<DiMandate> = {};
  for (const m of MODULES) if (from[m.key] !== to[m.key]) changed[m.key] = to[m.key];
  return changed;
}

/** "Tasks: Pencil · Calendar: Pencil · …" for a read-only line. */
export function mandateSummary(mandate: DiMandate): string {
  return MODULES.map((m) => `${m.label}: ${LEVEL_LABEL[mandate[m.key]]}`).join(" · ");
}

/** One segmented Watch / Pencil / Act control per module. */
export function MandateFields({
  mandate,
  disabled,
  onChange,
}: {
  mandate: DiMandate;
  disabled: boolean;
  onChange: (module: keyof DiMandate, level: DiMandate[keyof DiMandate]) => void;
}) {
  return (
    <div className="flex flex-col">
      {MODULES.map((m) => (
        <div
          key={m.key}
          className="flex items-center justify-between gap-4 border-t border-border py-1.5"
        >
          <span className="text-sm text-foreground">{m.label}</span>
          <SegmentedControl
            size="sm"
            aria-label={`${m.label} mandate`}
            value={mandate[m.key]}
            disabled={disabled}
            items={LEVELS.map((l) => ({ value: l.value, label: l.label }))}
            onValueChange={(value) => {
              const level = LEVELS.find((l) => l.value === value)?.value;
              if (level && level !== mandate[m.key]) onChange(m.key, level);
            }}
          />
        </div>
      ))}
      <p className="pt-2 text-xs text-muted-foreground">
        Watch reads. Pencil proposes changes for you to approve. Act changes things itself.
      </p>
    </div>
  );
}

/** Requests from others (ANW-15, AC22), in the order shown. */
const REQUESTS: { value: DiRequestPolicy; label: string }[] = [
  { value: "answer", label: "Answer only" },
  { value: "propose", label: "May propose" },
  { value: "act", label: "May act" },
  { value: "off", label: "Off" },
];

/** What each choice lets others do, under the control. */
function requestsHint(value: DiRequestPolicy, name: string): string {
  switch (value) {
    case "answer":
      return "Others can ask it things; it reads and replies, nothing more.";
    case "propose":
      return "Others can also have it propose changes, for you to approve.";
    case "act":
      return `Other people and their agents can make ${name} change your things.`;
    case "off":
      return "It tells others it only takes requests from you.";
  }
}

/** Requests from others: one segmented control; May act is opt-in behind a warning. */
export function RequestsField({
  value,
  name,
  disabled,
  onChange,
}: {
  value: DiRequestPolicy;
  /** The agent's name, for the hint and the warning. */
  name: string;
  disabled: boolean;
  onChange: (value: DiRequestPolicy) => void;
}) {
  const [confirmingAct, setConfirmingAct] = useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <SegmentedControl
        size="sm"
        aria-label="Requests from others"
        value={value}
        disabled={disabled}
        items={REQUESTS.map((r) => ({ value: r.value, label: r.label }))}
        onValueChange={(raw) => {
          const next = REQUESTS.find((r) => r.value === raw)?.value;
          if (!next || next === value) return;
          if (next === "act") setConfirmingAct(true);
          else onChange(next);
        }}
      />
      <p className="text-xs text-muted-foreground">
        {requestsHint(value, name)} Your own messages are always instructions.
      </p>

      <AlertDialog open={confirmingAct} onOpenChange={setConfirmingAct}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Let others' requests change things?</AlertDialogTitle>
            <AlertDialogDescription>
              Other people and their agents can make {name} change your things, within what it may
              do. The history says who asked.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => onChange("act")}>Allow May act</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
