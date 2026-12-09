// Move's "New folder" (AC59) runs once: while the folder is being made, ↵, Move and the
// rows wait, so a second press can't make it twice.

import { afterEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import type { MailMailbox } from "@/lib/runtime.types.mail-engine";

import { V4MoveDialog } from "./move-dialog-v4";

afterEach(cleanup);

const box = (id: string, path: string): MailMailbox => ({
  id,
  accountId: "a",
  name: path,
  path,
  role: "custom",
  unread: 0,
  total: 0,
});

describe("Move → New folder", () => {
  it("makes the folder once however often ↵, Move or the row is pressed", async () => {
    const made: string[] = [];
    let finish: (() => void) | null = null;
    render(
      <V4MoveDialog
        count={1}
        boxes={[box("a:f1", "Invoices")]}
        account="Northwind"
        canCreate
        onMove={() => {}}
        onCreate={(name) => {
          made.push(name);
          return new Promise<void>((r) => (finish = r));
        }}
        onClose={() => {}}
      />,
    );
    const dialog = screen.getByRole("dialog");
    const field = within(dialog).getByRole("textbox", { name: "Folder" });
    fireEvent.change(field, { target: { value: "receipts" } });
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.keyDown(field, { key: "Enter" });
    const move = within(dialog).getByRole("button", { name: /Move/ }) as HTMLButtonElement;
    expect(move.disabled).toBe(true);
    fireEvent.click(move);
    fireEvent.click(within(dialog).getByRole("option", { name: /New folder/ }));
    expect(made).toEqual(["receipts"]);
    // Once it has run (the page closes the dialog when it worked), picks count again.
    await act(async () => finish?.());
    expect(move.disabled).toBe(false);
    fireEvent.keyDown(field, { key: "Enter" });
    expect(made).toEqual(["receipts", "receipts"]);
  });
});
