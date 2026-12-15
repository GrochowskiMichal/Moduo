// HW-45 — Quick capture's pure rules: the layout by width, where it goes in
// words, what the bar opens with, and the toast.

import { describe, expect, it } from "@rstest/core";

import { fitAllowedSizes } from "./engine/grid-engine";
import type { CaptureTarget } from "./engine/page-scope";
import type { DashboardLayout } from "./engine/types";
import { TILE_BOXES, tileBoxFor } from "./kit/tile-boxes";
import {
  capturedLine,
  captureLayout,
  captureRequest,
  captureToLine,
  captureWhere,
} from "./quick-capture";
import { allowedSizesFor } from "./registry/catalog";

const PROJECT: CaptureTarget = { bucketId: "nw", tagId: null, label: "Northwind" };
const TAG: CaptureTarget = { bucketId: null, tagId: "tag-q1", label: "q1" };

describe("quick capture (HW-45)", () => {
  it("is the button under 200 px wide and the field from there, as the studio draws it", () => {
    const small = TILE_BOXES.map((w) => captureLayout(tileBoxFor(w, "1x1")));
    expect(small).toEqual(["button", "button", "button", "field", "field", "field", "field"]);
    for (const w of TILE_BOXES) expect(captureLayout(tileBoxFor(w, "2x1"))).toBe("field");
  });

  it("says where it goes: the project, else your Inbox, tagged on a tag's page", () => {
    expect(captureWhere(null)).toBe("Inbox");
    expect(captureToLine(null)).toBe("To Inbox");
    expect(captureToLine(PROJECT)).toBe("To Northwind");
    expect(captureToLine(TAG)).toBe("To Inbox, tagged q1");
    expect(captureToLine({ ...PROJECT, label: "" })).toBe("To Inbox");
  });

  it("opens the bar at the page's project, with a tag's page's tag, else at your Inbox", () => {
    expect(captureRequest(null)).toBeUndefined();
    expect(captureRequest(PROJECT)).toEqual({ destination: { projectId: "nw" } });
    expect(captureRequest(TAG)).toEqual({ seed: { tagIds: ["tag-q1"] } });
  });

  it("offers 1×1 and 2×1; a saved 2×2 or 4×2 opens as 2×1 in place, its other cells left empty", () => {
    expect(allowedSizesFor("quick-capture")).toEqual(["1x1", "2x1"]);
    const saved: DashboardLayout = {
      version: 2,
      pages: [
        {
          id: "home",
          widgets: [
            { id: "q1", type: "quick-capture", size: "2x2", x: 4, y: 2, config: {} },
            { id: "q2", type: "quick-capture", size: "4x2", x: 0, y: 0, config: { a: 1 } },
          ],
        },
      ],
    };
    const fitted = fitAllowedSizes(saved, allowedSizesFor).pages[0]!.widgets;
    expect(fitted.map((w) => [w.id, w.type, w.size, w.x, w.y])).toEqual([
      ["q1", "quick-capture", "2x1", 4, 2],
      ["q2", "quick-capture", "2x1", 0, 0],
    ]);
    expect(fitted[1]!.config).toEqual({ a: 1 });
  });

  it("keeps HW-6's toast: Added to <project>, or waiting to sync", () => {
    expect(capturedLine(null, false)).toBe("Added to Inbox");
    expect(capturedLine(PROJECT, false)).toBe("Added to Northwind");
    expect(capturedLine(TAG, false)).toBe("Added to Inbox");
    expect(capturedLine(PROJECT, true)).toBe("Waiting to sync, Northwind");
    expect(capturedLine(TAG, true)).toBe("Waiting to sync, Inbox, without the q1 tag");
  });
});
