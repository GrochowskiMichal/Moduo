// Mike's review list for Mail v4 (2026-12-14): the fixes that aren't covered where their
// screens are tested. Numbers are his list's.
import { afterEach, describe, expect, it, rstest } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { Kbd } from "@/components/ui/kbd";
import type { MailAttachment, MailThread } from "@/lib/runtime.types.mail-engine";

import { AttachmentPreviewDialog } from "../reader/attachments";
import { originalColoursOn, toggleOriginalColours } from "../reader/original-colours";
import { TrackerBar } from "../reader/tracker-bar";
import type { MailDisplay } from "./display";
import { folderLabel } from "./folder-menu";
import { V4DisplayMenu } from "./mail-list-header";
import { othersOn } from "./mail-reader-v4";
import { moveChoices } from "./move-dialog-v4";
import { V4ReaderToolbar } from "./reader-toolbar";
import { setUnreadOnly, unreadOnlyNow, unreadRows } from "./unread-filter";

afterEach(() => {
  cleanup();
  setUnreadOnly(false);
});

const person = (email: string) => ({ name: email.split("@")[0]!, email });

function threadWith(from: string, to: string[], cc: string[] = []): MailThread {
  return {
    messages: [{ from: person(from), to: to.map(person), cc: cc.map(person) }],
  } as unknown as MailThread;
}

function openMenu() {
  fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
}

const DISPLAY: MailDisplay = { layout: "full", inbox: "tabs", density: "comfortable" };

const BASE_MENU = { sender: "Ana", pinned: false, unread: false, muted: false };

describe("Mike's list", () => {
  it("3: the trackers line has no colours toggle beside it in v4, and no middle dot", () => {
    render(
      <TrackerBar
        trackers={2}
        imagesBlocked={3}
        senderName="Ana"
        onLoadImages={() => {}}
        colours={null}
      />,
    );
    const bar = screen.getByRole("status", { name: "Privacy" });
    expect(bar.textContent).toContain("2 trackers blocked, images off");
    expect(bar.textContent).not.toContain("·");
    expect(screen.queryByRole("button", { name: /colours/ })).toBeNull();
  });

  it("3: Show original colours is in the reader's ⋯ menu and flips for the conversation", () => {
    const onAction = rstest.fn();
    render(
      <V4ReaderToolbar
        back={null}
        position={null}
        onAction={onAction}
        menu={{ ...BASE_MENU, colours: false }}
      />,
    );
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Show original colours" }));
    expect(onAction).toHaveBeenCalledWith("colours");
    expect(originalColoursOn("t-colours")).toBe(false);
    act(() => toggleOriginalColours("t-colours"));
    expect(originalColoursOn("t-colours")).toBe(true);
    act(() => toggleOriginalColours("t-colours"));
    expect(originalColoursOn("t-colours")).toBe(false);
  });

  it("3: no colours entry without HTML mail on a dark surface", () => {
    render(<V4ReaderToolbar back={null} position={null} onAction={() => {}} menu={BASE_MENU} />);
    openMenu();
    expect(screen.queryByRole("menuitem", { name: /colours/ })).toBeNull();
  });

  it("4 and 22: a key inside a button takes the button's colour, on filled and ghost alike", () => {
    render(
      <>
        <Kbd tone="inherit">e</Kbd>
        <Kbd>g r</Kbd>
      </>,
    );
    const inherit = screen.getByText("e");
    expect(inherit.className).toContain("border-current/25");
    expect(inherit.className).not.toContain("bg-muted");
    expect(screen.getByText("g r").className).toContain("bg-muted");
  });

  it("5: an attachment's preview offers Show in Finder when the engine can, then closes", async () => {
    const file: MailAttachment = {
      id: "a1",
      filename: "contract.pdf",
      mime: "application/pdf",
      size: 909 * 1024,
      isInline: false,
      contentId: null,
    };
    const onReveal = rstest.fn(async () => undefined);
    const onClose = rstest.fn();
    render(
      <AttachmentPreviewDialog
        attachment={file}
        previewUrl={null}
        onClose={onClose}
        onReveal={onReveal}
      />,
    );
    // Kind and size joined by a comma, never a middle dot.
    expect(screen.getByText(/PDFs?, 909 KB/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Show in (Finder|folder)/ }));
    await act(async () => await Promise.resolve());
    expect(onReveal).toHaveBeenCalledWith(file);
    expect(onClose).toHaveBeenCalled();
  });

  it("5: without the engine's reveal (web, fixture) the preview has no action", () => {
    render(
      <AttachmentPreviewDialog
        attachment={{
          id: "a2",
          filename: "photo.png",
          mime: "image/png",
          size: 10,
          isInline: false,
          contentId: null,
        }}
        previewUrl={null}
        onClose={() => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: /Show in/ })).toBeNull();
  });

  it("8: Reply all sits beside Reply only with more than one other person on it", () => {
    const self = ["me@moduo.app"];
    expect(othersOn(threadWith("ana@x.example", ["me@moduo.app"]), self)).toBe(1);
    expect(othersOn(threadWith("ana@x.example", ["me@moduo.app", "jo@x.example"]), self)).toBe(2);
    expect(othersOn(threadWith("me@moduo.app", ["ana@x.example"], ["ANA@x.example"]), self)).toBe(
      1,
    );
    const { rerender } = render(
      <V4ReaderToolbar back={null} position={null} onAction={() => {}} menu={BASE_MENU} />,
    );
    expect(screen.queryByRole("button", { name: "Reply all" })).toBeNull();
    rerender(
      <V4ReaderToolbar
        back={null}
        position={null}
        onAction={() => {}}
        menu={{ ...BASE_MENU, replyAll: true }}
      />,
    );
    expect(screen.getByRole("button", { name: "Reply all" })).toBeTruthy();
    openMenu();
    expect(screen.queryByRole("menuitem", { name: /Reply all/ })).toBeNull();
  });

  it("8: in Sent, whose toolbar has no Reply all, the ⋯ menu keeps it", () => {
    render(
      <V4ReaderToolbar
        back={null}
        position={null}
        onAction={() => {}}
        sent
        menu={{ ...BASE_MENU, replyAll: true }}
      />,
    );
    expect(screen.queryByRole("button", { name: "Reply all" })).toBeNull();
    openMenu();
    expect(screen.getByRole("menuitem", { name: /Reply all/ })).toBeTruthy();
  });

  it("13: Display offers Unread only in the Inbox, not in places that list all", () => {
    const { rerender } = render(<V4DisplayMenu value={DISPLAY} onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Display/ }));
    expect(screen.getByRole("button", { name: "Unread only" })).toBeTruthy();
    rerender(<V4DisplayMenu value={DISPLAY} onChange={() => {}} filterable={false} />);
    expect(screen.queryByRole("button", { name: "Unread only" })).toBeNull();
  });

  it("9: the ⋯ menu says Group emails from…", () => {
    render(<V4ReaderToolbar back={null} position={null} onAction={() => {}} menu={BASE_MENU} />);
    openMenu();
    expect(screen.getByRole("menuitem", { name: "Group emails from Ana" })).toBeTruthy();
  });

  it("13: Unread only keeps unread rows and the open one", () => {
    const rows = [
      { threadId: "a", unread: true },
      { threadId: "b", unread: false },
      { threadId: "c", unread: false },
    ];
    expect(unreadRows(rows, "c", false)).toBe(rows);
    expect(unreadRows(rows, "c", true).map((r) => r.threadId)).toEqual(["a", "c"]);
    expect(unreadRows(rows, null, true).map((r) => r.threadId)).toEqual(["a"]);
    setUnreadOnly(true);
    expect(unreadOnlyNow()).toBe(true);
  });

  it("16: an account's own folders go by Mail's place names; yours keep their path", () => {
    const box = (role: Parameters<typeof folderLabel>[0]["role"], name: string, path = name) =>
      folderLabel({ role, name, path });
    expect(box("trash", "Trash")).toBe("Deleted");
    expect(box("spam", "Junk")).toBe("Spam");
    expect(box("inbox", "INBOX")).toBe("Inbox");
    expect(box("sent", "Sent Items")).toBe("Sent");
    expect(box("custom", "Notes", "INBOX/Notes")).toBe("INBOX / Notes");
  });

  it("16: Move finds a folder by the server's name as well as Mail's", () => {
    const box = (role: "trash" | "spam" | "custom", name: string) => ({
      id: name,
      accountId: "a",
      name,
      path: name,
      role,
      unread: 0,
      total: 0,
    });
    const boxes = [box("trash", "Trash"), box("spam", "Junk"), box("custom", "Invoices")];
    const names = (q: string) =>
      moveChoices(boxes, q, true).map((c) => (c.kind === "folder" ? c.box.name : c.kind));
    expect(names("trash")).toEqual(["Trash"]);
    expect(names("deleted")).toEqual(["Trash"]);
    expect(names("junk")).toEqual(["Junk"]);
  });
});
