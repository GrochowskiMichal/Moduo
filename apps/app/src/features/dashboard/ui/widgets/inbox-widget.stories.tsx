import type { Meta, StoryObj } from "@storybook/react";

import type { MailHomeSnapshot } from "@/features/email/home-source";
import { shapeEmailInbox } from "@/features/email/widget";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import { inboxSample, inboxStateSample } from "./inbox-sample";
import { InboxBody } from "./inbox-widget";

// HW-18 — Inbox at the two sizes it offers, with the studio's mail (busy,
// quiet, inbox zero) at 10:15. e2e/tests/visual/home-fit.spec.ts runs the fit
// check over every tile here (FIT_STORIES).

const NOW = new Date(2026, 11, 15, 10, 15).getTime();

const meta: Meta = {
  title: "Home fit/Inbox",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const view = (snap: MailHomeSnapshot) => shapeEmailInbox(snap, { now: new Date(NOW) });

const BUSY = view(inboxSample({ nowMs: NOW, unreadTotal: 37 }));
const QUIET = view(inboxSample({ nowMs: NOW, unread: 3, back: 1, wait: 1 }));
const ZERO = view(inboxSample({ nowMs: NOW, unread: 0 }));

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{() => <InboxBody view={BUSY} />}</FitMatrix>
    </FitPage>
  ),
});

/** 4×2: Mail busy, the other two as buttons on narrow tiles, the counts column from 860 px. */
export const ExtraLarge = sizeStory("4x2");
/** 4×4: Mail busy, taller; two columns once the list is 1700 px wide. */
export const Big = sizeStory("4x4");

const SIZES: WidgetSize[] = ["4x2", "4x4"];

const story = (v: ReturnType<typeof view>): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={SIZES} densities={["comfortable", "compact"]}>
        {() => <InboxBody view={v} />}
      </FitMatrix>
    </FitPage>
  ),
});

/** Mail quiet: three unread, one back today, one waiting. */
export const Quiet = story(QUIET);
/** Inbox zero: "Nothing new", then what comes back and what waits. */
export const Zero = story(ZERO);
/** Long names and subjects, two accounts (the ring). */
export const Long = story(
  view(inboxSample({ nowMs: NOW, longNames: true, twoAccounts: true, unreadTotal: 120 })),
);
/** No snippets. */
export const NoSnippet = story(view(inboxSample({ nowMs: NOW, noSnippets: true })));
/** One unread, nothing else. */
export const One = story(view(inboxSample({ nowMs: NOW, unread: 1, back: 0, wait: 0 })));

const reload = () => Promise.resolve();
const NINE_MINUTES_AGO = NOW - 9 * 60_000;

/** Mail on the web, no account, the first sync, sign in again, couldn't sync, offline; then the source's states. */
export const States: Story = {
  render: () => (
    <FitPage>
      {(["web", "connect", "first", "reconnect", "error", "offline"] as const).map((kind) => (
        <FitMatrix key={kind} sizes={SIZES} densities={["comfortable"]}>
          {() => <InboxBody view={view(inboxStateSample(kind, NOW))} />}
        </FitMatrix>
      ))}
      {(
        [
          { name: "error", loading: false, error: true, updatedAt: null, reload },
          { name: "stale", loading: false, error: true, updatedAt: NINE_MINUTES_AGO, reload },
          { name: "loading", loading: true, error: false, updatedAt: null, reload },
        ] as const
      ).map(({ name, ...source }) => (
        <FitMatrix key={name} sizes={SIZES} densities={["comfortable"]}>
          {() => (
            <SourceGate
              tile={{ name: "Inbox" }}
              source={source}
              isEmpty={false}
              empty={{ title: "Nothing new" }}
              errorTitle="Couldn't load your mail"
              now={new Date(NOW)}
            >
              {(stale) => <InboxBody view={QUIET} stale={stale} />}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
