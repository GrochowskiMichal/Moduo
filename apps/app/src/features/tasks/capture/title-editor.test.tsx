// SN-7 · the capture title's undo and paste (call 38 a, AC21): pasted text
// joins as literal words, and ⌫ right after a token or highlighted date words
// turns them back into literal words instead of deleting.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";
import {
  $getRoot,
  $isTextNode,
  KEY_BACKSPACE_COMMAND,
  type LexicalEditor,
  type NodeKey,
  PASTE_COMMAND,
} from "lexical";
import { createRef } from "react";

import type { TitleSegment } from "../parse/capture-tokens";
import { TitleEditor, type TitleEditorApi } from "./title-editor";

afterEach(cleanup);

// jsdom has no ClipboardEvent; Lexical and the editor tell it by class.
class ClipboardEvent extends Event {
  clipboardData: { getData: (type: string) => string; files: File[] };
  constructor(text: string) {
    super("paste", { cancelable: true });
    this.clipboardData = { getData: () => text, files: [] };
  }
}
(globalThis as unknown as { ClipboardEvent: unknown }).ClipboardEvent = ClipboardEvent;
// jsdom has no layout: the `@ # /` menus measure the caret.
Range.prototype.getBoundingClientRect ??= () => new DOMRect();
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;

type Mounted = {
  editor: LexicalEditor;
  last: () => { segments: TitleSegment[]; keys: Array<NodeKey | null> };
  rerender: (highlights: Array<{ index: number; start: number; end: number }>) => void;
};

async function mount(initial: TitleSegment[], onPaste = () => false): Promise<Mounted> {
  const apiRef = createRef<TitleEditorApi | null>() as { current: TitleEditorApi | null };
  let latest = { segments: initial, keys: [] as Array<NodeKey | null> };
  const onChange = (segments: TitleSegment[], keys: Array<NodeKey | null>) => {
    latest = { segments, keys };
  };
  const props = (highlights: Array<{ index: number; start: number; end: number }>) => ({
    apiRef,
    initial,
    runtime: null,
    workspaceId: null,
    placeholder: "Task name",
    mentionCandidates: () => [],
    tagCandidates: () => [],
    commandCandidates: () => [],
    onPick: () => null,
    onChange,
    onSubmit: rs.fn(),
    onShiftEnter: rs.fn(),
    onPaste,
    highlights,
    segmentKeys: latest.keys,
  });
  const view = render(<TitleEditor {...props([])} />);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  const root = view.container.querySelector("[data-capture-title]") as HTMLElement & {
    __lexicalEditor: LexicalEditor;
  };
  // Focused, so Lexical keeps the DOM caret in step with its selection (a
  // key's update reads the caret back from the DOM).
  await act(async () => {
    root.focus();
  });
  return {
    editor: root.__lexicalEditor,
    last: () => latest,
    rerender: (highlights) => view.rerender(<TitleEditor {...props(highlights)} />),
  };
}

/** The caret at the end of the line, where typing leaves it. */
function $caretAtEnd(): void {
  const last = $getRoot().getLastDescendant();
  if ($isTextNode(last)) last.selectEnd();
  else if (last) last.selectNext();
  else $getRoot().selectEnd();
}

async function backspace(editor: LexicalEditor): Promise<void> {
  await act(async () => {
    editor.update($caretAtEnd, { discrete: true });
    editor.dispatchCommand(
      KEY_BACKSPACE_COMMAND,
      new KeyboardEvent("keydown", { key: "Backspace", cancelable: true }),
    );
    editor.update(() => {}, { discrete: true });
  });
}

describe("⌫ right after a recognised part undoes it", () => {
  it("a token turns back into its words, as literal text", async () => {
    const m = await mount([
      { text: "Call " },
      { token: { kind: "person", userId: "u-ana", label: "Ana Lee" } },
    ]);
    await backspace(m.editor);
    expect(m.last().segments).toEqual([{ text: "Call " }, { text: "@Ana Lee", literal: true }]);
  });

  // jsdom can't delete a character (no Selection.modify), so "as usual" shows
  // as: the undo handler leaves the line alone and Lexical's own ⌫ takes it.
  it("highlighted date words become literal words; the next ⌫ is Lexical's own", async () => {
    const m = await mount([{ text: "Basen jutro" }]);
    m.rerender([{ index: 0, start: 6, end: 11 }]);
    await backspace(m.editor);
    expect(m.last().segments).toEqual([{ text: "Basen " }, { text: "jutro", literal: true }]);
    m.rerender([]);
    await backspace(m.editor);
    expect(m.last().segments).toEqual([{ text: "Basen " }, { text: "jutro", literal: true }]);
  });

  it("with a space between the caret and the words, ⌫ doesn't undo them", async () => {
    const m = await mount([{ text: "Basen jutro " }]);
    m.rerender([{ index: 0, start: 6, end: 11 }]);
    await backspace(m.editor);
    expect(m.last().segments).toEqual([{ text: "Basen jutro " }]);
  });
});

describe("pasted text is literal", () => {
  it("joins the line as words the date reader skips; a list still goes to the host", async () => {
    const m = await mount([{ text: "Odpowiedz: " }]);
    await act(async () => {
      m.editor.update($caretAtEnd, { discrete: true });
      m.editor.dispatchCommand(
        PASTE_COMMAND,
        new ClipboardEvent("Spotkajmy się jutro o 15") as unknown as globalThis.ClipboardEvent,
      );
      m.editor.update(() => {}, { discrete: true });
    });
    expect(m.last().segments).toEqual([
      { text: "Odpowiedz: " },
      { text: "Spotkajmy się jutro o 15", literal: true },
    ]);

    const host = rs.fn(() => true);
    const list = await mount([{ text: "" }], host);
    await act(async () => {
      list.editor.update($caretAtEnd, { discrete: true });
      list.editor.dispatchCommand(
        PASTE_COMMAND,
        new ClipboardEvent("one\ntwo") as unknown as globalThis.ClipboardEvent,
      );
    });
    expect(host).toHaveBeenCalledWith("one\ntwo", []);
  });
});
