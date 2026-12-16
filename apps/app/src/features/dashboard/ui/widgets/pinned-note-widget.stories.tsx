import type { Meta, StoryObj } from "@storybook/react";

import { PINNED_COPY, type PinnedNote } from "@/features/notes/pinned";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage } from "../../kit/fit-matrix";
import { SourceGate } from "../../kit/source-gate";
import {
  PinnedNoteGone,
  PinnedNoteUnset,
  PinnedNoteView,
  type ReadOnlyReason,
} from "./pinned-note-parts";
import { PINNED_CHECKLIST, PINNED_EDGES, PINNED_KICKOFF } from "./pinned-note-sample";

// HW-53 — W32 Pinned note at both sizes it offers (studio-group5.js `pinnedW`),
// with the studio's sample notes. The fit harness (e2e/tests/visual/home-fit.spec.ts)
// checks every tile of every story here.

const NOW = new Date(2026, 11, 14, 10, 40).getTime();
const NINE_MINUTES_AGO = NOW - 9 * 60_000;
const reload = () => Promise.resolve();
const FRESH = { loading: false, error: false, updatedAt: NOW };
const noop = () => {};

type Case = {
  note?: PinnedNote | null;
  state?: "unset" | "gone";
  readOnly?: ReadOnlyReason;
  source?: { loading: boolean; error: boolean; updatedAt: number | null };
};

/** The tile as the widget draws it: SourceGate over the note, or its states. */
function PinnedTile({ c }: { c: Case }) {
  if (c.state === "unset") return <PinnedNoteUnset />;
  return (
    <SourceGate
      tile={{ name: PINNED_COPY.name }}
      source={{ ...(c.source ?? FRESH), reload }}
      isEmpty={false}
      empty={{ title: PINNED_COPY.empty }}
      errorTitle={PINNED_COPY.error}
      now={new Date(NOW)}
    >
      {(stale) =>
        c.state === "gone" || !c.note ? (
          <PinnedNoteGone />
        ) : (
          <PinnedNoteView note={c.note} readOnly={c.readOnly ?? null} stale={stale} onTick={noop} />
        )
      }
    </SourceGate>
  );
}

const meta: Meta = {
  title: "Home fit/Pinned note",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{() => <PinnedTile c={{ note: PINNED_KICKOFF }} />}</FitMatrix>
    </FitPage>
  ),
});

/** 2×2: one column, whole blocks, the last paragraph cut, "Continues in the note". */
export const Large = sizeStory("2x2");
/** 4×4: columns no wider than 720 px, top to bottom. */
export const ExtraLarge = sizeStory("4x4");

const SIZES: readonly WidgetSize[] = ["2x2", "4x4"];
const STALE = { loading: false, error: true, updatedAt: NINE_MINUTES_AGO };
const EMPTY_NOTE: PinnedNote = { ...PINNED_KICKOFF, blocks: [] };

/** The studio's states (AC5), each at every size and window. */
const CASES: Record<string, Case> = {
  // A note that is a checklist: some ticked, struck through.
  checklist: { note: PINNED_CHECKLIST },
  // A "view" member: the rings dashed, "View only" in the title row.
  viewOnly: { note: PINNED_CHECKLIST, readOnly: "view" },
  // An archived note reads, never ticks.
  archived: { note: PINNED_KICKOFF, readOnly: "archived" },
  // Nesting, numbers, a task line, links, a quote, code, a table, a long word.
  edges: { note: PINNED_EDGES },
  // Offline, or a later read failed: the last read, with "Updated 10:31".
  offline: { note: PINNED_KICKOFF, source: STALE },
  empty: { note: EMPTY_NOTE },
  unset: { state: "unset" },
  gone: { state: "gone" },
  // The first load failed.
  firstFailure: { note: null, source: { loading: false, error: true, updatedAt: null } },
  loading: { note: null, source: { loading: true, error: false, updatedAt: null } },
};

/** Checklist, view only, archived, edge blocks, offline, empty, unset, gone, first failure, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      {Object.entries(CASES).map(([key, c]) => (
        <FitMatrix key={key} sizes={SIZES} densities={["comfortable"]}>
          {() => <PinnedTile c={c} />}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
