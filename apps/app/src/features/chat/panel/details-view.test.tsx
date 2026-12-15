// Call 8 (CF-4): Details keeps About, Linked to, People, Pinned, Decisions and
// "Your notifications"; a manager's channel settings sit behind "Channel
// settings…", a dialog with rename, managers, who posts, Private, History,
// Archive and Delete.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";

import { ChannelSettingsDialog } from "../dialogs/channel-settings-dialog";
import type { ChatPerson } from "../model";
import { channel, ME, member, YOU } from "../store/testing";
import { ChannelDetails } from "./channel-details";
import { detailsFooter, DetailsView } from "./details-view";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
});
afterEach(cleanup);

const C = "00000000-0000-4000-8000-0000000000c1";
const people: Record<string, ChatPerson> = {
  [ME]: { userId: ME, name: "Alex Rivera", avatarUrl: null } as ChatPerson,
  [YOU]: { userId: YOU, name: "Maya Chen", avatarUrl: null } as ChatPerson,
};
const personOf = (id: string) => people[id];
const ch = channel(C, { kind: "channel", name: "acme-rebrand", topic: "Logo and homepage" });
const members = [member(C, { userId: ME }), member(C, { userId: YOU })];

function details(canManage: boolean, onOpenSettings = rs.fn()) {
  return render(
    <DetailsView
      channel={ch}
      member={members[0] ?? null}
      selfId={ME}
      personOf={personOf}
      online={() => false}
      members={members}
      pinned={[]}
      decisions={[]}
      canArchive={canManage}
      managers={[ME]}
      canManage={canManage}
      onRemovePerson={() => {}}
      onOpenSettings={onOpenSettings}
      onNotify={() => {}}
      onPinToSidebar={() => {}}
      onArchive={() => {}}
      onLeave={() => {}}
      onOpenPerson={() => {}}
      onOpenMessage={() => {}}
    />,
  );
}

describe("Details (call 8)", () => {
  it("lists About, Linked to, People, Pinned, Decisions and Your notifications, in that order", () => {
    details(true);
    const titles = [...document.querySelectorAll("section[aria-label]")].map((s) =>
      s.getAttribute("aria-label"),
    );
    expect(titles).toEqual([
      "About",
      "Linked to",
      "People",
      "Pinned",
      "Decisions",
      "Your notifications",
    ]);
  });

  it("keeps a manager's switches, Archive and Delete out of Details, behind Channel settings…", () => {
    const open = rs.fn();
    details(true, open);
    expect(screen.queryByText("Only managers can post")).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete channel" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Archive channel" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Channel settings…" }));
    expect(open).toHaveBeenCalledTimes(1);
    screen.getByRole("button", { name: "Leave channel" });
  });

  it("offers no Channel settings… to someone who doesn't manage it", () => {
    details(false);
    expect(screen.queryByRole("button", { name: "Channel settings…" })).toBeNull();
    screen.getByRole("button", { name: "Leave channel" });
  });

  it("closes with Unarchive on an archived channel, and never Leave on General", () => {
    const archived = { kind: "channel" as const, archivedAt: "2026-12-01T00:00:00Z" };
    expect(
      detailsFooter({ channel: archived, member: null, canManage: true, canArchive: true }),
    ).toEqual({ settings: false, unarchive: true, leave: false });
    const general = { kind: "channel" as const, archivedAt: null, isDefault: true };
    expect(
      detailsFooter({
        channel: general,
        member: members[0] ?? null,
        canManage: true,
        canArchive: true,
      }),
    ).toEqual({ settings: true, unarchive: false, leave: false });
  });
});

describe("Channel settings from Details (call 8)", () => {
  function connected() {
    const store = {
      makePrivate: rs.fn(async () => {}),
      deleteChannel: rs.fn(async () => {}),
      archiveChannel: rs.fn(async () => {}),
      updateChannel: rs.fn(async () => {}),
    };
    const onGone = rs.fn();
    render(
      <TooltipProvider>
        <ChannelDetails
          store={store as never}
          runtime={null}
          channel={ch}
          member={members[0] ?? null}
          selfId={ME}
          personOf={personOf}
          canBeManager={() => true}
          online={() => false}
          stateOf={() => "offline"}
          statusOf={() => ""}
          details={{ members, pinned: [], decisions: [], history: [], keyReaders: null }}
          managers={[ME]}
          canManage
          canPost
          paused={false}
          people={Object.values(people)}
          onOpenPerson={() => {}}
          onOpenMessage={() => {}}
          onGone={onGone}
        />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Channel settings…" }));
    return { store, onGone };
  }

  it("a cancelled Make private confirm goes back to the settings with what was typed", () => {
    const { store } = connected();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "acme-launch" } });
    fireEvent.click(screen.getByRole("switch", { name: /Private/ }));
    const confirm = screen.getByRole("alertdialog");
    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("acme-launch");
    expect(store.makePrivate).not.toHaveBeenCalled();
  });

  it("Make private, Delete and Archive reach the store", async () => {
    const { store, onGone } = connected();
    fireEvent.click(screen.getByRole("switch", { name: /Private/ }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Make private" }),
    );
    expect(store.makePrivate).toHaveBeenCalledWith(ch.id);
    fireEvent.click(screen.getByRole("button", { name: "Archive channel" }));
    expect(store.archiveChannel).toHaveBeenCalledWith(ch.id, true);
    fireEvent.click(screen.getByRole("button", { name: "Channel settings…" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete channel" }));
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }),
      );
    });
    expect(store.deleteChannel).toHaveBeenCalledWith(ch.id);
    expect(onGone).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Channel settings" })).toBeNull();
  });
});

describe("the Channel settings dialog (call 8)", () => {
  function dialog(overrides: Partial<Parameters<typeof ChannelSettingsDialog>[0]> = {}) {
    const props = {
      open: true,
      onOpenChange: rs.fn(),
      channel: ch,
      members,
      managers: [ME],
      selfId: ME,
      personOf,
      canBeManager: () => true,
      history: [],
      onSave: rs.fn(async () => {}),
      onSetManager: rs.fn(),
      onSetAnnouncement: rs.fn(),
      onMakePrivate: rs.fn(),
      onArchive: rs.fn(),
      onDelete: rs.fn(),
      ...overrides,
    };
    render(<ChannelSettingsDialog {...props} />);
    return props;
  }

  it("holds rename, managers, who posts, Private, History, Archive and Delete", () => {
    dialog();
    const d = screen.getByRole("dialog", { name: "Channel settings" });
    within(d).getByLabelText("Name");
    within(d).getByLabelText("Topic");
    within(d).getByRole("switch", { name: /Only managers can post/ });
    within(d).getByRole("switch", { name: /Private/ });
    within(d).getByRole("region", { name: "Managers" });
    within(d).getByRole("region", { name: "History" });
    within(d).getByRole("button", { name: "Archive channel" });
    within(d).getByRole("button", { name: "Delete channel" });
  });

  it("makes someone a manager from their switch", () => {
    const props = dialog();
    fireEvent.click(screen.getByRole("switch", { name: "Maya Chen manages this channel" }));
    expect(props.onSetManager).toHaveBeenCalledWith(YOU, true);
  });

  it("saves a new name on Done and closes", async () => {
    const props = dialog();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "acme-launch" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Done" }));
    });
    expect(props.onSave).toHaveBeenCalledWith({ name: "acme-launch", topic: undefined });
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("offers no Delete for General", () => {
    dialog({ channel: { ...ch, isDefault: true }, onDelete: undefined });
    expect(screen.queryByRole("button", { name: "Delete channel" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Archive channel" })).toBeNull();
  });
});
