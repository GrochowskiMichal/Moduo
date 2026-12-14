// What a paste attaches (chat fixes D, U18): a copied screenshot and a copied
// web picture attach their file; anything with words stays a text paste.

import { describe, expect, it } from "@rstest/core";

import { htmlIsOnlyImage, pastedFiles } from "./files";

/** A clipboard as a paste event carries it: typed strings plus files. */
function clipboard(data: Record<string, string>, files: File[] = []): DataTransfer {
  const types = [...Object.keys(data), ...(files.length > 0 ? ["Files"] : [])];
  return {
    types,
    getData: (type: string) => data[type] ?? "",
    files: files as unknown as FileList,
    items: files.map((f) => ({ kind: "file", type: f.type, getAsFile: () => f })) as never,
  } as unknown as DataTransfer;
}

const png = () => new File([new Uint8Array([1, 2, 3])], "image.png", { type: "image/png" });

describe("pasting files", () => {
  it("a copied screenshot (a file, no text) attaches", () => {
    expect(pastedFiles(clipboard({}, [png()]))).toHaveLength(1);
  });

  it("a copied web picture (its HTML only an <img>) attaches the picture", () => {
    const html =
      '<meta charset="utf-8"><html><body><!--StartFragment--><img src="https://example.com/a.png" alt="A"/><!--EndFragment--></body></html>';
    expect(pastedFiles(clipboard({ "text/html": html }, [png()]))).toHaveLength(1);
    // Some browsers add the picture's address as plain text: still the picture.
    expect(
      pastedFiles(
        clipboard({ "text/html": html, "text/plain": "https://example.com/a.png" }, [png()]),
      ),
    ).toHaveLength(1);
  });

  it("a spreadsheet or document copy (words, a picture of them) stays a text paste", () => {
    const html = "<table><tr><td>Q1</td><td>12</td></tr></table>";
    expect(pastedFiles(clipboard({ "text/html": html, "text/plain": "Q1\t12" }, [png()]))).toEqual(
      [],
    );
    const withWords = '<p>Look at this <img src="https://example.com/a.png"></p>';
    expect(pastedFiles(clipboard({ "text/html": withWords }, [png()]))).toEqual([]);
  });

  it("plain text with a file beside it stays a text paste", () => {
    expect(pastedFiles(clipboard({ "text/plain": "hello" }, [png()]))).toEqual([]);
  });

  it("knows HTML that is only a picture", () => {
    expect(htmlIsOnlyImage('<div><img src="x.png"></div>')).toBe(true);
    expect(htmlIsOnlyImage('<img src="a.png"><img src="b.png">')).toBe(false);
    expect(htmlIsOnlyImage("<p>words</p>")).toBe(false);
    expect(htmlIsOnlyImage("")).toBe(false);
  });
});
