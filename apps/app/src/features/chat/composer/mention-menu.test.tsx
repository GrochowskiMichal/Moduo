// ANW-15 (specs/anw-v1.md decision 21, AC21): in a workspace with ANW on the
// composer's @ menu lists the workspace's active D.I.s after the people; a
// pick is a `moduo://di/<id>` reference, drawn "@D.I. <Name>". With ANW off
// there are none, and the D.I.s are never read.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { $createTextNode, $getRoot, $isElementNode, type LexicalEditor } from "lexical";

import type { ModuoRuntime } from "../../../lib/runtime.types";
import type { DelegatedIdentity } from "../../../lib/runtime.types.anw";
import { DEFAULT_MANDATE } from "../../anw/settings/di-section";
import { WorkspaceContext, type WorkspaceContextValue } from "../../workspaces/workspace-context";
import { MessageBody } from "../stream/message-body";
import { ChatComposer } from "./chat-composer";

afterEach(cleanup);

const ME = "11111111-1111-4111-8111-111111111111";
const NORA = "22222222-2222-4222-8222-222222222222";
const PAT = "33333333-3333-4333-8333-333333333333";

function di(
  id: string,
  principalId: string,
  name: string,
  state: DelegatedIdentity["state"],
): DelegatedIdentity {
  return {
    id,
    workspaceId: "w1",
    principalId,
    name,
    mandate: { ...DEFAULT_MANDATE },
    state,
    requestsFromOthers: "answer",
    handsOff: false,
    createdAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-01T10:00:00Z",
    revokedAt: null,
  };
}

const NORAS = di("44444444-4444-4444-8444-444444444444", NORA, "D.I. Nora", "active");
const PATS = di("55555555-5555-4555-8555-555555555555", PAT, "D.I. Pat", "paused");

const PEOPLE = [
  { userId: ME, name: "Mike Grochowski", avatarUrl: null, role: "admin" },
  { userId: NORA, name: "Nora Lind", avatarUrl: null, role: "member" },
  { userId: PAT, name: "Pat Quinn", avatarUrl: null, role: "member" },
];

function setup(anwEnabled: boolean) {
  const listDis = rs.fn(async () => [NORAS, PATS]);
  const runtime = {
    anw: { isEnabled: rs.fn(async () => anwEnabled), listDis },
    spine: { previews: null, searchEntities: async () => [] },
    workspace: { listMembers: async () => [] },
  } as unknown as ModuoRuntime;
  const workspace = { anwEnabled, selectedWorkspaceId: "w1" } as unknown as WorkspaceContextValue;
  const onSend = rs.fn((_stored: string) => true);
  render(
    <WorkspaceContext.Provider value={workspace}>
      <ChatComposer
        runtime={runtime}
        workspaceId="w1"
        selfId={ME}
        people={PEOPLE}
        placeholder="Message"
        onSend={onSend}
      />
    </WorkspaceContext.Provider>,
  );
  return { listDis, onSend, box: screen.getByLabelText("Message") };
}

function lexicalOf(box: HTMLElement): LexicalEditor {
  const editor = (box as HTMLElement & { __lexicalEditor?: LexicalEditor }).__lexicalEditor;
  if (!editor) throw new Error("no Lexical editor on this element");
  return editor;
}

// A focused editor measures its caret; jsdom's Range can't.
const noRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
const rangeProto = Range.prototype as unknown as Record<string, unknown>;
rangeProto.getBoundingClientRect ??= noRect;
rangeProto.getClientRects ??= () => [];

/** Focus the text with the caret at its end (a DOM caret and Lexical's). */
function caretAtEnd(box: HTMLElement) {
  box.focus();
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  let last: Node | null = null;
  while (walker.nextNode()) last = walker.currentNode;
  const range = document.createRange();
  if (last) range.setStart(last, last.textContent?.length ?? 0);
  else range.setStart(box, 0);
  range.collapse(true);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  act(() => {
    lexicalOf(box).update(() => $getRoot().selectEnd(), { discrete: true });
  });
}

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** Type `text` at the end, with the caret after it (what opens a menu). */
async function typeAtEnd(box: HTMLElement, text: string) {
  await settle();
  act(() => {
    lexicalOf(box).update(
      () => {
        const p = $getRoot().getFirstChild();
        if ($isElementNode(p)) {
          const node = $createTextNode(text);
          p.append(node);
          node.selectEnd();
        }
      },
      { discrete: true },
    );
  });
  caretAtEnd(box);
  await settle();
}

describe("the chat @ menu", () => {
  it("D.I.s appear in the @ menu in ANW workspaces", async () => {
    const { box, onSend, listDis } = setup(true);
    await waitFor(() => expect(listDis).toHaveBeenCalledWith("w1"));
    await typeAtEnd(box, "Ask @");

    // After the people, the active D.I.s, each with whom it acts for.
    const option = await screen.findByRole("option", { name: /D\.I\. Nora/ });
    expect(option.textContent).toContain("Acts for Nora Lind");
    expect(screen.queryByRole("option", { name: /D\.I\. Pat/ })).toBeNull();
    const names = screen.getAllByRole("option").map((o) => o.textContent ?? "");
    expect(names.findIndex((n) => n.includes("D.I. Nora"))).toBeGreaterThan(
      names.findIndex((n) => n.startsWith("Nora Lind")),
    );

    // A query narrows them by name.
    await typeAtEnd(box, "no");
    expect(await screen.findByRole("option", { name: /D\.I\. Nora/ })).toBeTruthy();

    // Picking one puts its mention in the text, drawn by its name.
    fireEvent.mouseDown(screen.getByRole("option", { name: /D\.I\. Nora/ }));
    await settle();
    expect(box.textContent).toContain("@D.I. Nora");

    // It is stored as a moduo://di/ reference.
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend.mock.calls[0]?.[0]).toContain(`moduo://di/${NORAS.id}`);
  });

  it("lists no D.I. and reads none while ANW is off", async () => {
    const { box, listDis } = setup(false);
    await typeAtEnd(box, "Ask @");
    expect(await screen.findByRole("option", { name: /Nora Lind/ })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /D\.I\./ })).toBeNull();
    expect(listDis).not.toHaveBeenCalled();
  });
});

describe("a D.I. mention in a sent message", () => {
  it('reads "@D.I. <Name>", and "@D.I." for one it can\'t name', () => {
    const body = `Ask moduo://di/${NORAS.id} and moduo://di/${PATS.id}`;
    render(
      <MessageBody
        message={{ id: "m1", updatedAt: "2026-12-01T10:00:00Z", body, editedAt: null }}
        ctx={{
          selfId: ME,
          personOf: () => undefined,
          diName: (id) => (id === NORAS.id ? NORAS.name : undefined),
        }}
      />,
    );
    expect(screen.getByText("@D.I. Nora")).toBeTruthy();
    expect(screen.getByText("@D.I.")).toBeTruthy();
  });
});
