import { Camera, Trash2 } from "lucide-react";
import { type RefObject, useEffect, useId, useRef, useState } from "react";

import { AuthCard, AuthCardBody, AuthCardHeader } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";

import { YOU_COPY } from "./copy";
import { mayBePhoto, PHOTO_ACCEPT } from "./photo-crop";
import { PhotoCrop } from "./photo-crop-view";
import { type LoadedPhoto, loadPhoto, releasePhoto } from "./photo-image";
import { StepBar } from "./step-bar";

export type You = { name: string; photo: File | null };

type Props = {
  /** The name the account already has, filled in until the person types. */
  initialName?: string | null;
  step: number;
  count: number;
  busy?: boolean;
  /** A failed save, shown under the field. */
  error?: string | null;
  /** Nothing is uploaded before this: the caller saves the name and the photo. */
  onContinue: (you: You) => void;
  /** The name changed: a failed save's line no longer applies. */
  onNameChange?: () => void;
};

type Focus = "add" | "photo" | null;
type Photo = { file: File; url: string };

/**
 * A picked or dropped file, decoded for the crop. A newer pick wins over a
 * slower earlier decode; a file that isn't a photo, or doesn't decode, sets
 * `notAPhoto` and keeps O1.
 */
function usePhotoPick(busy: boolean) {
  const [source, setSource] = useState<LoadedPhoto | null>(null);
  const [notAPhoto, setNotAPhoto] = useState(false);
  const seq = useRef(0);

  // The object URL lives as long as the crop does.
  useEffect(() => () => releasePhoto(source), [source]);
  // A decode that finishes after unmount releases its URL instead of landing.
  useEffect(
    () => () => {
      seq.current++;
    },
    [],
  );

  /** `onReject` runs before the state change, so it can steer where focus goes. */
  const pick = async (file: File | undefined, onReject?: () => void) => {
    if (!file || busy) return;
    const mine = ++seq.current;
    const loaded = mayBePhoto(file) ? await loadPhoto(file) : null;
    if (mine !== seq.current) {
      releasePhoto(loaded);
      return;
    }
    if (!loaded) onReject?.();
    setNotAPhoto(!loaded);
    setSource(loaded);
  };

  return { source, setSource, notAPhoto, setNotAPhoto, pick };
}

/**
 * O1, You (AO-4; frames O1, O1b, O1c in
 * .design/auth-onboarding/prototypes/round-4.html): the name, and a photo that
 * is picked or dropped, cropped in the card, and only handed over on Continue.
 */
export function YouStep({
  initialName,
  step,
  count,
  busy = false,
  error,
  onContinue,
  onNameChange,
}: Props) {
  const [name, setName] = useState(initialName ?? "");
  const typed = useRef(false);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const { source, setSource, notAPhoto, setNotAPhoto, pick } = usePhotoPick(busy);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const addRef = useRef<HTMLButtonElement | null>(null);
  const photoRef = useRef<HTMLButtonElement | null>(null);
  const focusNext = useRef<Focus>(null);

  // The account's name arrives after the first render; it fills the field
  // until the person types.
  useEffect(() => {
    if (!typed.current && initialName) setName(initialName);
  }, [initialName]);

  useEffect(() => () => (photo ? URL.revokeObjectURL(photo.url) : undefined), [photo]);

  // A photo dropped beside the card must not make the browser open the file
  // in place of the app.
  useEffect(() => {
    const keep = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    };
    window.addEventListener("dragover", keep);
    window.addEventListener("drop", keep);
    return () => {
      window.removeEventListener("dragover", keep);
      window.removeEventListener("drop", keep);
    };
  }, []);

  // After the crop closes or the photo is removed, focus lands on what replaced
  // the control the person used, not on the page.
  useEffect(() => {
    const target = focusNext.current;
    if (!target || source) return;
    focusNext.current = null;
    (target === "photo" ? photoRef : addRef).current?.focus();
  });

  const openPicker = () => fileRef.current?.click();
  const back = photo ? "photo" : "add";

  // A file that isn't a photo, dropped on an open crop, closes it: focus goes
  // where Cancel would have sent it.
  const pickFile = (file: File | undefined) =>
    pick(file, source ? () => (focusNext.current = back) : undefined);

  const closeCrop = (to: Focus) => {
    focusNext.current = to;
    setSource(null);
  };

  const removePhoto = () => {
    focusNext.current = "add";
    setPhoto(null);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || busy || source) return;
    // An old rejected file must not hide what this save says.
    setNotAPhoto(false);
    onContinue({ name: trimmed, photo: photo?.file ?? null });
  };

  return (
    <AuthCard
      width="md"
      data-slot="you-step"
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        void pickFile(event.dataTransfer.files[0]);
      }}
    >
      <input
        ref={fileRef}
        type="file"
        accept={PHOTO_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // The same file picked twice still fires the next time.
          event.target.value = "";
          void pickFile(file);
        }}
      />
      <AuthCardHeader
        mark={false}
        lead={<StepBar step={step} count={count} />}
        title={source ? YOU_COPY.cropTitle : YOU_COPY.title}
        description={source ? YOU_COPY.cropDescription : YOU_COPY.description}
      />
      {source ? (
        <PhotoCrop
          // A new photo dropped on an open crop starts from zoom 1, centred.
          key={source.url}
          photo={source}
          onCancel={() => closeCrop(back)}
          onUse={(file) => {
            setPhoto({ file, url: URL.createObjectURL(file) });
            closeCrop("photo");
          }}
          onFail={() => {
            setNotAPhoto(true);
            closeCrop(back);
          }}
        />
      ) : (
        <NameForm
          name={name}
          onName={(next) => {
            typed.current = true;
            setName(next);
            onNameChange?.();
          }}
          line={notAPhoto ? YOU_COPY.notAPhoto : (error ?? null)}
          saveFailed={!!error && !notAPhoto}
          busy={busy}
          onSubmit={submit}
          photoControl={
            <PhotoControl
              photo={photo}
              addRef={addRef}
              photoRef={photoRef}
              focusNext={focusNext}
              onPick={openPicker}
              onRemove={removePhoto}
              disabled={busy}
            />
          }
        />
      )}
    </AuthCard>
  );
}

/** O1's name row (photo control, name field), its line, and Continue. */
function NameForm({
  name,
  onName,
  line,
  saveFailed,
  busy,
  onSubmit,
  photoControl,
}: {
  name: string;
  onName: (name: string) => void;
  line: string | null;
  saveFailed: boolean;
  busy: boolean;
  onSubmit: (event: React.FormEvent) => void;
  photoControl: React.ReactNode;
}) {
  const helpId = useId();
  return (
    <form onSubmit={onSubmit} noValidate>
      <AuthCardBody>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            {photoControl}
            <Input
              autoFocus
              autoComplete="name"
              aria-label={YOU_COPY.nameLabel}
              placeholder={YOU_COPY.nameLabel}
              aria-describedby={line ? helpId : undefined}
              aria-invalid={saveFailed || undefined}
              value={name}
              onChange={(event) => onName(event.target.value)}
              className="flex-1"
            />
          </div>
          {line ? (
            <p
              id={helpId}
              role={saveFailed ? "alert" : "status"}
              className="text-xs text-destructive"
            >
              {line}
            </p>
          ) : null}
        </div>
        <Button type="submit" disabled={!name.trim() || busy} aria-busy={busy || undefined}>
          {YOU_COPY.continue}
        </Button>
      </AuthCardBody>
    </form>
  );
}

/** O1's photo button (dashed, a camera) or, once set, O1c's photo with its menu. */
function PhotoControl({
  photo,
  addRef,
  photoRef,
  focusNext,
  onPick,
  onRemove,
  disabled,
}: {
  photo: Photo | null;
  addRef: RefObject<HTMLButtonElement | null>;
  photoRef: RefObject<HTMLButtonElement | null>;
  focusNext: RefObject<Focus>;
  onPick: () => void;
  onRemove: () => void;
  /** While saving: the photo being uploaded can't change under it. */
  disabled: boolean;
}) {
  if (!photo) {
    return (
      <button
        ref={addRef}
        type="button"
        aria-label={YOU_COPY.addPhoto}
        title={YOU_COPY.addPhoto}
        disabled={disabled}
        onClick={onPick}
        className="grid size-(--auth-ctrl-h) shrink-0 place-items-center rounded-full border border-dashed border-muted-foreground text-muted-foreground outline-none hover:bg-state-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
      >
        <Camera aria-hidden className="size-icon" />
      </button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          ref={photoRef}
          type="button"
          aria-label={YOU_COPY.yourPhoto}
          disabled={disabled}
          className="size-(--auth-ctrl-h) shrink-0 rounded-full p-0.5 ring-1 ring-border outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
        >
          <img src={photo.url} alt="" className="size-full rounded-full object-cover" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(event) => {
          // Removing swaps the trigger for the add button; YouStep focuses that.
          if (focusNext.current) event.preventDefault();
        }}
      >
        <DropdownMenuItem onSelect={onPick}>
          <Camera />
          {YOU_COPY.changePhoto}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onRemove}>
          <Trash2 />
          {YOU_COPY.removePhoto}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
