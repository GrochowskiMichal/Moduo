// HW-44 — Soundspace's expanded view (H23 a, studio `expanded4`): the whole
// mixer. Left, the ready-made mixes (the playing one marked), the sleep timer,
// and the stage that places each sound around your head (kept from the old
// widget, so placing a sound and its card stay one click away). Right, play
// or pause, the whole space's volume, every sound with its level and Remove,
// and "Add a sound". The clicked row is highlighted (H26 a).

import { Plus, Trash2, Volume2 } from "lucide-react";
import { useMemo } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import { IconButton } from "@/components/ui/icon-button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Slider } from "@/components/ui/slider";
import { formatTime } from "@/lib/time-format";
import { cn } from "@/lib/utils";

import { ROW_FOCUS_RING } from "../../dashboard/kit/focus-ring";
import { WidgetState } from "../../dashboard/kit/widget-state";
import type { ExpandedSlotProps } from "../../dashboard/registry/widget-slots";
import type { PointSoundId } from "../catalog";
import { mixChoices, mixLabel, sleepLabel, soundRows, soundStatus } from "../home";
import { isFull, type Scene } from "../model";
import {
  setSoundspaceSleep,
  SLEEP_OPTIONS,
  type SleepMinutes,
  useSoundspacePlayback,
} from "../store";
import { AddSound } from "./add-sound";
import { BinauralCard, VoiceCard } from "./sound-card";
import {
  ADD_SOUND,
  PlayPause,
  SOUND_NONE_DRAWING,
  SoundIcon,
  SoundLevel,
  SOUNDSPACE_EMPTY,
} from "./soundspace-parts";
import { viewActions } from "./soundspace-widget";
import { type Selection, Stage } from "./stage";
import { type SoundspaceActions, useSoundspaceScene } from "./use-soundspace-scene";

/** The sliders' width in the box. */
const BOX_SLIDER_W = 220;

const NOTHING = () => {};

function SelectionCard({
  scene,
  selected,
  solo,
  actions,
}: {
  scene: Scene;
  selected: Selection;
  solo: PointSoundId | null;
  actions: SoundspaceActions;
}) {
  if (selected === "binaural") {
    return scene.binaural ? (
      <BinauralCard
        layer={scene.binaural}
        onPatch={actions.patchBinaural}
        onBeat={actions.setBinaural}
        onRemove={actions.removeBinaural}
      />
    ) : null;
  }
  const voice = scene.voices.find((v) => v.id === selected);
  if (!voice) return null;
  return (
    <VoiceCard
      voice={voice}
      solo={solo}
      onPatch={(p) => actions.patchVoice(voice.id, p)}
      onSolo={(on) => actions.solo(voice.id, on)}
      onRemove={() => actions.removePoint(voice.id)}
    />
  );
}

export function SoundspaceExpanded({ widget, canWrite, updateConfig, item }: ExpandedSlotProps) {
  const { scene, playing, solo, selected, setSelected, moved, actions } = useSoundspaceScene({
    widget,
    canWrite,
    updateConfig,
  });
  const { sleepMinutes, sleepEndsAt } = useSoundspacePlayback();
  const rows = useMemo(() => soundRows(scene), [scene]);
  const view = viewActions(scene, actions);
  const status = soundStatus({
    playing,
    canWrite,
    sleepEndsAt: playing ? sleepEndsAt : null,
    width: Number.POSITIVE_INFINITY,
    clock: formatTime,
  });
  const empty = rows.length === 0;
  const remove = (key: (typeof rows)[number]["key"]) =>
    key === "binaural" ? actions.removeBinaural() : actions.removePoint(key);

  return (
    <div className="flex h-full min-h-0 gap-10">
      <div className="flex min-h-0 w-65 shrink-0 flex-col">
        <Eyebrow tone="muted" className="flex h-7 items-center">
          Mixes
        </Eyebrow>
        {mixChoices(scene).map((mix) => (
          <button
            key={mix.id}
            type="button"
            disabled={!canWrite}
            aria-pressed={mix.on}
            onClick={() => actions.loadMix(mix.id)}
            className={cn(
              "-mx-2 flex h-8.5 shrink-0 items-center gap-2.5 rounded-md px-2 text-left text-base text-foreground hover:bg-state-hover disabled:hover:bg-transparent",
              ROW_FOCUS_RING,
            )}
          >
            <span className="min-w-0 flex-1 truncate">{mix.name}</span>
            {mix.on && playing ? (
              <span className="shrink-0 text-xs text-muted-foreground">Playing</span>
            ) : null}
          </button>
        ))}
        <Eyebrow tone="muted" className="mt-4 flex h-7 items-center">
          Timer
        </Eyebrow>
        <SegmentedControl
          size="sm"
          aria-label="Stop playing after"
          disabled={!canWrite}
          value={String(sleepMinutes)}
          onValueChange={(v) => setSoundspaceSleep(Number(v) as SleepMinutes)}
          items={SLEEP_OPTIONS.map((m) => ({ value: String(m), label: sleepLabel(m) }))}
        />
        <Stage
          scene={scene}
          size="S"
          playing={playing}
          solo={solo}
          selected={selected}
          onSelect={setSelected}
          // A reader sees where each sound sits; moving, removing and the
          // cards are a writer's.
          onMove={canWrite ? actions.move : NOTHING}
          onVolumeStep={canWrite ? actions.stepVolume : NOTHING}
          onRemove={canWrite ? actions.removePoint : NOTHING}
          card={
            canWrite ? (
              <SelectionCard scene={scene} selected={selected} solo={solo} actions={actions} />
            ) : null
          }
          coach={!moved}
          className="mt-4 aspect-square w-full shrink-0"
        />
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="mb-1.5 flex h-10 shrink-0 items-center gap-2.5">
          <PlayPause playing={playing} onClick={actions.togglePlay} disabled={empty} />
          <span className="grid min-w-0 flex-1">
            <span className="truncate text-base font-semibold text-foreground">
              {mixLabel(scene)}
            </span>
            <span className="truncate text-xs text-muted-foreground">{status}</span>
          </span>
          {canWrite && !empty ? (
            <span className="flex w-40 shrink-0 items-center gap-2 text-muted-foreground">
              <Volume2 aria-hidden className="size-icon-sm shrink-0" />
              <Slider
                size="sm"
                thumbLabel="Volume of the whole space"
                value={[Math.round(scene.master * 100)]}
                max={100}
                onValueChange={([m]) => actions.setMaster((m ?? scene.master * 100) / 100)}
              />
            </span>
          ) : null}
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {empty ? (
            <div className="min-h-0 flex-1">
              <WidgetState
                kind="empty"
                title={SOUNDSPACE_EMPTY}
                illustration={SOUND_NONE_DRAWING}
              />
            </div>
          ) : null}
          {rows.map((row) => (
            <div
              key={row.key}
              className={cn(
                "group/row -mx-2 flex h-8.5 shrink-0 items-center gap-2.5 rounded-md px-2 hover:bg-state-hover",
                item === row.key && "bg-state-active hover:bg-state-active",
              )}
            >
              <SoundIcon row={row} />
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-base",
                  row.on ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {row.name}
              </span>
              <SoundLevel
                row={row}
                width={BOX_SLIDER_W}
                canWrite={canWrite}
                onLevel={view.setLevel}
              />
              {canWrite ? (
                <IconButton
                  icon={Trash2}
                  label={`Remove ${row.name}`}
                  className="opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100"
                  onClick={() => remove(row.key)}
                />
              ) : null}
            </div>
          ))}
          {canWrite && !isFull(scene) ? (
            <AddSound scene={scene} actions={actions}>
              <button
                type="button"
                className={cn(
                  "-mx-2 flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2 text-left text-base text-subtle-foreground hover:bg-state-hover hover:text-foreground",
                  ROW_FOCUS_RING,
                )}
              >
                <Plus className="size-icon-sm shrink-0" aria-hidden />
                <span className="truncate">{ADD_SOUND}</span>
              </button>
            </AddSound>
          ) : null}
        </div>
      </div>
    </div>
  );
}
