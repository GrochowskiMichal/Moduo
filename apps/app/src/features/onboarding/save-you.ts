import type { ModuoRuntime } from "@/lib/runtime.types";

import { uploadProfileAvatar } from "../branding/upload-image";
import { notifyProfileUpdated, writeStoredAvatar } from "../profile/profile-storage";
import type { You } from "./photo-step";

export type SaveYouResult =
  /** The name didn't save: O1 stays. */
  | { ok: false }
  /** The name saved; `photoFailed` means the photo didn't, and onboarding goes on. */
  | { ok: true; photoFailed: boolean };

/**
 * O1's Continue (AO-4): the name first, then the photo, which is uploaded only
 * here, through the same path as Settings → Account. A failed photo never
 * holds the person back (spec edge case: "Your photo didn't upload").
 */
export async function saveYou(
  runtime: ModuoRuntime,
  userId: string | null,
  you: You,
): Promise<SaveYouResult> {
  const named = await runtime.auth.updateDisplayName(you.name);
  if (named.error) return { ok: false };

  let photoFailed = false;
  if (you.photo) {
    try {
      if (!userId) throw new Error("Not signed in");
      const url = await uploadProfileAvatar(userId, you.photo);
      const saved = await runtime.auth.updateAvatarUrl(url);
      if (saved.error) throw new Error(saved.error.message);
      // A picture picked on this device before sign-in must not win over this one.
      await writeStoredAvatar(runtime, null);
    } catch {
      photoFailed = true;
    }
  }
  notifyProfileUpdated();
  return { ok: true, photoFailed };
}
