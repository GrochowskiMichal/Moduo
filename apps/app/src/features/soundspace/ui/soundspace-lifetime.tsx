// The Soundspace engine's life in the app shell: when the shell goes away
// (sign-out, or a workspace switch remounting the chrome), the sound stops.
// It was the top-bar chip's job until the chip became a Live capsule (LC-1),
// which remounts with the bottom bar's modes. Renders nothing.

import { useEffect } from "react";

import { stopSoundspace } from "../store";

export function SoundspaceLifetime() {
  useEffect(() => () => stopSoundspace(), []);
  return null;
}
