// Call 11 (CF-5): "New message" is a person search that lands in the direct
// message; "New channel" asks only for a name and Private.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import type { ChatPerson } from "../model";
import { NewChannelDialog } from "./new-channel-dialog";
import { NewMessageDialog } from "./new-message-dialog";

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

const ME = "me";
const people: ChatPerson[] = [
  { userId: ME, name: "Alex Rivera", avatarUrl: null, role: null },
  { userId: "pn", name: "Priya Nair", avatarUrl: null, role: null },
  { userId: "so", name: "Sam Okafor", avatarUrl: null, role: null },
  { userId: "jw", name: "Jonas Weber", avatarUrl: null, role: null },
];

function newMessage() {
  const props = {
    open: true,
    onOpenChange: rs.fn(),
    selfId: ME,
    people,
    onOpenDm: rs.fn(async () => {}),
    onCaptureNote: rs.fn(),
  };
  render(<NewMessageDialog {...props} />);
  return props;
}

const to = () => screen.getByLabelText("To");
const press = (key: string) => fireEvent.keyDown(to(), { key });

describe("New message (call 11)", () => {
  it("finds people by name; ⏎ picks the highlighted one, ⏎ again opens the direct message", async () => {
    const props = newMessage();
    screen.getByRole("dialog", { name: "New message" });
    fireEvent.change(to(), { target: { value: "s" } });
    // "s" matches Jonas Weber and Sam Okafor (by name order); ↓ moves to Sam.
    press("ArrowDown");
    press("Enter");
    fireEvent.change(to(), { target: { value: "pri" } });
    press("Enter");
    await act(async () => {
      press("Enter");
    });
    expect(props.onOpenDm).toHaveBeenCalledWith(["so", "pn"]);
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("arrows through the list with an empty field and ⏎ picks the highlighted person", async () => {
    const props = newMessage();
    // The list by name: Alex (you), Jonas, Priya, Sam. ↓ twice lands on Priya.
    press("ArrowDown");
    press("ArrowDown");
    press("Enter");
    await act(async () => {
      press("Enter");
    });
    expect(props.onOpenDm).toHaveBeenCalledWith(["pn"]);
  });

  it("a click on a person picks them; Open goes", async () => {
    const props = newMessage();
    const list = screen.getByRole("list", { name: "People" });
    fireEvent.click(within(list).getByRole("button", { name: "Jonas Weber" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Open/ }));
    });
    expect(props.onOpenDm).toHaveBeenCalledWith(["jw"]);
  });

  it("only yourself offers a note instead (AC10.9)", () => {
    const props = newMessage();
    fireEvent.change(to(), { target: { value: "alex" } });
    press("Enter");
    screen.getByText(/A conversation with only yourself is a note/);
    fireEvent.click(screen.getByRole("button", { name: "Capture a note" }));
    expect(props.onCaptureNote).toHaveBeenCalledTimes(1);
    expect(props.onOpenDm).not.toHaveBeenCalled();
  });
});

describe("New channel (call 11)", () => {
  function newChannel(canCreatePublic = true) {
    const props = {
      open: true,
      onOpenChange: rs.fn(),
      canCreatePublic,
      canCreatePrivate: true,
      onCreate: rs.fn(async () => {}),
    };
    render(<NewChannelDialog {...props} />);
    return props;
  }

  it("asks only for a name and Private", async () => {
    const props = newChannel();
    const dialog = screen.getByRole("dialog", { name: "New channel" });
    expect(within(dialog).getAllByRole("textbox")).toHaveLength(1);
    expect(within(dialog).getAllByRole("switch")).toHaveLength(1);
    expect(within(dialog).queryByLabelText(/Topic/)).toBeNull();
    expect(within(dialog).queryByLabelText(/People/)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: " client-portal " },
    });
    fireEvent.click(within(dialog).getByRole("switch", { name: "Private" }));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    });
    expect(props.onCreate).toHaveBeenCalledWith({ name: "client-portal", isPrivate: true });
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("needs a name, and starts private for a role that only makes private channels", () => {
    const props = newChannel(false);
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    screen.getByText("Give the channel a name.");
    expect(props.onCreate).not.toHaveBeenCalled();
    expect(screen.getByRole("switch", { name: "Private" }).getAttribute("aria-checked")).toBe(
      "true",
    );
  });
});
