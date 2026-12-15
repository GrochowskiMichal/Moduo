// HW-40 — a face widget's settings (studio-group4.js `expanded4`, H24 a): the
// faces as live thumbnails (each drawn at 1×1 in the smallest window), the
// fonts each in its own face, and Light, Regular and Bold. A widget adds its
// own options beside the font and weight (`children`: Clock's places, Weather's
// place and units). Writes go through `updateConfig` only.

import { type ComponentType, type ReactNode, useId } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import { RadioGroup, RadioGroupChoice } from "@/components/ui/radio-group";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";

import { ROW_FOCUS_RING } from "../kit/focus-ring";
import { TileBoxProvider } from "../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../kit/tile-boxes";
import { useFaceFont } from "./face-fonts";
import {
  FACE_FONTS,
  FACE_WEIGHT_LABELS,
  FACE_WEIGHTS,
  type FaceFontKey,
  type FaceKind,
  FACES,
  type FaceSettings,
  faceSettingsPatch,
  faceTextProps,
  type FaceWeight,
  readFaceSettings,
} from "./faces";

/** A thumbnail: the face at 1×1 in the 1024×700 window, drawn at three quarters (`scale-75`). */
const THUMB_BOX = tileBoxFor(TILE_BOXES[0], "1x1");
const THUMB_SCALE = 0.75;
const THUMB_WIDTH = Math.round(THUMB_BOX.width * THUMB_SCALE);
const THUMB_HEIGHT = Math.round(THUMB_BOX.height * THUMB_SCALE);

export interface FacePickerProps {
  kind: FaceKind;
  config: Record<string, unknown>;
  updateConfig: (patch: Record<string, unknown>) => void;
  /** Draws the widget in one face, with the current font and weight, for its thumbnail. */
  Thumb: ComponentType<{ settings: FaceSettings }>;
  /** The widget's own options, beside the font and weight. */
  children?: ReactNode;
}

export function FacePicker({ kind, config, updateConfig, Thumb, children }: FacePickerProps) {
  const settings = readFaceSettings(kind, config);
  const faceHeading = useId();
  const fontHeading = useId();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Eyebrow as="p" id={faceHeading}>
          Face
        </Eyebrow>
        <RadioGroup
          aria-labelledby={faceHeading}
          value={settings.face}
          onValueChange={(face) => updateConfig(faceSettingsPatch({ face }))}
          className="flex flex-wrap gap-3"
        >
          {FACES[kind].map((face) => (
            <RadioGroupChoice
              key={face.key}
              value={face.key}
              className={cn(
                "group flex flex-col items-center gap-1.5 rounded-lg text-xs",
                "text-muted-foreground hover:text-foreground data-[state=checked]:text-foreground",
                ROW_FOCUS_RING,
              )}
            >
              <span
                style={{ width: THUMB_WIDTH, height: THUMB_HEIGHT }}
                className={cn(
                  "block overflow-hidden rounded-lg bg-card ring-1 ring-border",
                  "group-data-[state=checked]:ring-2 group-data-[state=checked]:ring-ring",
                )}
              >
                <span inert className="block origin-top-left scale-75">
                  <TileBoxProvider box={THUMB_BOX}>
                    <Thumb settings={{ ...settings, face: face.key }} />
                  </TileBoxProvider>
                </span>
              </span>
              {face.label}
            </RadioGroupChoice>
          ))}
        </RadioGroup>
      </div>

      <div className="flex flex-wrap items-start gap-8">
        <div className="flex min-w-48 flex-1 flex-col gap-2">
          <Eyebrow as="p" id={fontHeading}>
            Font
          </Eyebrow>
          <RadioGroup
            aria-labelledby={fontHeading}
            value={settings.font}
            onValueChange={(font) => updateConfig(faceSettingsPatch({ font: font as FaceFontKey }))}
            className="flex flex-col gap-0.5"
          >
            {FACE_FONTS.map((f) => (
              <FontOption key={f.key} font={f.key} name={f.name} />
            ))}
          </RadioGroup>
          <div className="mt-3 flex flex-col gap-2">
            <Eyebrow as="p">Weight</Eyebrow>
            <SegmentedControl
              aria-label="Weight"
              size="sm"
              className="self-start"
              value={settings.weight}
              items={FACE_WEIGHTS.map((w) => ({ value: w, label: FACE_WEIGHT_LABELS[w] }))}
              onValueChange={(next) => {
                if (next) updateConfig(faceSettingsPatch({ weight: next as FaceWeight }));
              }}
            />
          </div>
        </div>
        {children ? <div className="flex min-w-56 flex-1 flex-col gap-2">{children}</div> : null}
      </div>
    </div>
  );
}

/** One font, named in itself (it loads when the list shows it). */
function FontOption({ font, name }: { font: FaceFontKey; name: string }) {
  useFaceFont(font);
  return (
    <RadioGroupChoice
      value={font}
      className={cn(
        "flex h-7.5 items-center rounded-md px-2.5 text-left text-lg whitespace-nowrap",
        "text-muted-foreground hover:bg-state-hover hover:text-foreground",
        "data-[state=checked]:bg-state-active data-[state=checked]:text-foreground",
        ROW_FOCUS_RING,
      )}
    >
      <span {...faceTextProps(font, "regular")}>{name}</span>
    </RadioGroupChoice>
  );
}
