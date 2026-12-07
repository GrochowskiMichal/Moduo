import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect } from "react";

import { mailEngineMode } from "../../features/email/engine/behavior";
import { useMailPageWiring } from "../../features/email/hooks/use-mail-page-wiring";
import { useMailStore } from "../../features/email/store/use-mail-store";
import { EmailWebPage } from "../../features/email/ui/email-web-view";
import { MailPage } from "../../features/email/ui/mail-page";
import type { EmailSearch } from "../../features/email/url-search";
import { useMailV4 } from "../../features/email/v4/flag";
import { MailV4WebRoute, mailWebLab } from "../../features/email/v4/web-route";
import { MailWelcome } from "../../features/email/v4/welcome";
import { TasksProvider } from "../../features/tasks/tasks-context";
import { useAuth } from "../../providers/auth-provider";
import { useWorkspace } from "../../providers/workspace-provider";

const IS_DESKTOP = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Mail runs on the rebuilt engine (MR-16) on desktop, or on the fixture
 *  engine anywhere it's switched on; the web shows its tissue view. */
export function useMailOnEngine(): boolean {
  const hasEngine = useMailStore((s) => s.engine !== null);
  const mode = mailEngineMode();
  return hasEngine || mode === "fixture" || (IS_DESKTOP && mode === "on");
}

export function EmailPage() {
  // `?thread=` deep link (DF-2). Consume-once command: the page selects +
  // scrolls the thread (desktop) or its tissue card (web), then clears the
  // param with `replace` — the deep link is a jump, not a walk-back step, and
  // email selection is transient component state (not URL-held).
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as EmailSearch;
  const urlThreadId = search.thread ?? null;
  const onEngine = useMailOnEngine();
  // `?mailv4=1` / `?mailv4=0` sets or clears Mail v4's flag, then leaves the URL.
  const v4 = useMailV4(search.mailv4);
  const v4Param = search.mailv4;
  useEffect(() => {
    if (v4Param === undefined) return;
    void navigate({
      to: "/email",
      replace: true,
      search: (prev: Record<string, unknown>) => {
        const next = { ...prev };
        delete next.mailv4;
        return next;
      },
    });
  }, [v4Param, navigate]);
  const clearThreadParam = useCallback(() => {
    void navigate({
      to: "/email",
      replace: true,
      search: (prev: Record<string, unknown>) => {
        const next = { ...prev };
        delete next.thread;
        return next;
      },
    });
  }, [navigate]);

  // Mail v4 on the web (MV4-13): the linked conversations' page; the lab's `web` world
  // shows it on the fixture engine too.
  if (v4 && (!onEngine || mailWebLab()))
    return <MailV4WebRoute urlThreadId={urlThreadId} onConsumeThreadDeepLink={clearThreadParam} />;
  if (onEngine) {
    return (
      <EngineMailPage
        initialThreadId={urlThreadId}
        onConsumeThreadDeepLink={clearThreadParam}
        v4={v4}
      />
    );
  }
  return <EmailWebPage urlThreadId={urlThreadId} onConsumeThreadDeepLink={clearThreadParam} />;
}

type DeepLink = {
  initialThreadId: string | null;
  onConsumeThreadDeepLink: () => void;
  /** Mail v4's frame (MV4-1), behind `moduo:mail:v4`. */
  v4: boolean;
};

/** The engine page under the Tasks root its spine gestures and Today panel read. */
function EngineMailPage(props: DeepLink) {
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId, modulePermissions } = useWorkspace();
  return (
    <TasksProvider
      runtime={runtime}
      userId={userId}
      workspaceId={selectedWorkspaceId}
      modulePermission={modulePermissions.tasks}
    >
      <WiredMailPage {...props} />
      {/* Mail's one-time welcome (call 152 a): Mail v4 with an account, never the web. */}
      {props.v4 ? <MailWelcome /> : null}
    </TasksProvider>
  );
}

function WiredMailPage(props: DeepLink) {
  const wiring = useMailPageWiring();
  const navigate = useNavigate();
  // `/book` with no booking link offers Open Calendar (Mail v4, 30 b).
  const openCalendar = useCallback(() => void navigate({ to: "/calendar" }), [navigate]);
  return <MailPage {...props} {...wiring} onOpenCalendar={openCalendar} />;
}
