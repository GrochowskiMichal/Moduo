// Mounted once in the app chrome (decision 11). On desktop it binds the mail
// engine to the app's store and runs the controller for the whole session;
// on the web there is no engine and it renders nothing and does nothing.
// `/email` only renders from the store.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { showAppBadgeSource } from "@/lib/notices/app-badge";
import { getRuntime } from "@/lib/runtime";
import type { MailComposeEngine } from "@/lib/runtime.types.mail-compose";
import type { MailEngine } from "@/lib/runtime.types.mail-engine";

import { useAuth } from "../../../providers/auth-provider";
import { startEmailSettingsMirror } from "../settings/mirror";
import { type MailStore, mailStore } from "../store/mail-store";
import { onMailV4, readMailV4 } from "../v4/flag";
import {
  mailEngineMode,
  mailFixtureMessages,
  mailFixtureScenario,
  readMailBehavior,
} from "./behavior";
import { createMailController, type MailController, type MailControllerDeps } from "./controller";

type FixturePorts = {
  engine: MailEngine;
  compose: MailComposeEngine & { uploadDrafts(): void };
};

/** How often the fixture "uploads" local drafts, standing in for the engine's 2 s debounce. */
const FIXTURE_UPLOAD_MS = 2000;

/** "fixture" mode: the in-memory reference mailbox and a compose port beside it,
 *  loaded on demand so the generator stays out of the main bundle (lab journeys,
 *  MR-16). The compose fake's draft uploads come back as the fixture engine's
 *  `draft_changed`, as the real engine emits them (specs/mail-v3.md MV-3). */
function useFixturePorts(wanted: boolean): FixturePorts | null {
  const [ports, setPorts] = useState<FixturePorts | null>(null);
  useEffect(() => {
    if (!wanted || ports) return;
    let gone = false;
    void Promise.all([
      import("../testing/fake-engine"),
      import("../testing/fixture"),
      import("../testing/fake-compose"),
      import("../testing/fixture-settings"),
    ]).then(([fake, fx, fc, settings]) => {
      if (gone) return;
      const scenario = mailFixtureScenario();
      const engine = fake.createFakeMailEngine({
        // `v4` brings its own small mailbox (MV4-2a): skip generating the big one.
        fixture: scenario.includes("v4")
          ? undefined
          : fx.generateFixture({ messages: mailFixtureMessages() }),
        now: () => Date.now(),
        scenario: scenario.filter(fake.isMailFixtureScenario),
        classify: settings.fixtureClassify(scenario),
      });
      const compose = fc.createFakeCompose({
        now: () => Date.now(),
        scenario: scenario.filter(fc.isFakeComposeScenario),
        onDraftChanged: (draftId, serverUid) =>
          engine.emitEvent({ kind: "draft_changed", draftId, serverUid }),
      });
      setPorts({ engine, compose });
    });
    return () => {
      gone = true;
    };
  }, [wanted, ports]);
  useEffect(() => {
    if (!wanted || !ports) return;
    const timer = setInterval(() => ports.compose.uploadDrafts(), FIXTURE_UPLOAD_MS);
    return () => clearInterval(timer);
  }, [wanted, ports]);
  return wanted ? ports : null;
}

export type MailEngineProviderProps = {
  /** Tests and stories pass the fixture engine; the app reads the runtime's. */
  engine?: MailEngine | null;
  store?: MailStore;
  deps?: Partial<Omit<MailControllerDeps, "engine" | "store">>;
};

export function MailEngineProvider({ engine, store = mailStore, deps }: MailEngineProviderProps) {
  const mode = engine === undefined ? mailEngineMode() : null;
  const fixture = useFixturePorts(mode === "fixture");
  const resolved =
    engine !== undefined
      ? engine
      : mode === "on"
        ? (getRuntime()?.email?.engine ?? null)
        : mode === "fixture"
          ? (fixture?.engine ?? null)
          : null;
  const depsRef = useRef(deps);
  const live = useRef<MailController | null>(null);
  useEffect(() => {
    depsRef.current = deps;
  });
  useEffect(() => {
    if (!resolved) return;
    const deps = depsRef.current;
    const controller = createMailController({
      engine: resolved,
      store,
      behavior: deps?.behavior ?? readMailBehavior(),
      setDockBadge: (n) => showAppBadgeSource("mail", n),
      notify: (title, body, id) =>
        void import("./notify-desktop").then((m) =>
          // Mail v4 only: the click opens the conversation (flag off sends as before).
          m.notifyDesktop(title, body, readMailV4() ? id : undefined),
        ),
      v4: readMailV4,
      ...deps,
    });
    live.current = controller;
    void controller.start().catch((error) => {
      console.warn("[mail] engine start failed:", error);
    });
    return () => controller.stop();
  }, [resolved, store]);
  const { userId } = useAuth();
  // The flag as `?mailv4=` flips it mid-session: the modes follow it on and off (S20).
  const v4 = useSyncExternalStore(onMailV4, readMailV4, () => false);
  // Mail v4: each account's notification mode decides what notifies and the badge (MV4-12).
  useEffect(() => {
    if (!resolved || !userId || !v4) return;
    let stop = () => {};
    let gone = false;
    void import("../v4/notify-modes").then((m) => {
      if (!gone)
        stop = m.followNotifyModes({ userId, engine: resolved, store, controller: live.current });
    });
    return () => {
      gone = true;
      stop();
    };
  }, [resolved, store, userId, v4]);
  // The fixture's compose port, for the page to read beside the fixture engine.
  const fixtureCompose = fixture?.compose ?? null;
  useEffect(() => {
    if (!fixtureCompose) return;
    store.setState({ compose: fixtureCompose });
    return () => store.setState({ compose: null });
  }, [fixtureCompose, store]);
  // The engine classifies new mail by your rules, tabs, Priority people and
  // blocks: the settings mirror pushes them to it (only the real engine).
  const real = engine === undefined && mode === "on" && resolved !== null;
  useEffect(() => {
    if (!real || !userId) return;
    const started = startEmailSettingsMirror(userId);
    return () => started?.stop();
  }, [real, userId]);
  return null;
}
