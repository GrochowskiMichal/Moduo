// HW-4 (AC11): the keys on a tile's rows and fields, through the real hotkey
// manager. The grid's tiles, arrows and edit mode are covered end to end in
// e2e/tests/home-keys.spec.ts.
import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";
import { type MouseEvent, useRef } from "react";

import { HotkeyScope } from "@/lib/hotkeys";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";

import type { WidgetInstance } from "../engine/types";
import { TileRow, TileRowControl } from "../kit/tile";
import TileKeys from "./tile-keys";

afterEach(cleanup);

const WIDGETS = [
  { id: "w-1", type: "tasks", size: "2x2", x: 0, y: 0, config: {} },
] as unknown as WidgetInstance[];

function Grid({
  onRow,
  onCheck,
  onSecond,
}: {
  onRow: (e: MouseEvent) => void;
  onCheck: () => void;
  onSecond: () => void;
}) {
  const grid = useRef<HTMLDivElement | null>(null);
  return (
    <HotkeyScope scope="home">
      <div ref={grid}>
        <TileKeys
          gridRef={grid}
          widgets={WIDGETS}
          active
          editing={false}
          tabStop="w-1"
          onTileFocus={() => {}}
        />
        <div data-widget-id="w-1" tabIndex={0}>
          <TileRow height={34} label="Write the brief" onClick={onRow}>
            <TileRowControl>
              <button type="button" onClick={onCheck}>
                Check
              </button>
              <button type="button" onClick={onSecond}>
                Join
              </button>
            </TileRowControl>
          </TileRow>
          <input aria-label="Name a habit" />
        </div>
      </div>
    </HotkeyScope>
  );
}

function press(target: Element, init: KeyboardEventInit) {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
    );
  });
}

function setup() {
  const onRow = rs.fn();
  const onCheck = rs.fn();
  const onSecond = rs.fn();
  const view = render(<Grid onRow={onRow} onCheck={onCheck} onSecond={onSecond} />);
  const by = (name: string) => view.getByRole("button", { name }) as HTMLElement;
  const focus = (el: HTMLElement) => act(() => el.focus());
  return { onRow, onCheck, onSecond, by, focus, view };
}

describe("Home's keys on a tile's rows", () => {
  it("Space on a row presses its row control; on a row control, that control", async () => {
    const { onCheck, onSecond, by, focus } = setup();
    await act(async () => {});
    focus(by("Write the brief"));
    press(by("Write the brief"), { key: " ", code: "Space" });
    expect(onCheck).toHaveBeenCalledTimes(1);
    focus(by("Join"));
    press(by("Join"), { key: " ", code: "Space" });
    expect(onSecond).toHaveBeenCalledTimes(1);
    expect(onCheck).toHaveBeenCalledTimes(1);
  });

  it("⌘↵ on a row's control opens the row's item, not the control", async () => {
    const { onRow, onCheck, by, focus } = setup();
    await act(async () => {});
    focus(by("Check"));
    press(by("Check"), {
      key: "Enter",
      code: "Enter",
      ...(isMacPlatform() ? { metaKey: true } : { ctrlKey: true }),
    });
    expect(onCheck).not.toHaveBeenCalled();
    expect(onRow).toHaveBeenCalledTimes(1);
    expect((onRow.mock.calls[0][0] as MouseEvent).metaKey).toBe(true);
  });

  it("Esc in a text field stays the field's; on a row it goes back to the tile", async () => {
    const { by, focus, view } = setup();
    await act(async () => {});
    const field = view.getByRole("textbox", { name: "Name a habit" });
    focus(field);
    press(field, { key: "Escape", code: "Escape" });
    expect(document.activeElement).toBe(field);
    focus(by("Join"));
    press(by("Join"), { key: "Escape", code: "Escape" });
    expect(document.activeElement?.getAttribute("data-widget-id")).toBe("w-1");
  });
});
