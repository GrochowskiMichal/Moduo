// Mail's one-time welcome (call 152 a; AO-10's first-visit screen, as Tasks has one):
// one screen with the three keys that make Mail fast, shown once per person on their
// first visit to Mail v4 with an account connected, then never again. Mounted only on the
// engine page (desktop, or the lab's fixture engine), never on the web page. Kept per
// signed-in person on this computer (person-key.ts), as Mail v4's other device stores
// are. The dialog is its own chunk (welcome-dialog.tsx), fetched only when it shows.
//
// The lab (`moduo:mail:engine` = fixture) skips it unless its scenario names `welcome`,
// so the lab's other states open on the page they draw.

import { lazy, Suspense, useState } from "react";

import { useAuth } from "@/providers/auth-provider";

import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
import { useMailStore } from "../store/use-mail-store";
import { readPerson, writePerson } from "./person-key";

const KEY = "moduo:mail:welcome-seen";

const MailWelcomeDialog = lazy(() =>
  import("./welcome-dialog").then((m) => ({ default: m.MailWelcomeDialog })),
);

/** This person has closed Mail's welcome on this computer. */
export function mailWelcomeSeen(userId: string | null): boolean {
  return readPerson(KEY, userId) !== null;
}

export function markMailWelcomeSeen(userId: string | null): void {
  writePerson(KEY, userId, new Date().toISOString());
}

/** The lab shows the welcome only when its scenario asks for it. */
function labSkips(): boolean {
  return mailEngineMode() === "fixture" && !mailFixtureScenario().includes("welcome");
}

export function MailWelcome() {
  const { userId } = useAuth();
  const hasAccount = useMailStore((s) => s.accounts.length > 0);
  // Closed for this person in this session (closing also records it as seen).
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const show =
    !!userId && closedFor !== userId && hasAccount && !labSkips() && !mailWelcomeSeen(userId);
  if (!show) return null;
  const close = () => {
    markMailWelcomeSeen(userId);
    setClosedFor(userId);
  };
  return (
    <Suspense fallback={null}>
      <MailWelcomeDialog onClose={close} />
    </Suspense>
  );
}
