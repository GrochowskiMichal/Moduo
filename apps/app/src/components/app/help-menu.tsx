// Help (tasks-v3 call 96), in your menu since dock and island DI3.2 (LC-3): a
// submenu above Settings with Docs, Keyboard shortcuts, Show me around (AO-10)
// and Contact support. Report a bug left Help for its own button in the top
// bar, which opens the form directly. The shortcuts dialog keeps its own `?` key.

import {
  BookOpen,
  Bug,
  ChevronRight,
  CircleQuestionMark,
  Compass,
  Keyboard,
  LifeBuoy,
} from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { IS_DESKTOP } from "../../features/settings/about";
import { formatShortcut, SHORTCUTS } from "../../lib/shortcuts";
import { useAuth } from "../../providers/auth-provider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { BugReportDialog, copyText, openMailto } from "./bug-report-dialog";
import { dispatchOpenShortcuts } from "./global-shortcuts-dialog";
import { DOCS_URL, mailtoUrl, SUPPORT_EMAIL } from "./help-links";
import { TopBarButton } from "./top-bar-button";

const helpShortcut = SHORTCUTS.find((s) => s.id === "help");

/**
 * Help's row in your menu and its submenu, opening to the left (your menu sits
 * at the window's right edge). `onDone` closes your menu; an item that opens a
 * dialog hands it over as `after`, to run once your menu has closed, or the
 * closing menu takes focus back and the dialog closes at once (gotchas/ui.md).
 */
export function HelpSubmenu({
  className,
  onShowMeAround,
  onDone,
}: {
  /** The row's look: your menu's row recipe. */
  className?: string;
  /** "Show me around": reopens the open module's first-visit modal (AO-10).
   *  Absent where the module has none (Home, a module not rebuilt yet). */
  onShowMeAround?: () => void;
  onDone: (after?: () => void) => void;
}) {
  const { runtime } = useAuth();
  // Picked: your menu closes, and it hands focus back to your avatar.
  const picked = useRef(false);
  const done = (after?: () => void) => {
    picked.current = true;
    onDone(after);
  };

  const openDocs = () => {
    // Desktop hands the link to the system browser; web opens a new tab.
    if (runtime) void runtime.window.openExternalUrl(DOCS_URL);
    else window.open(DOCS_URL, "_blank", "noopener,noreferrer");
  };

  const contactSupport = async () => {
    if (IS_DESKTOP) {
      // The desktop app can only open web links, not a mail app.
      const copied = await copyText(SUPPORT_EMAIL);
      toast(copied ? `${SUPPORT_EMAIL} copied` : `Write to ${SUPPORT_EMAIL}`, {
        description: copied ? "Paste it into a new email, and we'll write back." : undefined,
      });
      return;
    }
    openMailto(mailtoUrl(SUPPORT_EMAIL, "Moduo support"));
    toast("Opening your email app", {
      description: `Nothing opened? Write to ${SUPPORT_EMAIL}.`,
      action: { label: "Copy address", onClick: () => void copyText(SUPPORT_EMAIL) },
    });
  };

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger data-slot="help-submenu-trigger" className={className}>
        <CircleQuestionMark aria-hidden className="size-icon text-muted-foreground" />
        <span className="flex-1">Help</span>
        <ChevronRight aria-hidden className="size-icon-xs text-subtle-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="left"
        align="start"
        className="min-w-52"
        onCloseAutoFocus={(event) => {
          // Your menu is closing too: it puts focus back itself.
          if (!picked.current) return;
          picked.current = false;
          event.preventDefault();
        }}
      >
        <DropdownMenuItem
          onSelect={() => {
            openDocs();
            done();
          }}
        >
          <BookOpen aria-hidden />
          Docs
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => done(dispatchOpenShortcuts)}>
          <Keyboard aria-hidden />
          Keyboard shortcuts
          {helpShortcut ? (
            <DropdownMenuShortcut>{formatShortcut(helpShortcut)}</DropdownMenuShortcut>
          ) : null}
        </DropdownMenuItem>
        {onShowMeAround ? (
          <DropdownMenuItem onSelect={() => done(onShowMeAround)}>
            <Compass aria-hidden />
            Show me around
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            void contactSupport();
            done();
          }}
        >
          <LifeBuoy aria-hidden />
          Contact support
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The top bar's Report a bug (DI3.2): opens today's form directly. */
export function ReportBugButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TopBarButton
        icon={Bug}
        label="Report a bug"
        onClick={(event) => {
          // WebKit (Safari, the desktop app) doesn't focus a clicked button, so
          // the form would have nothing to hand focus back to when it closes.
          event.currentTarget.focus();
          setOpen(true);
        }}
      />
      <BugReportDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
